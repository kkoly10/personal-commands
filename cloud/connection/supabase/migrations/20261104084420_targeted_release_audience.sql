-- Protocol v1 targeted releases use an owner-signed releaseId namespace.
-- Historical shared releases retain compatible-fleet auto-assignment.
create function pc_releases.enforce_targeted_release_audience()
returns trigger language plpgsql security invoker set search_path='pg_catalog'
as $function$
begin
 if left(new.manifest->>'releaseId',12)='targeted-v1-' and exists(
  select 1 from pc_releases.releases prior
  where prior.account_id=new.account_id and prior.channel=new.channel
   and prior.manifest->>'releaseId'=new.manifest->>'releaseId'
   and prior.manifest->'deviceIds' is distinct from new.manifest->'deviceIds'
 ) then raise exception 'RELEASE_ID_REUSED';end if;
 return new;
end
$function$;
revoke all on function pc_releases.enforce_targeted_release_audience() from public,anon,authenticated,service_role;
create trigger enforce_targeted_release_audience before insert on pc_releases.releases
for each row execute function pc_releases.enforce_targeted_release_audience();

create function pc_releases.enforce_targeted_offer_audience()
returns trigger language plpgsql security invoker set search_path='pg_catalog'
as $function$
declare approved jsonb; candidate jsonb;
begin
 select manifest into approved from pc_releases.releases
 where account_id=new.account_id and channel=new.channel and sequence=new.sequence;
 if approved is null then raise exception 'RELEASE_STORAGE_CORRUPT';end if;
 if left(approved->>'releaseId',12)='targeted-v1-' then
  if not coalesce(approved->'deviceIds' @> jsonb_build_array(new.device_id::text),false)
   then raise exception 'RELEASE_AUDIENCE_DENIED';end if;
  candidate:=convert_from(decode(new.envelope->>'payload','base64'),'UTF8')::jsonb;
  if candidate->'deviceIds' is distinct from jsonb_build_array(new.device_id::text)
   then raise exception 'RELEASE_OFFER_INVALID';end if;
 end if;
 return new;
end
$function$;
revoke all on function pc_releases.enforce_targeted_offer_audience() from public,anon,authenticated,service_role;
create trigger enforce_targeted_offer_audience before insert or update on pc_releases.offers
for each row execute function pc_releases.enforce_targeted_offer_audience();
