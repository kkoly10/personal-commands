-- Release data is private. The only API is an invoker wrapper around a
-- transport-authenticated private function; no table is granted to API roles.
-- This deployment has one existing owner/transport. Bind that transport to one
-- owner digest explicitly rather than inferring multi-tenant device ownership.
create schema if not exists pc_releases;
revoke all on schema pc_releases from public;
create table pc_releases.accounts (
 account_id text primary key check(account_id ~ '^[a-f0-9]{64}$'),
 transport_hash text not null unique check(transport_hash ~ '^[a-f0-9]{64}$')
);
create table pc_releases.members (
 device_id uuid primary key references pc_connection.devices(id),
 account_id text not null references pc_releases.accounts(account_id)
);
create table pc_releases.releases (
 account_id text not null references pc_releases.accounts(account_id), channel text not null,
 sequence bigint not null check(sequence between 1 and 9007199254740991),
 digest text not null check(digest ~ '^[a-f0-9]{64}$'),
 approved_digest text not null check(approved_digest ~ '^[a-f0-9]{64}$'),
 manifest jsonb not null, envelope jsonb not null,
 created_at timestamptz not null default clock_timestamp(),
 primary key(account_id,channel,sequence), unique(account_id,channel,digest)
);
create table pc_releases.channels (
 account_id text not null, channel text not null check(channel ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$'),
 sequence bigint not null,
 primary key(account_id,channel),
 foreign key(account_id,channel,sequence) references pc_releases.releases(account_id,channel,sequence)
);
create table pc_releases.offers (
 account_id text not null, channel text not null, sequence bigint not null,
 device_id uuid not null references pc_releases.members(device_id),
 digest text not null check(digest ~ '^[a-f0-9]{64}$'), envelope jsonb not null,
 primary key(account_id,channel,sequence,device_id),
 foreign key(account_id,channel,sequence) references pc_releases.releases(account_id,channel,sequence)
);
create table pc_releases.reports (
 account_id text not null references pc_releases.accounts(account_id), channel text not null,
 device_id uuid not null references pc_releases.members(device_id), session text not null,
 counter bigint not null, report_id uuid not null, fingerprint text not null,
 desired_digest text, phase text not null, actual_source_commit text, actual_release_digest text,
 reason_code text, reported_at timestamptz not null default clock_timestamp(),
 primary key(account_id,channel,device_id)
);
create table pc_releases.report_receipts (
 account_id text not null, device_id uuid not null, session text not null, report_id uuid not null,
 channel text not null, counter bigint not null, fingerprint text not null,
 primary key(account_id,device_id,session,report_id),
 unique(account_id,device_id,session,channel,counter)
);
alter table pc_releases.accounts enable row level security;
alter table pc_releases.members enable row level security;
alter table pc_releases.releases enable row level security;
alter table pc_releases.channels enable row level security;
alter table pc_releases.offers enable row level security;
alter table pc_releases.reports enable row level security;
alter table pc_releases.report_receipts enable row level security;
revoke all on all tables in schema pc_releases from public,anon,authenticated,service_role;

create function pc_releases.dispatch(p_transport text,p_action text,p_body jsonb)
returns jsonb language plpgsql security definer set search_path='pg_catalog'
as $function$
declare
 transport_digest text:=encode(sha256(convert_to(p_transport,'UTF8')),'hex');
 account text:=p_body->>'accountId'; ch text:=p_body->>'channel';
 member_account text; d pc_connection.devices; r pc_releases.releases;
 existing pc_releases.releases; o pc_releases.offers; report pc_releases.reports;
 receipt pc_releases.report_receipts; seq bigint; payload jsonb;
 clock_now timestamptz:=clock_timestamp(); result jsonb;
begin
 if p_transport is null or not exists(select 1 from pc_connection.config where transport_hash=transport_digest) then raise exception 'CONNECTION_TRANSPORT_REQUIRED';end if;
 if account is null or account !~ '^[a-f0-9]{64}$' or ch is null or ch !~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$' then raise exception 'RELEASE_ACCOUNT_MISMATCH';end if;
 if p_action not in ('publish','renew','status','current','offer','report') then raise exception 'RELEASE_ACTION_INVALID';end if;
 if p_action='publish' then
  insert into pc_releases.accounts(account_id,transport_hash) values(account,transport_digest) on conflict do nothing;
 end if;
 -- Account lock serializes publication/renewal, membership and reports. It does
 -- not hold any existing command request lock or mutate heartbeat/session state.
 perform 1 from pc_releases.accounts where account_id=account and transport_hash=transport_digest for update;
 if not found then raise exception 'RELEASE_ACCOUNT_MISMATCH';end if;
 select v.* into r from pc_releases.releases v join pc_releases.channels h using(account_id,channel,sequence)
  where h.account_id=account and h.channel=ch;

 if p_action in ('publish','renew') then
  payload:=convert_from(decode(p_body->'envelope'->>'payload','base64'),'UTF8')::jsonb;
  if payload is distinct from p_body->'manifest' or p_body->>'digest' is distinct from encode(sha256(decode(p_body->'envelope'->>'payload','base64')),'hex')
   or payload->>'accountId' is distinct from account or payload->>'channel' is distinct from ch
   or payload->>'kind' is distinct from 'personal-commands-runtime-v1' or (payload->>'schemaVersion')::integer<>1
   or payload->>'sourceCommit' !~ '^[a-f0-9]{40}$' then raise exception 'RELEASE_PUBLICATION_INVALID';end if;
  seq:=(payload->>'sequence')::bigint;
  if seq is null or seq<1 or seq>9007199254740991 or (payload->>'expiresAt')::bigint <= floor(extract(epoch from clock_now)*1000)
   or (payload->>'issuedAt')::bigint > floor(extract(epoch from clock_now)*1000)+60000
   or (payload->>'expiresAt')::bigint-(payload->>'issuedAt')::bigint not between 1 and 604800000 then raise exception 'RELEASE_PUBLICATION_INVALID';end if;
  select * into existing from pc_releases.releases where account_id=account and channel=ch and sequence=seq;
  if existing.digest is not null then
   if existing.digest<>p_body->>'digest' then
    -- A concurrent renewal winner is reconciled by reading the current head.
    if p_action='renew' and r.digest is distinct from p_body->>'expectedDigest' then return jsonb_build_object('renewed',false,'superseded',true,'sequence',r.sequence);end if;
    raise exception 'RELEASE_EQUIVOCATION_REJECTED';
   end if;
   return jsonb_build_object('published',true,'idempotent',true,'digest',existing.digest,'sequence',seq,'currentSequence',r.sequence);
  end if;
  if p_action='renew' then
   if r.digest is null or r.digest is distinct from p_body->>'expectedDigest' then return jsonb_build_object('renewed',false,'superseded',true,'sequence',r.sequence);end if;
   if seq<>r.sequence+1 or (payload-'sequence'-'issuedAt'-'expiresAt') is distinct from (r.manifest-'sequence'-'issuedAt'-'expiresAt')
    or (r.manifest->>'expiresAt')::bigint-floor(extract(epoch from clock_now)*1000)>=86400000 then raise exception 'RELEASE_RENEWAL_INVALID';end if;
  elsif r.digest is not null and seq<=r.sequence then raise exception 'RELEASE_DOWNGRADE_REJECTED';
  end if;
  select * into existing from pc_releases.releases where account_id=account and channel=ch and manifest->>'releaseId'=payload->>'releaseId' order by sequence desc limit 1;
  if existing.digest is not null and (existing.manifest-'sequence'-'issuedAt'-'expiresAt'-'deviceIds') is distinct from (payload-'sequence'-'issuedAt'-'expiresAt'-'deviceIds') then raise exception 'RELEASE_ID_REUSED';end if;
  insert into pc_releases.releases(account_id,channel,sequence,digest,approved_digest,manifest,envelope)
   values(account,ch,seq,p_body->>'digest',case when p_action='renew' then r.approved_digest else p_body->>'digest' end,payload,p_body->'envelope');
  insert into pc_releases.channels values(account,ch,seq) on conflict(account_id,channel) do update set sequence=excluded.sequence;
  -- Existing devices, including offline ones, receive the new channel head.
  -- Later authenticated enrollments join this same single-owner account below.
  if exists(select 1 from pc_releases.members m join pc_connection.devices v on v.id=m.device_id where not v.revoked and m.account_id<>account) then raise exception 'RELEASE_DEVICE_ACCOUNT_MISMATCH';end if;
  insert into pc_releases.members(device_id,account_id) select id,account from pc_connection.devices where not revoked on conflict do nothing;
  return jsonb_build_object('published',true,'renewed',p_action='renew','digest',p_body->>'digest','sequence',seq,'currentSequence',seq);
 end if;

 if p_action='status' then
  select coalesce(jsonb_agg(jsonb_build_object('deviceId',v.id,'label',v.label,'platform',v.platform,'lastSeen',v.last_seen,
   'connectivity',case when v.last_seen>clock_now-interval '45 seconds' then 'online' else 'offline' end,
   'compatibility',case when v.platform not in ('win32','darwin') then 'RELEASE_PLATFORM_UNSUPPORTED' else 'device_arch_not_yet_observed' end,
   'desiredReleaseId',r.manifest->>'releaseId','desiredSourceCommit',r.manifest->>'sourceCommit','desiredSequence',r.sequence,
   'desiredDigest',off.digest,'phase',case when v.last_seen is null or v.last_seen<=clock_now-interval '45 seconds' then 'offline'
    when rep.desired_digest is not distinct from off.digest and rep.session=v.session then coalesce(rep.phase,'pending') else 'pending' end,
   'reportedPhase',rep.phase,'actualSourceCommit',rep.actual_source_commit,'actualReleaseDigest',rep.actual_release_digest,
   'reasonCode',rep.reason_code,'reportedAt',rep.reported_at,'currentSessionReport',rep.session is not distinct from v.session)
   order by v.created_at),'[]'::jsonb) into result
   from pc_releases.members m join pc_connection.devices v on v.id=m.device_id
   left join pc_releases.offers off on off.account_id=account and off.channel=ch and off.sequence=r.sequence and off.device_id=v.id
   left join pc_releases.reports rep on rep.account_id=account and rep.channel=ch and rep.device_id=v.id
   where m.account_id=account and not v.revoked;
  return jsonb_build_object('template',case when r.digest is null then null else jsonb_build_object('manifest',r.manifest,'envelope',r.envelope,'digest',r.digest) end,'devices',result);
 end if;

 select * into d from pc_connection.devices where id=(p_body->>'deviceId')::uuid for update;
 if not found or d.revoked then raise exception 'DEVICE_UNKNOWN_OR_REVOKED';end if;
 if d.token_hash is distinct from p_body->>'tokenHash' then raise exception 'DEVICE_AUTHENTICATION_REQUIRED';end if;
 if p_body->>'session' is null or d.session is distinct from p_body->>'session' then raise exception 'DEVICE_SESSION_SUPERSEDED';end if;
 select account_id into member_account from pc_releases.members where device_id=d.id;
 if member_account is not null and member_account<>account then raise exception 'RELEASE_DEVICE_ACCOUNT_MISMATCH';end if;
 insert into pc_releases.members(device_id,account_id) values(d.id,account) on conflict do nothing;
 select * into o from pc_releases.offers where account_id=account and channel=ch and sequence=r.sequence and device_id=d.id;

 if p_action='current' then
  return jsonb_build_object('platform',d.platform,'template',case when r.digest is null then null else jsonb_build_object('manifest',r.manifest,'envelope',r.envelope,'digest',r.digest) end,
   'offer',case when o.digest is null then null else jsonb_build_object('envelope',o.envelope,'digest',o.digest) end);
 elsif p_action='offer' then
  if r.digest is null or r.digest is distinct from p_body->>'templateDigest' then raise exception 'RELEASE_ASSIGNMENT_SUPERSEDED';end if;
  payload:=convert_from(decode(p_body->'envelope'->>'payload','base64'),'UTF8')::jsonb;
  if payload is distinct from p_body->'manifest' or (payload-'deviceIds') is distinct from (r.manifest-'deviceIds')
   or not (payload->'deviceIds' @> jsonb_build_array(d.id::text))
   or p_body->>'digest' is distinct from encode(sha256(decode(p_body->'envelope'->>'payload','base64')),'hex') then raise exception 'RELEASE_OFFER_INVALID';end if;
  if o.digest is null then
   insert into pc_releases.offers values(account,ch,r.sequence,d.id,p_body->>'digest',p_body->'envelope');
   return jsonb_build_object('envelope',p_body->'envelope','digest',p_body->>'digest');
  end if;
  -- The first durable exact-audience envelope wins, including concurrent signers.
  return jsonb_build_object('envelope',o.envelope,'digest',o.digest);
 elsif p_action='report' then
  if p_body->>'phase' not in ('pending','staging','staged','deferred_busy','activating','active','failed','blocked')
   or (p_body->>'counter')::bigint not between 1 and 9007199254740991
   or p_body->>'fingerprint' !~ '^[a-f0-9]{64}$' then raise exception 'RELEASE_REPORT_INVALID';end if;
  select * into receipt from pc_releases.report_receipts where account_id=account and device_id=d.id and session=d.session and report_id=(p_body->>'reportId')::uuid;
  if receipt.report_id is not null then
   if receipt.fingerprint is distinct from p_body->>'fingerprint' then raise exception 'RELEASE_REPORT_ID_REUSED';end if;
   return jsonb_build_object('accepted',true,'idempotent',true,'counter',receipt.counter);
  end if;
  select * into report from pc_releases.reports where account_id=account and channel=ch and device_id=d.id;
  if report.session=d.session and report.counter >= (p_body->>'counter')::bigint then raise exception 'RELEASE_REPORT_OUT_OF_ORDER';end if;
  if (p_body->>'desiredDigest') is distinct from o.digest then raise exception 'RELEASE_REPORT_ASSIGNMENT_STALE';end if;
  if p_body->>'phase'='active' and (o.digest is null or p_body->>'actualReleaseDigest' is distinct from o.digest or p_body->>'actualSourceCommit' is distinct from r.manifest->>'sourceCommit') then raise exception 'RELEASE_REPORT_ACTIVE_MISMATCH';end if;
  insert into pc_releases.report_receipts values(account,d.id,d.session,(p_body->>'reportId')::uuid,ch,(p_body->>'counter')::bigint,p_body->>'fingerprint');
  insert into pc_releases.reports(account_id,channel,device_id,session,counter,report_id,fingerprint,desired_digest,phase,actual_source_commit,actual_release_digest,reason_code)
   values(account,ch,d.id,d.session,(p_body->>'counter')::bigint,(p_body->>'reportId')::uuid,p_body->>'fingerprint',p_body->>'desiredDigest',p_body->>'phase',p_body->>'actualSourceCommit',p_body->>'actualReleaseDigest',p_body->>'reasonCode')
   on conflict(account_id,channel,device_id) do update set session=excluded.session,counter=excluded.counter,report_id=excluded.report_id,fingerprint=excluded.fingerprint,
    desired_digest=excluded.desired_digest,phase=excluded.phase,actual_source_commit=excluded.actual_source_commit,actual_release_digest=excluded.actual_release_digest,
    reason_code=excluded.reason_code,reported_at=clock_timestamp();
  return jsonb_build_object('accepted',true,'counter',(p_body->>'counter')::bigint);
 end if;
 raise exception 'RELEASE_ACTION_INVALID';
end;
$function$;

revoke all on function pc_releases.dispatch(text,text,jsonb) from public;
-- The private function authenticates the existing machine transport credential,
-- not a Supabase user JWT. Authenticated/anonymous roles alone confer no access.
grant usage on schema pc_releases to anon,authenticated,service_role;
grant execute on function pc_releases.dispatch(text,text,jsonb) to anon,authenticated,service_role;
create function public.pc_release_dispatch(p_transport text,p_action text,p_body jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path=''
as $wrapper$ select pc_releases.dispatch(p_transport,p_action,p_body); $wrapper$;
revoke all on function public.pc_release_dispatch(text,text,jsonb) from public;
grant execute on function public.pc_release_dispatch(text,text,jsonb) to anon,authenticated,service_role;
