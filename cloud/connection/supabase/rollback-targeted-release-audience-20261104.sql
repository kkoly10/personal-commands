-- Pre-publication rollback only. A published targeted head requires its
-- audience guard to remain in place until a reviewed replacement exists.
begin;
do $preflight$
begin
 if exists(select 1 from pc_releases.releases where left(manifest->>'releaseId',12)='targeted-v1-') then
  raise exception 'TARGETED_RELEASE_ROLLBACK_REQUIRES_REVIEW';
 end if;
 if to_regprocedure('pc_releases.enforce_targeted_release_audience()') is null
  or to_regprocedure('pc_releases.enforce_targeted_offer_audience()') is null
  or not exists(select 1 from pg_trigger where tgrelid='pc_releases.releases'::regclass and tgname='enforce_targeted_release_audience' and not tgisinternal)
  or not exists(select 1 from pg_trigger where tgrelid='pc_releases.offers'::regclass and tgname='enforce_targeted_offer_audience' and not tgisinternal) then
  raise exception 'TARGETED_RELEASE_ROLLBACK_STATE_MISMATCH';
 end if;
 if md5(pg_get_functiondef('pc_releases.enforce_targeted_release_audience()'::regprocedure))
   <> 'a60c2426531baa046554cb2e73523348'
  or md5(pg_get_functiondef('pc_releases.enforce_targeted_offer_audience()'::regprocedure))
   <> '08726729c5202e8d7cb49db64c5f6cb4' then
  raise exception 'TARGETED_RELEASE_ROLLBACK_SOURCE_MISMATCH';
 end if;
end
$preflight$;
drop trigger enforce_targeted_offer_audience on pc_releases.offers;
drop trigger enforce_targeted_release_audience on pc_releases.releases;
drop function pc_releases.enforce_targeted_offer_audience();
drop function pc_releases.enforce_targeted_release_audience();
commit;
