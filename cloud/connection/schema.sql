-- All application data stays in this dedicated, unexposed schema. Existing
-- rental tables, policies, triggers and workflows are not changed.
create schema if not exists pc_connection;
create table if not exists pc_connection.config (
  singleton boolean primary key default true check(singleton), transport_hash text not null
);
create table if not exists pc_connection.devices (
  id uuid primary key, label text not null, platform text not null,
  hostname text not null, capabilities jsonb not null, token_hash text not null,
  created_at timestamptz not null default now(), last_seen timestamptz,
  session text, revoked boolean not null default false
);
create table if not exists pc_connection.invitations (
  token_hash text primary key, label text not null, platform text not null,
  expires_at timestamptz not null
);
create table if not exists pc_connection.requests (
  id uuid primary key, device_id uuid not null references pc_connection.devices(id),
  principal text not null, tool text not null, args jsonb not null,
  state text not null check(state in ('queued','dispatched','completed','unknown','not_started')),
  session text, deadline timestamptz not null, created_at timestamptz not null default now(),
  result jsonb
);
create index if not exists pc_connection_request_queue on pc_connection.requests(device_id,created_at) where state='queued';
create index if not exists pc_connection_request_expiry on pc_connection.requests(deadline);
alter table pc_connection.devices add column if not exists tool_catalog jsonb not null default '[]';
alter table pc_connection.requests add column if not exists fingerprint text;
alter table pc_connection.requests add column if not exists dispatch_deadline timestamptz;
alter table pc_connection.requests add column if not exists admin_ticket text;
alter table pc_connection.requests add column if not exists admin_ticket_sha256 text;
alter table pc_connection.requests add column if not exists admin_args_canonical text;
alter table pc_connection.requests add column if not exists admin_args_sha256 text;
-- Completion evidence survives result acknowledgement without retaining output.
alter table pc_connection.requests add column if not exists result_sha256 text;

-- This narrow RPC has no authority over the rental application. The cloud
-- service supplies its own existing transport credential, never a project-wide
-- Supabase service-role key. The root hash is provisioned separately.
create or replace function public.pc_connection_dispatch(p_transport text,p_action text,p_body jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pc_connection as $$
declare d pc_connection.devices; inv pc_connection.invitations; j pc_connection.requests;
  out_value jsonb; did uuid; clock_now timestamptz:=clock_timestamp();
begin
  if not exists(select 1 from pc_connection.config where transport_hash=encode(sha256(convert_to(p_transport,'UTF8')),'hex')) then
    raise exception 'CONNECTION_TRANSPORT_REQUIRED';
  end if;
  -- Internal checks within one long poll never need to repeat cleanup. The
  -- first presence check and every other action retain existing cleanup.
  if p_action<>'poll' or coalesce((p_body->>'presence')::boolean,true) then
    -- Garbage collection must not wait on an unrelated invitation owner.
    with expired as (
      select token_hash from pc_connection.invitations where expires_at<clock_now
        order by expires_at,token_hash for update skip locked limit 128
    ) delete from pc_connection.invitations i using expired e where i.token_hash=e.token_hash;
  end if;

  if p_action='invite' then
    insert into pc_connection.invitations values(p_body->>'tokenHash',p_body->>'label',p_body->>'platform',to_timestamp((p_body->>'expiresAt')::double precision/1000));
    return jsonb_build_object('created',true);
  elsif p_action='enroll' then
    -- A locked invitation can outlive its expiry while DELETE waits. Acquire
    -- that row first, then check a fresh clock before consuming it.
    select * into inv from pc_connection.invitations where token_hash=p_body->>'invitationHash' for update;
    clock_now:=clock_timestamp();
    if not found or inv.expires_at<=clock_now or inv.platform<>p_body->>'platform' then raise exception 'PAIRING_INVALID_OR_EXPIRED';end if;
    delete from pc_connection.invitations where token_hash=inv.token_hash;
    insert into pc_connection.devices(id,label,platform,hostname,capabilities,token_hash)
      values((p_body->>'deviceId')::uuid,inv.label,inv.platform,p_body->>'hostname',p_body->'capabilities',p_body->>'tokenHash');
    update pc_connection.devices set tool_catalog=coalesce(p_body->'tools','[]') where id=(p_body->>'deviceId')::uuid;
    return jsonb_build_object('deviceId',p_body->>'deviceId');
  elsif p_action='list' then
    -- Discovery owns no device lock. Skip locked rows and bound each global
    -- batch; never hold another device's request while waiting for its lock.
    with expired as (
      select id from pc_connection.requests
        where (state='queued' and coalesce(dispatch_deadline,deadline)<clock_now) or (state='dispatched' and deadline<clock_now)
        order by deadline,id for update skip locked limit 128
    ) update pc_connection.requests r set
      result=jsonb_build_object('error',jsonb_build_object('code','DEVICE_REQUEST_TIMEOUT','outcome',case when r.state='queued' then 'not_started' else 'unknown' end,'retrySafe',r.state='queued')),
      state=case when r.state='queued' then 'not_started' else 'unknown' end,args='{}'::jsonb,admin_ticket=null,admin_args_canonical=null
      from expired e where r.id=e.id;
    with expired as (
      select id from pc_connection.requests where deadline<clock_now-interval '1 day'
        order by deadline,id for update skip locked limit 128
    ) delete from pc_connection.requests r using expired e where r.id=e.id;
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'label',label,'platform',platform,'hostname',hostname,
      'capabilities',capabilities,'createdAt',created_at,'lastSeen',last_seen,
      'status',case when revoked then 'revoked' when last_seen>clock_now-interval '45 seconds' then 'online' else 'offline' end)
      order by created_at),'[]'::jsonb) into out_value from pc_connection.devices;
    return out_value;
  end if;

  did:=(p_body->>'deviceId')::uuid;
  -- Serialize changes to one device, while other devices continue independently.
  select * into d from pc_connection.devices where id=did for update;
  if not found or d.revoked then raise exception 'DEVICE_UNKNOWN_OR_REVOKED';end if;
  if p_action in ('poll','complete','announce','heartbeat') and d.token_hash<>p_body->>'tokenHash' then raise exception 'DEVICE_AUTHENTICATION_REQUIRED';end if;
  -- A contended device lock may outlive a request deadline. Refresh the
  -- decision clock after the lock so no late work is dispatched or accepted.
  clock_now:=clock_timestamp();

  -- Device lock first, then only this device's requests. The first presence
  -- check and non-poll actions reconcile expiry and retention; repeated empty
  -- checks avoid two DML scans. The queue query below excludes expired work.
  if p_action<>'poll' or coalesce((p_body->>'presence')::boolean,true) then
    update pc_connection.requests set
      result=jsonb_build_object('error',jsonb_build_object('code','DEVICE_REQUEST_TIMEOUT','outcome',case when state='queued' then 'not_started' else 'unknown' end,'retrySafe',state='queued')),
      state=case when state='queued' then 'not_started' else 'unknown' end,args='{}'::jsonb,admin_ticket=null,admin_args_canonical=null
      where device_id=did and ((state='queued' and coalesce(dispatch_deadline,deadline)<clock_now) or (state='dispatched' and deadline<clock_now));
    delete from pc_connection.requests where device_id=did and deadline<clock_now-interval '1 day';
  end if;

  if p_action='revoke' then
    update pc_connection.devices set revoked=true,last_seen=null where id=did;
    update pc_connection.requests set result=jsonb_build_object('error',jsonb_build_object('code','DEVICE_REVOKED','outcome',case when state='dispatched' then 'unknown' else 'not_started' end)),state=case when state='dispatched' then 'unknown' else 'not_started' end,args='{}',admin_ticket=null,admin_args_canonical=null where device_id=did and state in ('queued','dispatched');
    return jsonb_build_object('id',did,'revoked',true);
  elsif p_action='announce' then
    if p_body ? 'session' then
      if d.session is not null and d.session<>p_body->>'session' then
        update pc_connection.requests set result=jsonb_build_object('error',jsonb_build_object('code','DEVICE_RECONNECTED','outcome',case when state='dispatched' then 'unknown' else 'not_started' end)),state=case when state='dispatched' then 'unknown' else 'not_started' end,args='{}',admin_ticket=null,admin_args_canonical=null where device_id=did and state in ('queued','dispatched');
      end if;
      update pc_connection.devices set session=p_body->>'session',last_seen=clock_now where id=did;
    end if;
    update pc_connection.devices set capabilities=p_body->'capabilities',hostname=p_body->>'hostname',tool_catalog=coalesce(p_body->'tools',tool_catalog) where id=did;
    return jsonb_build_object('accepted',true);
  elsif p_action='describe' then
    return d.tool_catalog;
  elsif p_action='heartbeat' then
    if d.session is distinct from p_body->>'session' then raise exception 'DEVICE_SESSION_SUPERSEDED';end if;
    update pc_connection.devices set last_seen=clock_now where id=did;
    return jsonb_build_object('accepted',true);
  elsif p_action='poll' then
    if d.session is not null and d.session<>p_body->>'session' then
      raise exception 'DEVICE_SESSION_SUPERSEDED';
    end if;
    -- Only an incoming device poll proves presence. Repeated database checks
    -- inside the same HTTP request must not extend a disconnected device's life.
    -- PostgreSQL still writes a new row version when assigned values match.
    -- An internal queue check retains the row lock but needs no presence write.
    update pc_connection.devices set session=p_body->>'session',last_seen=case when coalesce((p_body->>'presence')::boolean,true) then clock_now else last_seen end
      where id=did and (coalesce((p_body->>'presence')::boolean,true) or session is distinct from p_body->>'session');
    select * into j from pc_connection.requests where device_id=did and state='queued' and deadline>clock_now and coalesce(dispatch_deadline,deadline)>clock_now and (tool<>'system.admin.exec' or admin_ticket is not null) order by created_at for update skip locked limit 1;
    if not found then return null;end if;
    update pc_connection.requests set state='dispatched',session=p_body->>'session' where id=j.id;
    return jsonb_build_object('id',j.id,'tool',j.tool,'args',j.args,'principal',j.principal,'deadline',extract(epoch from j.deadline)*1000)
      || case when j.tool='system.admin.exec' then jsonb_build_object('adminTicket',j.admin_ticket,'adminArgsCanonical',j.admin_args_canonical,'fingerprint',j.fingerprint,'dispatchDeadline',extract(epoch from j.dispatch_deadline)*1000) else '{}'::jsonb end;
  elsif p_action in ('submit','admin_submit') then
    if p_action='submit' and p_body->>'tool'='system.admin.exec' then raise exception 'ADMIN_TICKET_REQUIRED';end if;
    if p_action='admin_submit' and (p_body->>'tool'<>'system.admin.exec' or p_body->>'adminTicket' is null or length(p_body->>'adminTicket')>8192 or p_body->>'adminTicket' !~ '^[A-Za-z0-9_-]+[.][A-Za-z0-9_-]+$' or p_body->>'fingerprint' !~ '^[a-f0-9]{64}$' or p_body->>'adminArgsCanonical' is null or length(p_body->>'adminArgsCanonical')>65536) then raise exception 'ADMIN_TICKET_INVALID';end if;
    if p_action='admin_submit' and (p_body->>'adminArgsCanonical')::jsonb is distinct from p_body->'args' then raise exception 'ADMIN_TICKET_INVALID';end if;
    select * into j from pc_connection.requests where id=(p_body->>'id')::uuid;
    if found then
      if j.device_id<>did or j.principal<>p_body->>'principal' or j.fingerprint is distinct from p_body->>'fingerprint' or j.tool<>p_body->>'tool' then raise exception 'DEVICE_REQUEST_ID_CONFLICT';end if;
      if p_action='admin_submit' then
        if (j.state in ('queued','dispatched') and j.args<>p_body->'args') or j.admin_ticket_sha256 is null or j.admin_args_sha256 is distinct from encode(sha256(convert_to(p_body->>'adminArgsCanonical','UTF8')),'hex') then raise exception 'DEVICE_REQUEST_ID_CONFLICT';end if;
        return jsonb_build_object('accepted',true,'existing',true,'adminTicketStored',true,'requestId',j.id,'fingerprint',j.fingerprint,'storedTicketSha256',j.admin_ticket_sha256);
      end if;
      return jsonb_build_object('accepted',true,'existing',true);
    end if;
    if d.last_seen is null or d.last_seen<clock_now-interval '45 seconds' then raise exception 'DEVICE_OFFLINE';end if;
    if not d.capabilities ? (p_body->>'tool') then raise exception 'DEVICE_CAPABILITY_UNAVAILABLE';end if;
    if (select count(*) from pc_connection.requests where device_id=did and state in ('queued','dispatched'))>=8 then raise exception 'DEVICE_BUSY';end if;
    insert into pc_connection.requests(id,device_id,principal,tool,args,state,deadline,fingerprint,dispatch_deadline,admin_ticket,admin_ticket_sha256,admin_args_canonical,admin_args_sha256)
      values((p_body->>'id')::uuid,did,p_body->>'principal',p_body->>'tool',p_body->'args','queued',to_timestamp((p_body->>'deadline')::double precision/1000),p_body->>'fingerprint',to_timestamp(coalesce((p_body->>'dispatchDeadline')::double precision,(p_body->>'deadline')::double precision)/1000),case when p_action='admin_submit' then p_body->>'adminTicket' else null end,case when p_action='admin_submit' then encode(sha256(convert_to(p_body->>'adminTicket','UTF8')),'hex') else null end,case when p_action='admin_submit' then p_body->>'adminArgsCanonical' else null end,case when p_action='admin_submit' then encode(sha256(convert_to(p_body->>'adminArgsCanonical','UTF8')),'hex') else null end);
    if p_action='admin_submit' then return jsonb_build_object('accepted',true,'existing',false,'adminTicketStored',true,'requestId',p_body->>'id','fingerprint',p_body->>'fingerprint','storedTicketSha256',encode(sha256(convert_to(p_body->>'adminTicket','UTF8')),'hex'));end if;
    return jsonb_build_object('accepted',true);
  elsif p_action='complete' then
    -- A request-row lock can also outlive the execution deadline. Lock the
    -- exact request before taking the completion decision's timestamp.
    select * into j from pc_connection.requests where id=(p_body->>'id')::uuid and device_id=did for update;
    clock_now:=clock_timestamp();
    if not found or not (p_body ? 'result') or p_body->>'session' is null then raise exception 'DEVICE_RESULT_STALE';end if;
    if d.session is distinct from p_body->>'session' then raise exception 'DEVICE_RESULT_STALE';end if;
    -- A duplicate completion is acknowledgement only, not a second write.
    -- Never restore cleared result bytes or resurrect an expired/unknown job.
    if j.state='completed' and j.session=p_body->>'session' and
       j.result_sha256=encode(sha256(convert_to((p_body->'result')::text,'UTF8')),'hex') then
      return jsonb_build_object('accepted',true,'existing',true);
    end if;
    update pc_connection.requests set state='completed',result=p_body->'result',
      result_sha256=encode(sha256(convert_to((p_body->'result')::text,'UTF8')),'hex'),args='{}',admin_ticket=null,admin_args_canonical=null
      where id=(p_body->>'id')::uuid and device_id=did and state='dispatched' and session=p_body->>'session' and deadline>=clock_now;
    if not found then raise exception 'DEVICE_RESULT_STALE';end if;
    return jsonb_build_object('accepted',true);
  elsif p_action='result' then
    select * into j from pc_connection.requests where id=(p_body->>'id')::uuid and device_id=did;
    if not found then raise exception 'DEVICE_REQUEST_UNKNOWN';end if;
    if p_body ? 'principal' and j.principal<>p_body->>'principal' then raise exception 'DEVICE_REQUEST_OWNER_MISMATCH';end if;
    return jsonb_build_object('requestId',j.id,'state',j.state,'result',j.result,'deadline',extract(epoch from j.deadline)*1000);
  elsif p_action='ack' then
    update pc_connection.requests set result=null,args='{}',admin_ticket=null,admin_args_canonical=null where id=(p_body->>'id')::uuid and device_id=did and state not in ('queued','dispatched');
    return jsonb_build_object('accepted',true);
  end if;
  raise exception 'CONNECTION_ACTION_UNKNOWN';
end $$;
revoke all on schema pc_connection from public,anon,authenticated;
revoke all on all tables in schema pc_connection from public,anon,authenticated;
revoke all on function public.pc_connection_dispatch(text,text,jsonb) from public;
grant execute on function public.pc_connection_dispatch(text,text,jsonb) to anon,authenticated,service_role;
