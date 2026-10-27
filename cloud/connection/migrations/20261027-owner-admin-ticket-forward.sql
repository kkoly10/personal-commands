begin;
set local lock_timeout='5s';
set local statement_timeout='20s';
do $pc_admin_migration$
declare current_definition text; current_body text; begin
 select pg_get_functiondef(oid),prosrc into current_definition,current_body from pg_proc where oid='public.pc_connection_dispatch(text,text,jsonb)'::regprocedure;
 if md5(current_body)='fc9c5d87569f3b60c5cc30d3cc74d18e' then return; end if;
 if md5(current_definition)<>'c0e455db2799126836668ccebc62b8a5' then raise exception 'PC_ADMIN_DISPATCH_DEFINITION_DRIFT'; end if;
 alter table pc_connection.requests add column if not exists admin_ticket text;
 alter table pc_connection.requests add column if not exists admin_ticket_sha256 text;
 alter table pc_connection.requests add column if not exists admin_args_canonical text;
 alter table pc_connection.requests add column if not exists admin_args_sha256 text;
 if (length(current_definition)-length(replace(current_definition,$old_0$      state=case when r.state='queued' then 'not_started' else 'unknown' end,args='{}'::jsonb
$old_0$,'')))/length($old_0$      state=case when r.state='queued' then 'not_started' else 'unknown' end,args='{}'::jsonb
$old_0$)<>1 then raise exception 'PC_ADMIN_PATCH_ANCHOR_0'; end if;
 current_definition:=replace(current_definition,$old_0$      state=case when r.state='queued' then 'not_started' else 'unknown' end,args='{}'::jsonb
$old_0$,$new_0$      state=case when r.state='queued' then 'not_started' else 'unknown' end,args='{}'::jsonb,admin_ticket=null,admin_args_canonical=null
$new_0$);
 if (length(current_definition)-length(replace(current_definition,$old_1$      state=case when state='queued' then 'not_started' else 'unknown' end,args='{}'::jsonb
$old_1$,'')))/length($old_1$      state=case when state='queued' then 'not_started' else 'unknown' end,args='{}'::jsonb
$old_1$)<>1 then raise exception 'PC_ADMIN_PATCH_ANCHOR_1'; end if;
 current_definition:=replace(current_definition,$old_1$      state=case when state='queued' then 'not_started' else 'unknown' end,args='{}'::jsonb
$old_1$,$new_1$      state=case when state='queued' then 'not_started' else 'unknown' end,args='{}'::jsonb,admin_ticket=null,admin_args_canonical=null
$new_1$);
 if (length(current_definition)-length(replace(current_definition,$old_2$    update pc_connection.requests set result=jsonb_build_object('error',jsonb_build_object('code','DEVICE_REVOKED','outcome',case when state='dispatched' then 'unknown' else 'not_started' end)),state=case when state='dispatched' then 'unknown' else 'not_started' end,args='{}' where device_id=did and state in ('queued','dispatched');
$old_2$,'')))/length($old_2$    update pc_connection.requests set result=jsonb_build_object('error',jsonb_build_object('code','DEVICE_REVOKED','outcome',case when state='dispatched' then 'unknown' else 'not_started' end)),state=case when state='dispatched' then 'unknown' else 'not_started' end,args='{}' where device_id=did and state in ('queued','dispatched');
$old_2$)<>1 then raise exception 'PC_ADMIN_PATCH_ANCHOR_2'; end if;
 current_definition:=replace(current_definition,$old_2$    update pc_connection.requests set result=jsonb_build_object('error',jsonb_build_object('code','DEVICE_REVOKED','outcome',case when state='dispatched' then 'unknown' else 'not_started' end)),state=case when state='dispatched' then 'unknown' else 'not_started' end,args='{}' where device_id=did and state in ('queued','dispatched');
$old_2$,$new_2$    update pc_connection.requests set result=jsonb_build_object('error',jsonb_build_object('code','DEVICE_REVOKED','outcome',case when state='dispatched' then 'unknown' else 'not_started' end)),state=case when state='dispatched' then 'unknown' else 'not_started' end,args='{}',admin_ticket=null,admin_args_canonical=null where device_id=did and state in ('queued','dispatched');
$new_2$);
 if (length(current_definition)-length(replace(current_definition,$old_3$        update pc_connection.requests set result=jsonb_build_object('error',jsonb_build_object('code','DEVICE_RECONNECTED','outcome',case when state='dispatched' then 'unknown' else 'not_started' end)),state=case when state='dispatched' then 'unknown' else 'not_started' end,args='{}' where device_id=did and state in ('queued','dispatched');
$old_3$,'')))/length($old_3$        update pc_connection.requests set result=jsonb_build_object('error',jsonb_build_object('code','DEVICE_RECONNECTED','outcome',case when state='dispatched' then 'unknown' else 'not_started' end)),state=case when state='dispatched' then 'unknown' else 'not_started' end,args='{}' where device_id=did and state in ('queued','dispatched');
$old_3$)<>1 then raise exception 'PC_ADMIN_PATCH_ANCHOR_3'; end if;
 current_definition:=replace(current_definition,$old_3$        update pc_connection.requests set result=jsonb_build_object('error',jsonb_build_object('code','DEVICE_RECONNECTED','outcome',case when state='dispatched' then 'unknown' else 'not_started' end)),state=case when state='dispatched' then 'unknown' else 'not_started' end,args='{}' where device_id=did and state in ('queued','dispatched');
$old_3$,$new_3$        update pc_connection.requests set result=jsonb_build_object('error',jsonb_build_object('code','DEVICE_RECONNECTED','outcome',case when state='dispatched' then 'unknown' else 'not_started' end)),state=case when state='dispatched' then 'unknown' else 'not_started' end,args='{}',admin_ticket=null,admin_args_canonical=null where device_id=did and state in ('queued','dispatched');
$new_3$);
 if (length(current_definition)-length(replace(current_definition,$old_4$    select * into j from pc_connection.requests where device_id=did and state='queued' and deadline>clock_now and coalesce(dispatch_deadline,deadline)>clock_now order by created_at for update skip locked limit 1;
$old_4$,'')))/length($old_4$    select * into j from pc_connection.requests where device_id=did and state='queued' and deadline>clock_now and coalesce(dispatch_deadline,deadline)>clock_now order by created_at for update skip locked limit 1;
$old_4$)<>1 then raise exception 'PC_ADMIN_PATCH_ANCHOR_4'; end if;
 current_definition:=replace(current_definition,$old_4$    select * into j from pc_connection.requests where device_id=did and state='queued' and deadline>clock_now and coalesce(dispatch_deadline,deadline)>clock_now order by created_at for update skip locked limit 1;
$old_4$,$new_4$    select * into j from pc_connection.requests where device_id=did and state='queued' and deadline>clock_now and coalesce(dispatch_deadline,deadline)>clock_now and (tool<>'system.admin.exec' or admin_ticket is not null) order by created_at for update skip locked limit 1;
$new_4$);
 if (length(current_definition)-length(replace(current_definition,$old_5$    return jsonb_build_object('id',j.id,'tool',j.tool,'args',j.args,'principal',j.principal,'deadline',extract(epoch from j.deadline)*1000);
  elsif p_action='submit' then
$old_5$,'')))/length($old_5$    return jsonb_build_object('id',j.id,'tool',j.tool,'args',j.args,'principal',j.principal,'deadline',extract(epoch from j.deadline)*1000);
  elsif p_action='submit' then
$old_5$)<>1 then raise exception 'PC_ADMIN_PATCH_ANCHOR_5'; end if;
 current_definition:=replace(current_definition,$old_5$    return jsonb_build_object('id',j.id,'tool',j.tool,'args',j.args,'principal',j.principal,'deadline',extract(epoch from j.deadline)*1000);
  elsif p_action='submit' then
$old_5$,$new_5$    return jsonb_build_object('id',j.id,'tool',j.tool,'args',j.args,'principal',j.principal,'deadline',extract(epoch from j.deadline)*1000)
      || case when j.tool='system.admin.exec' then jsonb_build_object('adminTicket',j.admin_ticket,'adminArgsCanonical',j.admin_args_canonical,'fingerprint',j.fingerprint,'dispatchDeadline',extract(epoch from j.dispatch_deadline)*1000) else '{}'::jsonb end;
  elsif p_action in ('submit','admin_submit') then
    if p_action='submit' and p_body->>'tool'='system.admin.exec' then raise exception 'ADMIN_TICKET_REQUIRED';end if;
    if p_action='admin_submit' and (p_body->>'tool'<>'system.admin.exec' or p_body->>'adminTicket' is null or length(p_body->>'adminTicket')>8192 or p_body->>'adminTicket' !~ '^[A-Za-z0-9_-]+[.][A-Za-z0-9_-]+$' or p_body->>'fingerprint' !~ '^[a-f0-9]{64}$' or p_body->>'adminArgsCanonical' is null or length(p_body->>'adminArgsCanonical')>65536) then raise exception 'ADMIN_TICKET_INVALID';end if;
    if p_action='admin_submit' and (p_body->>'adminArgsCanonical')::jsonb is distinct from p_body->'args' then raise exception 'ADMIN_TICKET_INVALID';end if;
$new_5$);
 if (length(current_definition)-length(replace(current_definition,$old_6$      if j.device_id<>did or j.principal<>p_body->>'principal' or j.fingerprint is distinct from p_body->>'fingerprint' then raise exception 'DEVICE_REQUEST_ID_CONFLICT';end if;
$old_6$,'')))/length($old_6$      if j.device_id<>did or j.principal<>p_body->>'principal' or j.fingerprint is distinct from p_body->>'fingerprint' then raise exception 'DEVICE_REQUEST_ID_CONFLICT';end if;
$old_6$)<>1 then raise exception 'PC_ADMIN_PATCH_ANCHOR_6'; end if;
 current_definition:=replace(current_definition,$old_6$      if j.device_id<>did or j.principal<>p_body->>'principal' or j.fingerprint is distinct from p_body->>'fingerprint' then raise exception 'DEVICE_REQUEST_ID_CONFLICT';end if;
$old_6$,$new_6$      if j.device_id<>did or j.principal<>p_body->>'principal' or j.fingerprint is distinct from p_body->>'fingerprint' or j.tool<>p_body->>'tool' then raise exception 'DEVICE_REQUEST_ID_CONFLICT';end if;
      if p_action='admin_submit' then
        if (j.state in ('queued','dispatched') and j.args<>p_body->'args') or j.admin_ticket_sha256 is null or j.admin_args_sha256 is distinct from encode(sha256(convert_to(p_body->>'adminArgsCanonical','UTF8')),'hex') then raise exception 'DEVICE_REQUEST_ID_CONFLICT';end if;
        return jsonb_build_object('accepted',true,'existing',true,'adminTicketStored',true,'requestId',j.id,'fingerprint',j.fingerprint,'storedTicketSha256',j.admin_ticket_sha256);
      end if;
$new_6$);
 if (length(current_definition)-length(replace(current_definition,$old_7$    insert into pc_connection.requests(id,device_id,principal,tool,args,state,deadline,fingerprint,dispatch_deadline)
      values((p_body->>'id')::uuid,did,p_body->>'principal',p_body->>'tool',p_body->'args','queued',to_timestamp((p_body->>'deadline')::double precision/1000),p_body->>'fingerprint',to_timestamp(coalesce((p_body->>'dispatchDeadline')::double precision,(p_body->>'deadline')::double precision)/1000));
$old_7$,'')))/length($old_7$    insert into pc_connection.requests(id,device_id,principal,tool,args,state,deadline,fingerprint,dispatch_deadline)
      values((p_body->>'id')::uuid,did,p_body->>'principal',p_body->>'tool',p_body->'args','queued',to_timestamp((p_body->>'deadline')::double precision/1000),p_body->>'fingerprint',to_timestamp(coalesce((p_body->>'dispatchDeadline')::double precision,(p_body->>'deadline')::double precision)/1000));
$old_7$)<>1 then raise exception 'PC_ADMIN_PATCH_ANCHOR_7'; end if;
 current_definition:=replace(current_definition,$old_7$    insert into pc_connection.requests(id,device_id,principal,tool,args,state,deadline,fingerprint,dispatch_deadline)
      values((p_body->>'id')::uuid,did,p_body->>'principal',p_body->>'tool',p_body->'args','queued',to_timestamp((p_body->>'deadline')::double precision/1000),p_body->>'fingerprint',to_timestamp(coalesce((p_body->>'dispatchDeadline')::double precision,(p_body->>'deadline')::double precision)/1000));
$old_7$,$new_7$    insert into pc_connection.requests(id,device_id,principal,tool,args,state,deadline,fingerprint,dispatch_deadline,admin_ticket,admin_ticket_sha256,admin_args_canonical,admin_args_sha256)
      values((p_body->>'id')::uuid,did,p_body->>'principal',p_body->>'tool',p_body->'args','queued',to_timestamp((p_body->>'deadline')::double precision/1000),p_body->>'fingerprint',to_timestamp(coalesce((p_body->>'dispatchDeadline')::double precision,(p_body->>'deadline')::double precision)/1000),case when p_action='admin_submit' then p_body->>'adminTicket' else null end,case when p_action='admin_submit' then encode(sha256(convert_to(p_body->>'adminTicket','UTF8')),'hex') else null end,case when p_action='admin_submit' then p_body->>'adminArgsCanonical' else null end,case when p_action='admin_submit' then encode(sha256(convert_to(p_body->>'adminArgsCanonical','UTF8')),'hex') else null end);
    if p_action='admin_submit' then return jsonb_build_object('accepted',true,'existing',false,'adminTicketStored',true,'requestId',p_body->>'id','fingerprint',p_body->>'fingerprint','storedTicketSha256',encode(sha256(convert_to(p_body->>'adminTicket','UTF8')),'hex'));end if;
$new_7$);
 if (length(current_definition)-length(replace(current_definition,$old_8$    update pc_connection.requests set state='completed',result=p_body->'result',args='{}'
$old_8$,'')))/length($old_8$    update pc_connection.requests set state='completed',result=p_body->'result',args='{}'
$old_8$)<>1 then raise exception 'PC_ADMIN_PATCH_ANCHOR_8'; end if;
 current_definition:=replace(current_definition,$old_8$    update pc_connection.requests set state='completed',result=p_body->'result',args='{}'
$old_8$,$new_8$    update pc_connection.requests set state='completed',result=p_body->'result',args='{}',admin_ticket=null,admin_args_canonical=null
$new_8$);
 if (length(current_definition)-length(replace(current_definition,$old_9$    update pc_connection.requests set result=null,args='{}' where id=(p_body->>'id')::uuid and device_id=did and state not in ('queued','dispatched');
$old_9$,'')))/length($old_9$    update pc_connection.requests set result=null,args='{}' where id=(p_body->>'id')::uuid and device_id=did and state not in ('queued','dispatched');
$old_9$)<>1 then raise exception 'PC_ADMIN_PATCH_ANCHOR_9'; end if;
 current_definition:=replace(current_definition,$old_9$    update pc_connection.requests set result=null,args='{}' where id=(p_body->>'id')::uuid and device_id=did and state not in ('queued','dispatched');
$old_9$,$new_9$    update pc_connection.requests set result=null,args='{}',admin_ticket=null,admin_args_canonical=null where id=(p_body->>'id')::uuid and device_id=did and state not in ('queued','dispatched');
$new_9$);
 execute current_definition;
 if (select md5(prosrc) from pg_proc where oid='public.pc_connection_dispatch(text,text,jsonb)'::regprocedure)<>'fc9c5d87569f3b60c5cc30d3cc74d18e' then raise exception 'PC_ADMIN_PATCH_MISMATCH'; end if;
end $pc_admin_migration$;
commit;
