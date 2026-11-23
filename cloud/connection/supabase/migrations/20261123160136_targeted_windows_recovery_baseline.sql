-- The current publication still owns sequence and renewal. After a targeted
-- Windows recovery, look up the most recent actually published Mac artifact
-- for continuity checks without making that older release an offer.
create function pc_releases.platform_baseline(p_transport text,p_action text,p_body jsonb)
returns jsonb language plpgsql stable security definer set search_path='pg_catalog'
as $function$
declare
 transport_digest text:=encode(sha256(convert_to(p_transport,'UTF8')),'hex');
 account text:=p_body->>'accountId';
 ch text:=p_body->>'channel';
 wanted_arch text:=p_body->>'arch';
 head_digest text:=p_body->>'expectedHeadDigest';
 head pc_releases.releases;
 baseline pc_releases.releases;
begin
 if p_transport is null or not exists(select 1 from pc_connection.config where transport_hash=transport_digest) then
  raise exception 'CONNECTION_TRANSPORT_REQUIRED';
 end if;
 if p_action is distinct from 'read' or jsonb_typeof(p_body) is distinct from 'object' then
  raise exception 'RELEASE_PLATFORM_BASELINE_INPUT_INVALID';
 end if;
 if (select array_agg(key order by key) from jsonb_object_keys(p_body) keys(key)) is distinct from array['accountId','arch','channel','expectedHeadDigest']::text[] or
  account is null or account !~ '^[a-f0-9]{64}$' or ch is distinct from 'owner-development' or
  wanted_arch is null or wanted_arch not in ('x64','arm64') or head_digest is null or head_digest !~ '^[a-f0-9]{64}$' then
  raise exception 'RELEASE_PLATFORM_BASELINE_INPUT_INVALID';
 end if;
 if not exists(select 1 from pc_releases.accounts where account_id=account and transport_hash=transport_digest) then
  raise exception 'RELEASE_ACCOUNT_MISMATCH';
 end if;
 select r.* into head from pc_releases.releases r join pc_releases.channels h using(account_id,channel,sequence)
  where h.account_id=account and h.channel=ch;
 if head.digest is distinct from head_digest then raise exception 'RELEASE_CHANNEL_HEAD_CHANGED';end if;
 if left(head.manifest->>'releaseId',length('targeted-v1-windows-recovery-')) is distinct from 'targeted-v1-windows-recovery-' or
  head.manifest->'artifacts' @> '[{"platform":"darwin"}]'::jsonb then
  raise exception 'RELEASE_PLATFORM_BASELINE_INPUT_INVALID';
 end if;
 select r.* into baseline from pc_releases.releases r
  where r.account_id=account and r.channel=ch and r.sequence<head.sequence and
   r.manifest->'artifacts' @> jsonb_build_array(jsonb_build_object('platform','darwin','arch',wanted_arch))
  order by r.sequence desc limit 1;
 return jsonb_build_object('template',case when baseline.digest is not null then
  jsonb_build_object('digest',baseline.digest,'manifest',baseline.manifest,'envelope',baseline.envelope) end);
end
$function$;
revoke all on function pc_releases.platform_baseline(text,text,jsonb) from public;
grant execute on function pc_releases.platform_baseline(text,text,jsonb) to anon,authenticated,service_role;

create function public.pc_release_platform_baseline(p_transport text,p_action text,p_body jsonb default '{}'::jsonb)
returns jsonb language sql stable security invoker set search_path='pg_catalog'
as $wrapper$ select pc_releases.platform_baseline(p_transport,p_action,p_body); $wrapper$;
revoke all on function public.pc_release_platform_baseline(text,text,jsonb) from public;
grant execute on function public.pc_release_platform_baseline(text,text,jsonb) to anon,authenticated,service_role;
