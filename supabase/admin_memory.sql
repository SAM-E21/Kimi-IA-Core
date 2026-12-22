-- ==============================================================================
-- KIMI IA CORE — ADMIN PRIVATE CHAT & LONG-TERM MEMORY (admin_memory.sql)
-- Opcional: mejora el almacenamiento dedicado de memorias del panel Admin.
-- (El servidor también funciona usando system_settings si aún no ejecutas esto.)
-- ==============================================================================

alter table public.conversations
  add column if not exists is_admin_private boolean not null default false,
  add column if not exists is_pinned boolean not null default false,
  add column if not exists memory_summary text not null default '';

create index if not exists idx_conversations_admin_private
  on public.conversations(user_id, is_admin_private, is_pinned desc, updated_at desc);

create table if not exists public.admin_memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scope text not null default 'global' check (scope in ('global', 'conversation')),
  conversation_id uuid references public.conversations(id) on delete cascade,
  category text not null default 'general'
    check (category in ('general', 'preferencias', 'proyectos', 'decisiones', 'contexto')),
  content text not null check (char_length(content) between 1 and 2000),
  is_pinned boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_admin_memories_user_scope
  on public.admin_memories(user_id, scope, is_pinned desc, updated_at desc);

drop trigger if exists trg_admin_memories_updated_at on public.admin_memories;
create trigger trg_admin_memories_updated_at
  before update on public.admin_memories
  for each row execute function public.set_updated_at();

alter table public.admin_memories enable row level security;

drop policy if exists "admin_memories_admin_all" on public.admin_memories;
create policy "admin_memories_admin_all"
  on public.admin_memories
  for all
  using (public.is_admin(auth.uid()) and user_id = auth.uid())
  with check (public.is_admin(auth.uid()) and user_id = auth.uid());

grant all privileges on public.admin_memories to service_role;
grant select, insert, update, delete on public.admin_memories to authenticated;
