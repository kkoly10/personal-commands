-- Additive Kocre enrollment and diagnostic authorization. The owner dispatcher,
-- existing endpoint identities and pcs_v1 grants are unchanged.
create table if not exists pc_connection.managed_enrollments (
 integration_id text not null check(integration_id ~ '^[a-z0-9][a-z0-9_-]{0,79}$'),
 organization_id uuid not null, enrollment_id uuid not null,
 issue_request_id uuid, invitation_hash text unique check(invitation_hash ~ '^[a-f0-9]{64}$'),
 label text, platform text check(platform in ('win32','darwin')),
 invitation_expires_at timestamptz, created_at timestamptz not null default clock_timestamp(),
 consumed_at timestamptz, consume_attempt_id uuid, consume_fingerprint text,
 device_id uuid unique references pc_connection.devices(id),
 grant_policy_id text check(grant_policy_id='kocre-health-diagnostics-v1'),
 grant_revision integer not null default 0 check(grant_revision>=0), grant_expires_at timestamptz,
 revoked_at timestamptz,
 primary key(integration_id,organization_id,enrollment_id),
 check((issue_request_id is null and invitation_hash is null and label is null and platform is null and invitation_expires_at is null and revoked_at is not null)
    or (issue_request_id is not null and invitation_hash is not null and label is not null and platform is not null and invitation_expires_at is not null)),
 check((consumed_at is null and consume_attempt_id is null and consume_fingerprint is null and device_id is null)
    or (consumed_at is not null and consume_attempt_id is not null and consume_fingerprint is not null and device_id is not null))
);
create table if not exists pc_connection.managed_enrollment_receipts (
 integration_id text not null, request_id uuid not null,
 organization_id uuid not null,enrollment_id uuid not null,
 action text not null check(action in ('issue','grant','revoke')),
 payload jsonb not null, created_at timestamptz not null default clock_timestamp(),
 primary key(integration_id,request_id),
 foreign key(integration_id,organization_id,enrollment_id) references pc_connection.managed_enrollments(integration_id,organization_id,enrollment_id)
);

create or replace function pc_connection.managed_enrollment_status(e pc_connection.managed_enrollments)
returns jsonb language sql stable set search_path=pg_catalog,pc_connection as $$
 select jsonb_build_object('version',1,'integrationId',e.integration_id,'organizationId',e.organization_id,'enrollmentId',e.enrollment_id,
  'issueRequestId',e.issue_request_id,'invitationHash',e.invitation_hash,'label',e.label,'platform',e.platform,
  'phase',case when e.revoked_at is not null then 'revoked' when e.consumed_at is not null then 'consumed' when e.invitation_expires_at<=clock_timestamp() then 'expired' else 'invited' end,
  'expiresAt',floor(extract(epoch from e.invitation_expires_at)*1000),'createdAt',floor(extract(epoch from e.created_at)*1000),
  'consumedAt',floor(extract(epoch from e.consumed_at)*1000),'revokedAt',floor(extract(epoch from e.revoked_at)*1000),
  'device',(select jsonb_build_object('id',d.id,'label',d.label,'platform',d.platform,'hostname',d.hostname,
     'status',case when d.revoked then 'revoked' when d.last_seen>clock_timestamp()-interval '45 seconds' then 'online' else 'offline' end,
     'lastSeen',floor(extract(epoch from d.last_seen)*1000),
     'capabilities',(select coalesce(jsonb_agg(x),'[]'::jsonb) from jsonb_array_elements(d.capabilities) x where x#>>'{}' in ('system.health','system.info')))
   from pc_connection.devices d where d.id=e.device_id),
  'grant',jsonb_build_object('policyId',e.grant_policy_id,'revision',e.grant_revision,'expiresAt',floor(extract(epoch from e.grant_expires_at)*1000),
   'revokedAt',floor(extract(epoch from e.revoked_at)*1000),'active',e.revoked_at is null and e.grant_policy_id is not null and e.grant_expires_at>clock_timestamp()
     and exists(select 1 from pc_connection.devices d where d.id=e.device_id and not d.revoked)))
$$;

create or replace function public.pc_integration_dispatch(p_transport text,p_action text,p_body jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pc_connection as $$
declare e pc_connection.managed_enrollments; receipt pc_connection.managed_enrollment_receipts; d pc_connection.devices;
 integration text; organization uuid; enrollment uuid; rid uuid; identity text; payload jsonb; value jsonb; fingerprint text;
 clock_now timestamptz; authority_expiry timestamptz; grant_expiry timestamptz;
begin
 if not exists(select 1 from pc_connection.config where transport_hash=encode(sha256(convert_to(p_transport,'UTF8')),'hex')) then
  raise exception using errcode='PT401',message='CONNECTION_TRANSPORT_REQUIRED';
 end if;
 if jsonb_typeof(p_body)<>'object' or octet_length(p_body::text)>650000 then raise exception using errcode='PT400',message='INTEGRATION_INPUT_INVALID';end if;
 clock_now:=clock_timestamp();

 if p_action='consume' then
  if p_body->>'protocolVersion'<>'2' or p_body->>'invitationHash' !~ '^[a-f0-9]{64}$' or p_body->>'tokenHash' !~ '^[a-f0-9]{64}$'
   or jsonb_typeof(p_body->'capabilities')<>'array' or jsonb_typeof(p_body->'tools')<>'array'
   or jsonb_array_length(p_body->'capabilities')>200 or jsonb_array_length(p_body->'tools')>200 or octet_length((p_body->'tools')::text)>600000
   or p_body->>'platform' not in ('win32','darwin') or coalesce(length(p_body->>'hostname'),0) not between 1 and 120
   then raise exception using errcode='PT400',message='INTEGRATION_INPUT_INVALID';end if;
  select * into e from pc_connection.managed_enrollments where invitation_hash=p_body->>'invitationHash' for update;
  clock_now:=clock_timestamp();
  if not found or e.organization_id is distinct from (p_body->>'organizationId')::uuid or e.enrollment_id is distinct from (p_body->>'enrollmentId')::uuid
   or e.platform is distinct from p_body->>'platform' or not exists(select 1 from jsonb_array_elements(p_body->'allowedIssuers') issuer
     where issuer->>'id'=e.integration_id and to_timestamp((issuer->>'expiresAt')::double precision/1000)>clock_now)
   then raise exception using errcode='PT403',message='INTEGRATION_INVITATION_INVALID';end if;
  if e.revoked_at is not null then raise exception using errcode='PT409',message='INTEGRATION_ENROLLMENT_REVOKED';end if;
  fingerprint:=encode(sha256(convert_to((p_body-'allowedIssuers')::text,'UTF8')),'hex');
  if e.consumed_at is not null then
   if e.consume_fingerprint is distinct from fingerprint or e.device_id is distinct from (p_body->>'deviceId')::uuid
    or e.consume_attempt_id is distinct from (p_body->>'attemptId')::uuid then raise exception using errcode='PT409',message='INTEGRATION_CONSUME_CONFLICT';end if;
   if not exists(select 1 from pc_connection.devices where id=e.device_id and token_hash=p_body->>'tokenHash' and not revoked)
    then raise exception using errcode='PT409',message='INTEGRATION_ENROLLMENT_REVOKED';end if;
  else
   if e.invitation_expires_at<=clock_now then raise exception using errcode='PT403',message='INTEGRATION_INVITATION_INVALID';end if;
   if exists(select 1 from pc_connection.devices where id=(p_body->>'deviceId')::uuid) then raise exception using errcode='PT409',message='INTEGRATION_DEVICE_EXISTS';end if;
   insert into pc_connection.devices(id,label,platform,hostname,capabilities,token_hash,tool_catalog)
    values((p_body->>'deviceId')::uuid,e.label,e.platform,p_body->>'hostname',p_body->'capabilities',p_body->>'tokenHash',p_body->'tools') on conflict(id) do nothing;
   if not found then raise exception using errcode='PT409',message='INTEGRATION_DEVICE_EXISTS';end if;
   update pc_connection.managed_enrollments set consumed_at=clock_now,consume_attempt_id=(p_body->>'attemptId')::uuid,
    consume_fingerprint=fingerprint,device_id=(p_body->>'deviceId')::uuid
    where integration_id=e.integration_id and organization_id=e.organization_id and enrollment_id=e.enrollment_id returning * into e;
  end if;
  return jsonb_build_object('protocolVersion',2,'integrationId',e.integration_id,'organizationId',e.organization_id,'enrollmentId',e.enrollment_id,
   'attemptId',e.consume_attempt_id,'deviceId',e.device_id,'platform',e.platform,'consumedAt',floor(extract(epoch from e.consumed_at)*1000));
 end if;

 integration:=p_body->>'integrationId';organization:=(p_body->>'organizationId')::uuid;enrollment:=(p_body->>'enrollmentId')::uuid;
 authority_expiry:=to_timestamp((p_body->>'authorityExpiresAt')::double precision/1000);
 if integration is null or integration !~ '^[a-z0-9][a-z0-9_-]{0,79}$' or organization is null or enrollment is null or authority_expiry is null
  or authority_expiry<=clock_now or p_body->'allowedPolicies' is distinct from '["kocre-health-diagnostics-v1"]'::jsonb
  then raise exception using errcode='PT403',message='INTEGRATION_SCOPE_DENIED';end if;
 -- Stable JSON spelling matches integrationPrincipal in the server module.
 identity:=encode(sha256(convert_to('["pc-managed-enrollment-v1",'||to_json(integration)::text||','||to_json(organization::text)::text||','||to_json(enrollment::text)::text||']','UTF8')),'hex');
 if p_action in ('issue','grant','revoke') then
  rid:=(p_body->>'requestId')::uuid;
  if rid is null then raise exception using errcode='PT400',message='INTEGRATION_INPUT_INVALID';end if;
  perform pg_advisory_xact_lock(hashtextextended('pc-managed-request:'||integration||':'||rid::text,0));
 end if;
 -- Includes an absent enrollment: disconnect can persist a tombstone before an
 -- in-flight issue request arrives. The lock order is enrollment, then device.
 perform pg_advisory_xact_lock(hashtextextended('pc-managed:'||integration||':'||organization::text||':'||enrollment::text,0));
 select * into e from pc_connection.managed_enrollments where integration_id=integration and organization_id=organization and enrollment_id=enrollment for update;
 clock_now:=clock_timestamp();
 if authority_expiry<=clock_now then raise exception using errcode='PT401',message='INTEGRATION_AUTHENTICATION_REQUIRED';end if;
 payload:=p_body-'integrationId'-'authorityExpiresAt'-'allowedPolicies';
 if p_action in ('issue','grant','revoke') then
  select * into receipt from pc_connection.managed_enrollment_receipts where integration_id=integration and managed_enrollment_receipts.request_id=rid;
  if found then
   if receipt.action<>p_action or receipt.organization_id<>organization or receipt.enrollment_id<>enrollment or receipt.payload<>payload
    then raise exception using errcode='PT409',message='INTEGRATION_REQUEST_CONFLICT';end if;
   return pc_connection.managed_enrollment_status(e);
  end if;
 end if;
 if p_action='issue' then
  if e.revoked_at is not null then raise exception using errcode='PT409',message='INTEGRATION_ENROLLMENT_REVOKED';end if;
  if e.enrollment_id is not null then raise exception using errcode='PT409',message='INTEGRATION_ENROLLMENT_CONFLICT';end if;
  grant_expiry:=to_timestamp((p_body->>'expiresAt')::double precision/1000);
  if grant_expiry is null or grant_expiry<=clock_now or grant_expiry>clock_now+interval '24 hours' or grant_expiry>authority_expiry
   or p_body->>'invitationHash' !~ '^[a-f0-9]{64}$' or coalesce(length(btrim(p_body->>'label')),0) not between 1 and 80
   or p_body->>'platform' not in ('win32','darwin') then raise exception using errcode='PT400',message='INTEGRATION_INPUT_INVALID';end if;
  insert into pc_connection.managed_enrollments(integration_id,organization_id,enrollment_id,issue_request_id,invitation_hash,label,platform,invitation_expires_at)
   values(integration,organization,enrollment,rid,p_body->>'invitationHash',p_body->>'label',p_body->>'platform',grant_expiry)
   on conflict(invitation_hash) do nothing returning * into e;
  if not found then raise exception using errcode='PT409',message='INTEGRATION_ENROLLMENT_CONFLICT';end if;
 elsif p_action='revoke' then
  if e.enrollment_id is null then
   insert into pc_connection.managed_enrollments(integration_id,organization_id,enrollment_id,revoked_at,grant_revision)
    values(integration,organization,enrollment,clock_now,1) returning * into e;
  elsif e.revoked_at is null then
   if e.device_id is not null then
    perform 1 from pc_connection.devices where id=e.device_id for update;
    -- An already-dispatched native effect cannot be undone by this transaction.
    -- Keep its receipt available; prevent any queued action from starting later.
    update pc_connection.requests set state='not_started',result=jsonb_build_object('error',jsonb_build_object('code','INTEGRATION_ENROLLMENT_REVOKED','outcome','not_started','retrySafe',false)),
     args='{}',admin_ticket=null,admin_args_canonical=null
     where device_id=e.device_id and principal=identity and state='queued';
   end if;
   update pc_connection.managed_enrollments set revoked_at=clock_timestamp(),grant_revision=grant_revision+1
    where integration_id=integration and organization_id=organization and enrollment_id=enrollment returning * into e;
  end if;
 elsif e.enrollment_id is null then raise exception using errcode='PT404',message='INTEGRATION_ENROLLMENT_UNKNOWN';
 elsif p_action='status' then
  if p_body ? 'invitationHash' and e.invitation_hash is distinct from p_body->>'invitationHash' then raise exception using errcode='PT409',message='INTEGRATION_INVITATION_MISMATCH';end if;
  return pc_connection.managed_enrollment_status(e);
 elsif p_action='grant' then
  if e.revoked_at is not null then raise exception using errcode='PT409',message='INTEGRATION_ENROLLMENT_REVOKED';end if;
  if e.device_id is null or e.device_id is distinct from (p_body->>'deviceId')::uuid then raise exception using errcode='PT403',message='INTEGRATION_SCOPE_DENIED';end if;
  select * into d from pc_connection.devices where id=e.device_id for update;
  clock_now:=clock_timestamp();
  if not found or d.revoked then raise exception using errcode='PT409',message='INTEGRATION_ENROLLMENT_REVOKED';end if;
  if e.grant_revision is distinct from (p_body->>'expectedRevision')::integer then raise exception using errcode='PT409',message='INTEGRATION_REVISION_CONFLICT';end if;
  grant_expiry:=to_timestamp((p_body->>'expiresAt')::double precision/1000);
  if p_body->>'policyId' is distinct from 'kocre-health-diagnostics-v1' or grant_expiry is null or grant_expiry<=clock_now
   or grant_expiry>clock_now+interval '7 days' or grant_expiry>authority_expiry then raise exception using errcode='PT400',message='INTEGRATION_INPUT_INVALID';end if;
  update pc_connection.managed_enrollments set grant_policy_id='kocre-health-diagnostics-v1',grant_expires_at=grant_expiry,grant_revision=grant_revision+1
   where integration_id=integration and organization_id=organization and enrollment_id=enrollment returning * into e;
 elsif p_action in ('capabilities','submit','result') then
  if e.device_id is null or e.device_id is distinct from (p_body->>'deviceId')::uuid then raise exception using errcode='PT403',message='INTEGRATION_SCOPE_DENIED';end if;
  if p_action='result' then
   -- Read only a prior invocation of this exact integration/org/enrollment.
   -- This remains available after offboarding, without granting new work.
   select * into d from pc_connection.devices where id=e.device_id for update;
   if not found then raise exception using errcode='PT403',message='INTEGRATION_SCOPE_DENIED';end if;
   if not d.revoked then
    -- Preserve the original timeout/retention reconciliation even when this
    -- endpoint stopped polling. Receipt lookup must not leave expired work
    -- queued forever merely because the integration grant was withdrawn.
    return public.pc_connection_dispatch(p_transport,'result',jsonb_build_object('deviceId',e.device_id,'id',p_body->>'id','principal',identity));
   end if;
   -- Owner-level device revocation already terminalizes its outstanding work.
   -- The original dispatcher then refuses the device; keep only this scoped
   -- historical receipt readable, with no fresh work or identity restoration.
   select jsonb_build_object('requestId',r.id,'state',r.state,'result',r.result,'deadline',floor(extract(epoch from r.deadline)*1000)) into value
    from pc_connection.requests r where r.id=(p_body->>'id')::uuid and r.device_id=e.device_id and r.principal=identity;
   if value is null then raise exception 'DEVICE_REQUEST_UNKNOWN';end if;return value;
  end if;
  if e.revoked_at is not null then raise exception using errcode='PT409',message='INTEGRATION_ENROLLMENT_REVOKED';end if;
  select * into d from pc_connection.devices where id=e.device_id for update;clock_now:=clock_timestamp();
  if not found or d.revoked then raise exception using errcode='PT409',message='INTEGRATION_ENROLLMENT_REVOKED';end if;
  if e.grant_policy_id is distinct from 'kocre-health-diagnostics-v1' then raise exception using errcode='PT403',message='INTEGRATION_GRANT_REQUIRED';end if;
  if e.grant_expires_at<=clock_now or authority_expiry<=clock_now then raise exception using errcode='PT403',message='INTEGRATION_GRANT_EXPIRED';end if;
  if p_action='capabilities' then return pc_connection.managed_enrollment_status(e)||jsonb_build_object('tools',d.tool_catalog);end if;
  if p_body->>'tool' not in ('system.health','system.info') or p_body->'args' is distinct from '{}'::jsonb
   or p_body->>'principal' is distinct from identity then raise exception using errcode='PT403',message='INTEGRATION_SCOPE_DENIED';end if;
  value:=p_body||jsonb_build_object('principal',identity,'deadline',least((p_body->>'deadline')::numeric,floor(extract(epoch from e.grant_expires_at)*1000),floor(extract(epoch from authority_expiry)*1000)),
   'dispatchDeadline',least((p_body->>'dispatchDeadline')::numeric,floor(extract(epoch from e.grant_expires_at)*1000),floor(extract(epoch from authority_expiry)*1000)));
  return public.pc_connection_dispatch(p_transport,'submit',value);
 else raise exception using errcode='PT400',message='INTEGRATION_INPUT_INVALID';
 end if;
 insert into pc_connection.managed_enrollment_receipts(integration_id,request_id,organization_id,enrollment_id,action,payload)
  values(integration,rid,organization,enrollment,p_action,payload);
 return pc_connection.managed_enrollment_status(e);
end $$;
revoke all on pc_connection.managed_enrollments,pc_connection.managed_enrollment_receipts from public,anon,authenticated;
revoke all on function pc_connection.managed_enrollment_status(pc_connection.managed_enrollments) from public,anon,authenticated;
revoke all on function public.pc_integration_dispatch(text,text,jsonb) from public;
grant execute on function public.pc_integration_dispatch(text,text,jsonb) to anon,authenticated,service_role;
