-- Only for the pre-issuance window. Once a signed receipt exists, retain the
-- immutable record and recover by deploying a corrected signer instead.
begin;
do $block$
begin
 if to_regclass('pc_releases.sign_receipts') is null or
  to_regprocedure('pc_releases.sign_dispatch(text,text,jsonb)') is null or
  to_regprocedure('public.pc_release_sign_dispatch(text,text,jsonb)') is null or
  to_regprocedure('pc_releases.enforce_sign_receipt_sequence()') is null or
  not exists(select 1 from pg_trigger where tgrelid='pc_releases.releases'::regclass and tgname='enforce_sign_receipt_sequence' and not tgisinternal) then
  raise exception 'RELEASE_SIGN_ROLLBACK_SOURCE_MISSING';
 end if;
 if exists(select 1 from pc_releases.sign_receipts) then raise exception 'RELEASE_SIGN_ROLLBACK_RECEIPTS_EXIST';end if;
 if md5(pg_get_functiondef('pc_releases.sign_dispatch(text,text,jsonb)'::regprocedure))<>'ef4aeee5871aade19695f735d7def0b4' or
  md5(pg_get_functiondef('public.pc_release_sign_dispatch(text,text,jsonb)'::regprocedure))<>'0c262950f8ba64025e200b52584d2117' or
  md5(pg_get_functiondef('pc_releases.enforce_sign_receipt_sequence()'::regprocedure))<>'4e720671222f9f3cca7693e3e84f2221' then
  raise exception 'RELEASE_SIGN_ROLLBACK_SOURCE_CHANGED';
 end if;
end $block$;
drop trigger enforce_sign_receipt_sequence on pc_releases.releases;
drop function pc_releases.enforce_sign_receipt_sequence();
drop function public.pc_release_sign_dispatch(text,text,jsonb);
drop function pc_releases.sign_dispatch(text,text,jsonb);
drop table pc_releases.sign_receipts;
commit;
