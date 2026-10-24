-- Apply to the dedicated Personal Commands Auth project, NOT the existing
-- device transport or Crecy Cleaning project. Provision the hub/transport hash
-- separately; no other application's data or Auth settings belong here.
create schema if not exists pc_web;
create table pc_web.hubs (
  hub_ref text primary key check (hub_ref ~ '^[a-f0-9]{64}$'),
  transport_hash text not null check (transport_hash ~ '^[a-f0-9]{64}$')
);
create table pc_web.workspaces (
  id uuid primary key default gen_random_uuid(),
  hub_ref text not null unique references pc_web.hubs(hub_ref),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default 'Personal workspace',
  created_at timestamptz not null default now()
);
create index pc_web_workspace_owner on pc_web.workspaces(owner_user_id);
create table pc_web.sessions (
  id_hash text primary key check (id_hash ~ '^[a-f0-9]{64}$'),
  hub_ref text not null references pc_web.hubs(hub_ref),
  user_id uuid not null references auth.users(id) on delete cascade,
  auth_session_id uuid not null,
  sealed text not null check (length(sealed) between 32 and 20000),
  expires_at timestamptz not null,
  generation integer not null default 0,
  refresh_nonce uuid, refresh_until timestamptz
);
create index pc_web_session_user on pc_web.sessions(user_id);
create index pc_web_session_expiry on pc_web.sessions(expires_at);
alter table pc_web.hubs enable row level security;
alter table pc_web.workspaces enable row level security;
alter table pc_web.sessions enable row level security;
revoke all on schema pc_web from public,anon,authenticated;
revoke all on all tables in schema pc_web from public,anon,authenticated;

-- Narrow server RPC: the existing hub owner secret is required on every call.
-- The server validates the provider token with getUser before session_create
-- and before each workspace operation. A live auth.sessions row is also
-- required, so provider revocation/deletion is effective before JWT expiry.
create or replace function public.pc_web_dispatch(p_transport text,p_hub text,p_action text,p_body jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=pg_catalog,pc_web as $$
declare s pc_web.sessions; w pc_web.workspaces; clock_now timestamptz:=clock_timestamp();
begin
  if not exists(select 1 from pc_web.hubs where hub_ref=p_hub and transport_hash=encode(sha256(convert_to(p_transport,'UTF8')),'hex')) then
    raise exception 'WEB_AUTH_TRANSPORT_REQUIRED';
  end if;
  delete from pc_web.sessions where hub_ref=p_hub and expires_at<=clock_now;
  if p_action='session_create' then
    if not exists(select 1 from auth.users u join auth.sessions a on a.user_id=u.id where u.id=(p_body->>'userId')::uuid and a.id=(p_body->>'authSessionId')::uuid and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false) and (a.not_after is null or a.not_after>clock_now)) then raise exception 'WEB_SESSION_REQUIRED'; end if;
    if to_timestamp((p_body->>'expiresAt')::double precision/1000)>clock_now+interval '30 days 1 minute' or to_timestamp((p_body->>'expiresAt')::double precision/1000)<=clock_now then raise exception 'WEB_SESSION_REQUIRED'; end if;
    insert into pc_web.sessions(id_hash,hub_ref,user_id,auth_session_id,sealed,expires_at) values(p_body->>'idHash',p_hub,(p_body->>'userId')::uuid,(p_body->>'authSessionId')::uuid,p_body->>'sealed',to_timestamp((p_body->>'expiresAt')::double precision/1000));
    return jsonb_build_object('created',true);
  elsif p_action='session_delete' then
    delete from pc_web.sessions where hub_ref=p_hub and id_hash=p_body->>'idHash';
    return jsonb_build_object('deleted',true);
  end if;
  select * into s from pc_web.sessions where hub_ref=p_hub and id_hash=p_body->>'idHash' for update;
  if not found then
    if p_action='session_get' then return null; end if;
    raise exception 'WEB_SESSION_REQUIRED';
  end if;
  if not exists(select 1 from auth.users u join auth.sessions a on a.user_id=u.id where u.id=s.user_id and a.id=s.auth_session_id and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false) and (a.not_after is null or a.not_after>clock_now)) then
    delete from pc_web.sessions where id_hash=s.id_hash;
    if p_action='session_get' then return null; end if;
    raise exception 'WEB_SESSION_REQUIRED';
  end if;
  if p_action='session_get' then
    return jsonb_build_object('userId',s.user_id,'authSessionId',s.auth_session_id,'sealed',s.sealed,'expiresAt',extract(epoch from s.expires_at)*1000,'generation',s.generation);
  elsif p_action='session_lock' then
    if s.generation<>(p_body->>'generation')::integer or s.refresh_until>clock_now then return 'false'::jsonb; end if;
    -- Cover the full bounded lock response, refresh, getUser and persistence
    -- roundtrip (10+12+12+10 seconds), including scheduling margin.
    update pc_web.sessions set refresh_nonce=(p_body->>'nonce')::uuid,refresh_until=clock_now+interval '60 seconds' where id_hash=s.id_hash;
    return 'true'::jsonb;
  elsif p_action='session_update' then
    if s.generation<>(p_body->>'generation')::integer or s.refresh_nonce is distinct from (p_body->>'nonce')::uuid then raise exception 'WEB_SESSION_REQUIRED'; end if;
    update pc_web.sessions set sealed=p_body->>'sealed',generation=generation+1,refresh_nonce=null,refresh_until=null where id_hash=s.id_hash;
    return jsonb_build_object('updated',true);
  elsif p_action='workspace_claim' then
    -- Exactly one existing-owner claim wins. A retry by that same user is
    -- idempotent; another verified account cannot replace the owner.
    insert into pc_web.workspaces(hub_ref,owner_user_id) values(p_hub,s.user_id) on conflict(hub_ref) do nothing;
    select * into w from pc_web.workspaces where hub_ref=p_hub;
    if w.owner_user_id<>s.user_id then raise exception 'WEB_WORKSPACE_ALREADY_LINKED'; end if;
  elsif p_action='workspace_get' then
    select * into w from pc_web.workspaces where hub_ref=p_hub and owner_user_id=s.user_id;
    if not found then return null; end if;
  else raise exception 'WEB_AUTH_ACTION_UNKNOWN';
  end if;
  return jsonb_build_object('id',w.id,'name',w.name,'ownerUserId',w.owner_user_id,'hubRef',w.hub_ref);
end $$;
revoke all on function public.pc_web_dispatch(text,text,text,jsonb) from public;
grant execute on function public.pc_web_dispatch(text,text,text,jsonb) to anon,authenticated,service_role;
