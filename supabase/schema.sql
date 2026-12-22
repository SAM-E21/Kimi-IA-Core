-- ==============================================================================
-- KIMI IA CORE — SUPABASE POSTGRESQL SCHEMA (schema.sql)
-- Ejecutar primero en el Editor SQL de Supabase o mediante Supabase CLI.
-- ==============================================================================

create extension if not exists "pgcrypto";

-- ------------------------------------------------------------------------------
-- 1. Tipos enumerados
-- ------------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type where typname = 'app_role') then
    create type public.app_role as enum ('USER', 'ADMIN');
  end if;
  if not exists (select 1 from pg_type where typname = 'message_role') then
    create type public.message_role as enum ('user', 'assistant', 'system');
  end if;
  if not exists (select 1 from pg_type where typname = 'api_key_status') then
    create type public.api_key_status as enum ('active', 'revoked');
  end if;
end $$;

-- ------------------------------------------------------------------------------
-- 2. Función genérica para updated_at
-- ------------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- ------------------------------------------------------------------------------
-- 3. profiles (perfil público/privado vinculado a auth.users)
-- ------------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text not null default '',
  avatar_url text,
  preferred_model_id text,
  response_style text not null default 'equilibrado'
    check (response_style in ('equilibrado', 'tecnico', 'conciso')),
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ------------------------------------------------------------------------------
-- 4. user_roles (separada de profiles para impedir escalamiento de privilegios)
-- ------------------------------------------------------------------------------
create table if not exists public.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role public.app_role not null default 'USER',
  assigned_by uuid references auth.users(id) on delete set null,
  assigned_at timestamptz not null default timezone('utc', now())
);

-- ------------------------------------------------------------------------------
-- 5. providers (registro de adaptadores; jamás almacenar claves API aquí)
-- ------------------------------------------------------------------------------
create table if not exists public.providers (
  id text primary key,
  name text not null,
  adapter_type text not null check (adapter_type in ('gemini', 'openai', 'kimi')),
  description text not null default '',
  is_enabled boolean not null default true,
  is_active_default boolean not null default false,
  env_key_name text not null,
  last_error text,
  last_checked_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_providers_updated_at on public.providers;
create trigger trg_providers_updated_at
  before update on public.providers
  for each row execute function public.set_updated_at();

-- ------------------------------------------------------------------------------
-- 6. models (catálogo lógico desacoplado del proveedor real)
-- ------------------------------------------------------------------------------
create table if not exists public.models (
  id text primary key,
  api_id text not null unique,
  provider_id text not null references public.providers(id) on delete restrict,
  provider_model_name text not null,
  name text not null,
  origin text not null check (origin in ('kimitech', 'external')),
  category text not null default 'Conversación',
  task_type text not null default 'general'
    check (task_type in ('general', 'reasoning', 'code', 'fast', 'multimodal')),
  description text not null default '',
  capabilities text[] not null default '{}',
  context_window text not null default '128K',
  is_enabled boolean not null default true,
  is_public boolean not null default true,
  is_default boolean not null default false,
  status text not null default 'available'
    check (status in ('available', 'beta', 'roadmap', 'disabled')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_models_provider on public.models(provider_id);
create index if not exists idx_models_enabled_public on public.models(is_enabled, is_public);

drop trigger if exists trg_models_updated_at on public.models;
create trigger trg_models_updated_at
  before update on public.models
  for each row execute function public.set_updated_at();

-- ------------------------------------------------------------------------------
-- 7. agents (agentes personalizados por usuario)
-- ------------------------------------------------------------------------------
create table if not exists public.agents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text not null default '' check (char_length(description) <= 400),
  avatar text not null default 'K',
  personality text not null default '' check (char_length(personality) <= 500),
  custom_instructions text not null default '' check (char_length(custom_instructions) <= 4000),
  goal text not null default '' check (char_length(goal) <= 500),
  communication_style text not null default 'Equilibrado'
    check (communication_style in ('Equilibrado', 'Técnico', 'Conciso', 'Didáctico', 'Creativo')),
  default_model_id text references public.models(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_agents_user on public.agents(user_id, updated_at desc);

drop trigger if exists trg_agents_updated_at on public.agents;
create trigger trg_agents_updated_at
  before update on public.agents
  for each row execute function public.set_updated_at();

-- ------------------------------------------------------------------------------
-- 8. conversations & messages (aisladas por usuario y opcionalmente por agente)
-- ------------------------------------------------------------------------------
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  agent_id uuid references public.agents(id) on delete set null,
  model_id text references public.models(id) on delete set null,
  title text not null default 'Nueva conversación' check (char_length(title) <= 160),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_conversations_user on public.conversations(user_id, updated_at desc);
create index if not exists idx_conversations_agent on public.conversations(user_id, agent_id);

drop trigger if exists trg_conversations_updated_at on public.conversations;
create trigger trg_conversations_updated_at
  before update on public.conversations
  for each row execute function public.set_updated_at();

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.message_role not null,
  content text not null,
  model_id text,
  provider_id text,
  tokens_estimate integer not null default 0 check (tokens_estimate >= 0),
  latency_ms integer check (latency_ms is null or latency_ms >= 0),
  is_error boolean not null default false,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_messages_conversation on public.messages(conversation_id, created_at asc);
create index if not exists idx_messages_user on public.messages(user_id);

-- ------------------------------------------------------------------------------
-- 9. projects (proyectos internos de KimiTech y externos)
-- ------------------------------------------------------------------------------
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  description text not null default '',
  environment text not null default 'Desarrollo'
    check (environment in ('Producción', 'Desarrollo', 'Pruebas')),
  default_model_id text references public.models(id) on delete set null,
  status text not null default 'active' check (status in ('active', 'paused')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_projects_updated_at on public.projects;
create trigger trg_projects_updated_at
  before update on public.projects
  for each row execute function public.set_updated_at();

-- ------------------------------------------------------------------------------
-- 10. api_keys (JAMÁS almacena la clave secreta en texto plano; solo hash)
-- ------------------------------------------------------------------------------
create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 100),
  key_prefix text not null,
  key_hash text not null unique,
  project_id uuid not null references public.projects(id) on delete cascade,
  permissions text[] not null default array['chat:write', 'models:read'],
  rate_limit_per_min integer not null default 60 check (rate_limit_per_min between 1 and 10000),
  status public.api_key_status not null default 'active',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  last_used_at timestamptz,
  revoked_at timestamptz
);

create index if not exists idx_api_keys_project on public.api_keys(project_id);
create index if not exists idx_api_keys_status on public.api_keys(status);

-- ------------------------------------------------------------------------------
-- 11. usage_logs (métricas reales de consumo de chat y API)
-- ------------------------------------------------------------------------------
create table if not exists public.usage_logs (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('web_chat', 'api_v1', 'agent_chat')),
  user_id uuid references auth.users(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  api_key_id uuid references public.api_keys(id) on delete set null,
  agent_id uuid references public.agents(id) on delete set null,
  provider_id text not null,
  model_id text not null,
  endpoint text not null,
  status_code integer not null,
  latency_ms integer not null default 0 check (latency_ms >= 0),
  prompt_tokens integer not null default 0 check (prompt_tokens >= 0),
  completion_tokens integer not null default 0 check (completion_tokens >= 0),
  total_tokens integer not null default 0 check (total_tokens >= 0),
  error_message text,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_usage_logs_created_at on public.usage_logs(created_at desc);
create index if not exists idx_usage_logs_project on public.usage_logs(project_id, created_at desc);
create index if not exists idx_usage_logs_provider on public.usage_logs(provider_id, created_at desc);

-- ------------------------------------------------------------------------------
-- 12. system_settings (configuración global sensible — solo admin/service role)
-- ------------------------------------------------------------------------------
create table if not exists public.system_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  description text not null default '',
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_system_settings_updated_at on public.system_settings;
create trigger trg_system_settings_updated_at
  before update on public.system_settings
  for each row execute function public.set_updated_at();

-- ------------------------------------------------------------------------------
-- 13. admin_audit_logs (trazabilidad de acciones privilegiadas)
-- ------------------------------------------------------------------------------
create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_email text,
  action text not null,
  target_type text not null,
  target_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_admin_audit_logs_created_at on public.admin_audit_logs(created_at desc);

-- ------------------------------------------------------------------------------
-- 14. Trigger de registro: crea profile y asigna SIEMPRE rol USER
--     (Ningún cliente puede registrarse como ADMIN.)
-- ------------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), split_part(coalesce(new.email, 'usuario'), '@', 1))
  )
  on conflict (id) do nothing;

  insert into public.user_roles (user_id, role)
  values (new.id, 'USER')
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
