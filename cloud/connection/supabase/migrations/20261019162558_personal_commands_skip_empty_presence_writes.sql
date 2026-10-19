-- Preserve the current authenticated dispatcher and change one exact poll statement.
-- Refuse drift; this migration changes no device rows, tables, policies or grants.
do $migration$
declare
  definition text := pg_get_functiondef('public.pc_connection_dispatch(text,text,jsonb)'::regprocedure);
  before_hash text := '0ac629e9da81cda0ac0d7606974b8a4a';
  after_hash text := '954501e4ec29421d156a229d303a8f50';
  old_sql text := $old$    update pc_connection.devices set session=p_body->>'session',last_seen=case when coalesce((p_body->>'presence')::boolean,true) then clock_now else last_seen end where id=did;$old$;
  new_sql text := $new$    -- PostgreSQL still writes a new row version when assigned values match.
    -- An internal queue check retains the row lock but needs no presence write.
    update pc_connection.devices set session=p_body->>'session',last_seen=case when coalesce((p_body->>'presence')::boolean,true) then clock_now else last_seen end
      where id=did and (coalesce((p_body->>'presence')::boolean,true) or session is distinct from p_body->>'session');$new$;
begin
  if md5(definition)=after_hash then return; end if;
  if md5(definition)<>before_hash or (length(definition)-length(replace(definition,old_sql,'')))/length(old_sql)<>1 then
    raise exception 'PC_CONNECTION_SOURCE_CHANGED';
  end if;
  execute replace(definition,old_sql,new_sql);
end
$migration$;
