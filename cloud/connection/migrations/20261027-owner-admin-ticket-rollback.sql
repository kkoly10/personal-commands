begin;
set local lock_timeout='5s';
set local statement_timeout='20s';
do $pc_admin_rollback$
declare current_definition text; begin
 select pg_get_functiondef(oid) into current_definition from pg_proc where oid='public.pc_connection_dispatch(text,text,jsonb)'::regprocedure;
 if md5(current_definition)='c0e455db2799126836668ccebc62b8a5' then return; end if;
 if (select md5(prosrc) from pg_proc where oid='public.pc_connection_dispatch(text,text,jsonb)'::regprocedure)<>'fc9c5d87569f3b60c5cc30d3cc74d18e' then raise exception 'PC_ADMIN_ROLLBACK_DRIFT'; end if;
 if exists(select 1 from pc_connection.requests where tool='system.admin.exec' and state in ('queued','dispatched')) then raise exception 'PC_ADMIN_ROLLBACK_BUSY'; end if;
 current_definition:=replace(current_definition,$new_9$    update pc_connection.requests set result=null,args='{}',admin_ticket=null,admin_args_canonical=null where id=(p_body->>'id')::uuid and device_id=did and state not in ('queued','dispatched');
$new_9$,$old_9$    update pc_connection.requests set result=null,args='{}' where id=(p_body->>'id')::uuid and device_id=did and state not in ('queued','dispatched');
$old_9$);
 current_definition:=replace(current_definition,$new_8$    update pc_connection.requests set state='completed',result=p_body->'result',args='{}',admin_ticket=null,admin_args_canonical=null
$new_8$,$old_8$    update pc_connection.requests set state='completed',result=p_body->'result',args='{}'
$old_8$);
 current_definition:=replace(current_definition,$new_7$    insert into pc_connection.requests(id,device_id,principal,tool,args,state,deadline,fingerprint,dispatch_deadline,admin_ticket,admin_ticket_sha256,admin_args_canonical,admin_args_sha256)
      values((p_body->>'id')::uuid,did,p_body->>'principal',p_body->>'tool',p_body->'args','queued',to_timestamp((p_body->>'deadline')::double precision/1000),p_body->>'fingerprint',to_timestamp(coalesce((p_body->>'dispatchDeadline')::double precision,(p_body->>'deadline')::double precision)/1000),case when p_action='admin_submit' then p_body->>'adminTicket' else null end,case when p_action='admin_submit' then encode(sha256(convert_to(p_body->>'adminTicket','UTF8')),'hex') else null end,case when p_action='admin_submit' then p_body->>'adminArgsCanonical' else null end,case when p_action='admin_submit' then encode(sha256(convert_to(p_body->>'adminArgsCanonical','UTF8')),'hex') else null end);
    if p_action='admin_submit' then return jsonb_build_object('accepted',true,'existing',false,'adminTicketStored',true,'requestId',p_body->>'id','fingerprint',p_body->>'fingerprint','storedTicketSha256',encode(sha256(convert_to(p_body->>'adminTicket','UTF8')),'hex'));end if;
$new_7$,$old_7$    insert into pc_connection.requests(id,device_id,principal,tool,args,state,deadline,fingerprint,dispatch_deadline)
      values((p_body->>'id')::uuid,did,p_body->>'principal',p_body->>'tool',p_body->'args','queued',to_timestamp((p_body->>'deadline')::double precision/1000),p_body->>'fingerprint',to_timestamp(coalesce((p_body->>'dispatchDeadline')::double precision,(p_body->>'deadline')::double precision)/1000));
$old_7$);
 current_definition:=replace(current_definition,$new_6$      if j.device_id<>did or j.principal<>p_body->>'principal' or j.fingerprint is distinct from p_body->>'fingerprint' or j.tool<>p_body->>'tool' then raise exception 'DEVICE_REQUEST_ID_CONFLICT';end if;
      if p_action='admin_submit' then
        if (j.state in ('queued','dispatched') and j.args<>p_body->'args') or j.admin_ticket_sha256 is null or j.admin_args_sha256 is distinct from encode(sha256(convert_to(p_body->>'adminArgsCanonical','UTF8')),'hex') then raise exception 'DEVICE_REQUEST_ID_CONFLICT';end if;
        return jsonb_build_object('accepted',true,'existing',true,'adminTicketStored',true,'requestId',j.id,'fingerprint',j.fingerprint,'storedTicketSha256',j.admin_ticket_sha256);
      end if;
$new_6$,$old_6$      if j.device_id<>did or j.principal<>p_body->>'principal' or j.fingerprint is distinct from p_body->>'fingerprint' then raise exception 'DEVICE_REQUEST_ID_CONFLICT';end if;
$old_6$);
 current_definition:=replace(current_definition,$new_5$    return jsonb_build_object('id',j.id,'tool',j.tool,'args',j.args,'principal',j.principal,'deadline',extract(epoch from j.deadline)*1000)
      || case when j.tool='system.admin.exec' then jsonb_build_object('adminTicket',j.admin_ticket,'adminArgsCanonical',j.admin_args_canonical,'fingerprint',j.fingerprint,'dispatchDeadline',extract(epoch from j.dispatch_deadline)*1000) else '{}'::jsonb end;
  elsif p_action in ('submit','admin_submit') then
    if p_action='submit' and p_body->>'tool'='system.admin.exec' then raise exception 'ADMIN_TICKET_REQUIRED';end if;
    if p_action='admin_submit' and (p_body->>'tool'<>'system.admin.exec' or p_body->>'adminTicket' is null or length(p_body->>'adminTicket')>8192 or p_body->>'adminTicket' !~ '^[A-Za-z0-9_-]+[.][A-Za-z0-9_-]+$' or p_body->>'fingerprint' !~ '^[a-f0-9]{64}$' or p_body->>'adminArgsCanonical' is null or length(p_body->>'adminArgsCanonical')>65536) then raise exception 'ADMIN_TICKET_INVALID';end if;
    if p_action='admin_submit' and (p_body->>'adminArgsCanonical')::jsonb is distinct from p_body->'args' then raise exception 'ADMIN_TICKET_INVALID';end if;
$new_5$,$old_5$    return jsonb_build_object('id',j.id,'tool',j.tool,'args',j.args,'principal',j.principal,'deadline',extract(epoch from j.deadline)*1000);
  elsif p_action='submit' then
$old_5$);
 current_definition:=replace(current_definition,$new_4$    select * into j from pc_connection.requests where device_id=did and state='queued' and deadline>clock_now and coalesce(dispatch_deadline,deadline)>clock_now and (tool<>'system.admin.exec' or admin_ticket is not null) order by created_at for update skip locked limit 1;
$new_4$,$old_4$    select * into j from pc_connection.requests where device_id=did and state='queued' and deadline>clock_now and coalesce(dispatch_deadline,deadline)>clock_now order by created_at for update skip locked limit 1;
$old_4$);
 current_definition:=replace(current_definition,$new_3$        update pc_connection.requests set result=jsonb_build_object('error',jsonb_build_object('code','DEVICE_RECONNECTED','outcome',case when state='dispatched' then 'unknown' else 'not_started' end)),state=case when state='dispatched' then 'unknown' else 'not_started' end,args='{}',admin_ticket=null,admin_args_canonical=null where device_id=did and state in ('queued','dispatched');
$new_3$,$old_3$        update pc_connection.requests set result=jsonb_build_object('error',jsonb_build_object('code','DEVICE_RECONNECTED','outcome',case when state='dispatched' then 'unknown' else 'not_started' end)),state=case when state='dispatched' then 'unknown' else 'not_started' end,args='{}' where device_id=did and state in ('queued','dispatched');
$old_3$);
 current_definition:=replace(current_definition,$new_2$    update pc_connection.requests set result=jsonb_build_object('error',jsonb_build_object('code','DEVICE_REVOKED','outcome',case when state='dispatched' then 'unknown' else 'not_started' end)),state=case when state='dispatched' then 'unknown' else 'not_started' end,args='{}',admin_ticket=null,admin_args_canonical=null where device_id=did and state in ('queued','dispatched');
$new_2$,$old_2$    update pc_connection.requests set result=jsonb_build_object('error',jsonb_build_object('code','DEVICE_REVOKED','outcome',case when state='dispatched' then 'unknown' else 'not_started' end)),state=case when state='dispatched' then 'unknown' else 'not_started' end,args='{}' where device_id=did and state in ('queued','dispatched');
$old_2$);
 current_definition:=replace(current_definition,$new_1$      state=case when state='queued' then 'not_started' else 'unknown' end,args='{}'::jsonb,admin_ticket=null,admin_args_canonical=null
$new_1$,$old_1$      state=case when state='queued' then 'not_started' else 'unknown' end,args='{}'::jsonb
$old_1$);
 current_definition:=replace(current_definition,$new_0$      state=case when r.state='queued' then 'not_started' else 'unknown' end,args='{}'::jsonb,admin_ticket=null,admin_args_canonical=null
$new_0$,$old_0$      state=case when r.state='queued' then 'not_started' else 'unknown' end,args='{}'::jsonb
$old_0$);
 execute current_definition;
 if (select md5(pg_get_functiondef(oid)) from pg_proc where oid='public.pc_connection_dispatch(text,text,jsonb)'::regprocedure)<>'c0e455db2799126836668ccebc62b8a5' then raise exception 'PC_ADMIN_ROLLBACK_MISMATCH'; end if;
end $pc_admin_rollback$;
commit;
