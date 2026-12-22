-- ==============================================================================
-- KIMI IA CORE — ROW LEVEL SECURITY POLICIES (policies.sql)
-- Ejecutar después de schema.sql.
-- Principio: denegación por defecto, mínimo privilegio y cero escalamiento.
-- ==============================================================================

-- Permisos base de esquema y tablas (necesario en proyectos Supabase sin grants por defecto)
grant usage on schema public to anon, authenticated, service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant select on public.models to anon, authenticated;
grant select, update on public.profiles to authenticated;
grant select on public.user_roles to authenticated;
grant select, insert, update, delete on public.agents to authenticated;
grant select, insert, update, delete on public.conversations to authenticated;
grant select, insert, delete on public.messages to authenticated;
grant select on public.providers, public.projects, public.api_keys, public.usage_logs, public.system_settings, public.admin_audit_logs to authenticated;

-- Función SECURITY DEFINER para verificar si un usuario es ADMIN sin recursión RLS.
create or replace function public.is_admin(check_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles
    where user_id = check_user_id
      and role = 'ADMIN'
  );
$$;

revoke all on function public.is_admin(uuid) from public;
grant execute on function public.is_admin(uuid) to authenticated, service_role;

-- Activar RLS en TODAS las tablas
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.providers enable row level security;
alter table public.models enable row level security;
alter table public.agents enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.projects enable row level security;
alter table public.api_keys enable row level security;
alter table public.usage_logs enable row level security;
alter table public.system_settings enable row level security;
alter table public.admin_audit_logs enable row level security;

-- ------------------------------------------------------------------------------
-- profiles: cada usuario lee y actualiza SOLO su perfil (sin tocar is_active)
-- ------------------------------------------------------------------------------
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id or public.is_admin(auth.uid()));

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id)
  with check (auth.uid() = id);

-- ------------------------------------------------------------------------------
-- user_roles: solo lectura propia; NINGÚN usuario puede insertarse ni actualizar rol
--             (las asignaciones de rol se ejecutan únicamente con service_role)
-- ------------------------------------------------------------------------------
drop policy if exists "user_roles_select_own" on public.user_roles;
create policy "user_roles_select_own" on public.user_roles
  for select using (auth.uid() = user_id or public.is_admin(auth.uid()));

-- ------------------------------------------------------------------------------
-- models: usuarios autenticados solo ven modelos habilitados y públicos
-- ------------------------------------------------------------------------------
drop policy if exists "models_select_public_enabled" on public.models;
create policy "models_select_public_enabled" on public.models
  for select using (
    (is_enabled = true and is_public = true)
    or public.is_admin(auth.uid())
  );

-- ------------------------------------------------------------------------------
-- providers: exclusivamente administradores (sin claves almacenadas en tabla)
-- ------------------------------------------------------------------------------
drop policy if exists "providers_admin_select" on public.providers;
create policy "providers_admin_select" on public.providers
  for select using (public.is_admin(auth.uid()));

-- ------------------------------------------------------------------------------
-- agents: aislamiento estricto por user_id
-- ------------------------------------------------------------------------------
drop policy if exists "agents_select_own" on public.agents;
create policy "agents_select_own" on public.agents
  for select using (auth.uid() = user_id);

drop policy if exists "agents_insert_own" on public.agents;
create policy "agents_insert_own" on public.agents
  for insert with check (auth.uid() = user_id);

drop policy if exists "agents_update_own" on public.agents;
create policy "agents_update_own" on public.agents
  for update using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "agents_delete_own" on public.agents;
create policy "agents_delete_own" on public.agents
  for delete using (auth.uid() = user_id);

-- ------------------------------------------------------------------------------
-- conversations: aislamiento estricto por user_id
-- ------------------------------------------------------------------------------
drop policy if exists "conversations_select_own" on public.conversations;
create policy "conversations_select_own" on public.conversations
  for select using (auth.uid() = user_id);

drop policy if exists "conversations_insert_own" on public.conversations;
create policy "conversations_insert_own" on public.conversations
  for insert with check (auth.uid() = user_id);

drop policy if exists "conversations_update_own" on public.conversations;
create policy "conversations_update_own" on public.conversations
  for update using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "conversations_delete_own" on public.conversations;
create policy "conversations_delete_own" on public.conversations
  for delete using (auth.uid() = user_id);

-- ------------------------------------------------------------------------------
-- messages: aislamiento estricto por user_id y pertenencia a la conversación
-- ------------------------------------------------------------------------------
drop policy if exists "messages_select_own" on public.messages;
create policy "messages_select_own" on public.messages
  for select using (
    auth.uid() = user_id
    and exists (
      select 1 from public.conversations c
      where c.id = messages.conversation_id and c.user_id = auth.uid()
    )
  );

drop policy if exists "messages_insert_own" on public.messages;
create policy "messages_insert_own" on public.messages
  for insert with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.conversations c
      where c.id = messages.conversation_id and c.user_id = auth.uid()
    )
  );

drop policy if exists "messages_delete_own" on public.messages;
create policy "messages_delete_own" on public.messages
  for delete using (auth.uid() = user_id);

-- ------------------------------------------------------------------------------
-- Tablas administrativas: acceso exclusivo para ADMIN (lectura) y service_role (escritura)
-- ------------------------------------------------------------------------------
drop policy if exists "projects_admin_select" on public.projects;
create policy "projects_admin_select" on public.projects
  for select using (public.is_admin(auth.uid()));

drop policy if exists "api_keys_admin_select" on public.api_keys;
create policy "api_keys_admin_select" on public.api_keys
  for select using (public.is_admin(auth.uid()));

drop policy if exists "usage_logs_admin_select" on public.usage_logs;
create policy "usage_logs_admin_select" on public.usage_logs
  for select using (public.is_admin(auth.uid()));

drop policy if exists "system_settings_admin_select" on public.system_settings;
create policy "system_settings_admin_select" on public.system_settings
  for select using (public.is_admin(auth.uid()));

drop policy if exists "admin_audit_logs_admin_select" on public.admin_audit_logs;
create policy "admin_audit_logs_admin_select" on public.admin_audit_logs
  for select using (public.is_admin(auth.uid()));
