-- A Vercel-held Ed25519 key may sign a newly verified release only once per
-- channel sequence. This receipt binds a lost HTTP reply to the exact request
-- fingerprint; it is not an alternate publication or device-command route.
create table pc_releases.sign_receipts (
 account_id text not null references pc_releases.accounts(account_id),
 channel text not null check(channel ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$'),
 sequence bigint not null check(sequence between 1 and 9007199254740991),
 request_id uuid not null,
 fingerprint text not null check(fingerprint ~ '^[a-f0-9]{64}$'),
 digest text not null check(digest ~ '^[a-f0-9]{64}$'),
 manifest jsonb not null,
 envelope jsonb not null,
 summary jsonb not null,
 created_at timestamptz not null default clock_timestamp(),
 primary key(account_id,channel,sequence),
 unique(account_id,request_id)
);
alter table pc_releases.sign_receipts enable row level security;
revoke all on pc_releases.sign_receipts from public,anon,authenticated,service_role;

-- The existing release dispatcher already locks pc_releases.accounts before
-- publish/renew. Its insert cannot consume a prepared N+1 with a different
-- digest. An expired, unpublished envelope can no longer be published, so a
-- later automatic renewal may advance the channel after that deadline.
create function pc_releases.enforce_sign_receipt_sequence()
returns trigger language plpgsql set search_path='pg_catalog'
as $function$
begin
 if exists(select 1 from pc_releases.sign_receipts r
  where r.account_id=new.account_id and r.channel=new.channel and r.sequence=new.sequence and
   r.digest<>new.digest and (r.manifest->>'expiresAt')::bigint>floor(extract(epoch from clock_timestamp())*1000)) then
  raise exception 'RELEASE_SIGN_SEQUENCE_RESERVED';
 end if;
 return new;
end;
$function$;
revoke all on function pc_releases.enforce_sign_receipt_sequence() from public;
create trigger enforce_sign_receipt_sequence before insert on pc_releases.releases
 for each row execute function pc_releases.enforce_sign_receipt_sequence();

create function pc_releases.sign_dispatch(p_transport text,p_action text,p_body jsonb)
returns jsonb language plpgsql security definer set search_path='pg_catalog'
as $function$
declare
 transport_digest text:=encode(sha256(convert_to(p_transport,'UTF8')),'hex');
 account text:=p_body->>'accountId'; ch text:=p_body->>'channel';
 request uuid; fingerprint text:=p_body->>'fingerprint';
 existing pc_releases.sign_receipts; current_sequence bigint; candidate_sequence bigint;
 payload jsonb; candidate_digest text;
begin
 if p_transport is null or not exists(select 1 from pc_connection.config where transport_hash=transport_digest) then raise exception 'CONNECTION_TRANSPORT_REQUIRED';end if;
 if account is null or account !~ '^[a-f0-9]{64}$' or ch is null or ch !~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$' or
  p_body->>'requestId' is null or p_body->>'requestId' !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' or
  fingerprint is null or fingerprint !~ '^[a-f0-9]{64}$' then raise exception 'RELEASE_SIGN_INPUT_INVALID';end if;
 request:=(p_body->>'requestId')::uuid;
 if p_action not in ('read','prepare') then raise exception 'RELEASE_SIGN_ACTION_INVALID';end if;
 if p_action='prepare' then
  insert into pc_releases.accounts(account_id,transport_hash) values(account,transport_digest) on conflict do nothing;
 end if;
 -- This is the same account row lock used by publication and renewal.
 perform 1 from pc_releases.accounts where account_id=account and transport_hash=transport_digest for update;
 if not found then
  if p_action='read' then return jsonb_build_object('prepared',false);end if;
  raise exception 'RELEASE_ACCOUNT_MISMATCH';
 end if;
 select * into existing from pc_releases.sign_receipts where account_id=account and request_id=request;
 if existing.request_id is not null then
  if existing.channel<>ch or existing.fingerprint<>fingerprint then raise exception 'RELEASE_SIGN_REQUEST_REUSED';end if;
  return jsonb_build_object('prepared',true,'idempotent',true,'digest',existing.digest,'manifest',existing.manifest,'envelope',existing.envelope,'summary',existing.summary);
 end if;
 if p_action='read' then return jsonb_build_object('prepared',false);end if;
 if p_body->'manifest' is null or p_body->'envelope' is null or p_body->'summary' is null then raise exception 'RELEASE_SIGN_INPUT_INVALID';end if;
 payload:=convert_from(decode(p_body->'envelope'->>'payload','base64'),'UTF8')::jsonb;
 candidate_digest:=encode(sha256(decode(p_body->'envelope'->>'payload','base64')),'hex');
 if payload is distinct from p_body->'manifest' or candidate_digest is distinct from p_body->>'digest' or
  payload->>'accountId' is distinct from account or payload->>'channel' is distinct from ch or
  payload->>'kind' is distinct from 'personal-commands-runtime-v1' or (payload->>'schemaVersion')::integer<>1 or
  payload->>'sourceCommit' !~ '^[a-f0-9]{40}$' then raise exception 'RELEASE_SIGN_INPUT_INVALID';end if;
 candidate_sequence:=(payload->>'sequence')::bigint;
 if candidate_sequence is null or candidate_sequence<1 or candidate_sequence>9007199254740991 or
  (payload->>'expiresAt')::bigint<=floor(extract(epoch from clock_timestamp())*1000) or
  (payload->>'issuedAt')::bigint>floor(extract(epoch from clock_timestamp())*1000)+60000 or
  (payload->>'expiresAt')::bigint-(payload->>'issuedAt')::bigint not between 1 and 604800000 then raise exception 'RELEASE_SIGN_INPUT_INVALID';end if;
 select sequence into current_sequence from pc_releases.channels where account_id=account and channel=ch;
 if candidate_sequence<>coalesce(current_sequence,0)+1 then raise exception 'RELEASE_SIGN_SEQUENCE_INVALID';end if;
 if exists(select 1 from pc_releases.sign_receipts where account_id=account and channel=ch and sequence=candidate_sequence) then raise exception 'RELEASE_SIGN_EQUIVOCATION_REJECTED';end if;
 insert into pc_releases.sign_receipts(account_id,channel,sequence,request_id,fingerprint,digest,manifest,envelope,summary)
  values(account,ch,candidate_sequence,request,fingerprint,candidate_digest,payload,p_body->'envelope',p_body->'summary');
 return jsonb_build_object('prepared',true,'idempotent',false,'digest',candidate_digest,'manifest',payload,'envelope',p_body->'envelope','summary',p_body->'summary');
end;
$function$;

revoke all on function pc_releases.sign_dispatch(text,text,jsonb) from public;
grant execute on function pc_releases.sign_dispatch(text,text,jsonb) to anon,authenticated,service_role;
create function public.pc_release_sign_dispatch(p_transport text,p_action text,p_body jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path=''
as $wrapper$ select pc_releases.sign_dispatch(p_transport,p_action,p_body); $wrapper$;
revoke all on function public.pc_release_sign_dispatch(text,text,jsonb) from public;
grant execute on function public.pc_release_sign_dispatch(text,text,jsonb) to anon,authenticated,service_role;
