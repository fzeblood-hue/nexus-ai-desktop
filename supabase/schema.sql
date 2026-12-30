-- =====================================================================
-- Nexus AI — Supabase schema
-- Run in Supabase SQL editor (or `supabase db push`).
-- =====================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Auto-create a profile row whenever a new auth user is created.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- user_preferences (one row per user)
-- ---------------------------------------------------------------------
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  default_model_id text,
  default_provider text,
  theme text not null default 'dark' check (theme in ('dark', 'light', 'system')),
  email_notifications boolean not null default false,
  -- Marketing opt-in is off by default (CAN-SPAM / GDPR-friendly).
  product_updates boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- custom_instructions (one row per user)
-- ---------------------------------------------------------------------
create table if not exists public.custom_instructions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  about_you text not null default '',
  response_style text not null default '',
  response_length text not null default 'medium' check (response_length in ('concise', 'medium', 'detailed')),
  tone text not null default 'balanced' check (tone in ('professional', 'friendly', 'casual', 'balanced', 'direct')),
  language text not null default 'auto',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- conversations
-- ---------------------------------------------------------------------
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New chat',
  model_id text not null,
  provider text not null,
  system_prompt text,
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists conversations_user_idx on public.conversations (user_id, updated_at desc);

-- ---------------------------------------------------------------------
-- messages
-- ---------------------------------------------------------------------
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null default '',
  model_id text,
  provider text,
  tokens_used integer,
  attachments jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists messages_conversation_idx on public.messages (conversation_id, created_at asc);
create index if not exists messages_user_idx on public.messages (user_id);

-- ---------------------------------------------------------------------
-- favorite_models
-- ---------------------------------------------------------------------
create table if not exists public.favorite_models (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  model_id text not null,
  provider text not null,
  created_at timestamptz not null default now(),
  unique (user_id, model_id)
);
create index if not exists favorite_models_user_idx on public.favorite_models (user_id);

-- ---------------------------------------------------------------------
-- uploaded_files
-- ---------------------------------------------------------------------
create table if not exists public.uploaded_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  filename text not null,
  mime_type text not null,
  size_bytes integer not null,
  storage_path text not null,
  created_at timestamptz not null default now()
);
create index if not exists uploaded_files_user_idx on public.uploaded_files (user_id);

-- ---------------------------------------------------------------------
-- updated_at trigger helper
-- ---------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['profiles','user_preferences','custom_instructions','conversations','projects','project_files']
  loop
    execute format('drop trigger if exists touch_%s on public.%I', t, t);
    execute format('create trigger touch_%s before update on public.%I for each row execute function public.touch_updated_at()', t, t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.user_preferences enable row level security;
alter table public.custom_instructions enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.favorite_models enable row level security;
alter table public.uploaded_files enable row level security;

-- profiles: user reads/updates only their own row
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- user_preferences
drop policy if exists "prefs_all_own" on public.user_preferences;
create policy "prefs_all_own" on public.user_preferences
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- custom_instructions
drop policy if exists "instructions_all_own" on public.custom_instructions;
create policy "instructions_all_own" on public.custom_instructions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- conversations
drop policy if exists "conversations_all_own" on public.conversations;
create policy "conversations_all_own" on public.conversations
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- messages: access only if the parent conversation belongs to the same user
drop policy if exists "messages_all_own" on public.messages;
create policy "messages_all_own" on public.messages
  for all using (
    auth.uid() = user_id
    and exists (
      select 1 from public.conversations c
      where c.id = messages.conversation_id and c.user_id = auth.uid()
    )
  ) with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.conversations c
      where c.id = messages.conversation_id and c.user_id = auth.uid()
    )
  );

-- favorite_models
drop policy if exists "favorites_all_own" on public.favorite_models;
create policy "favorites_all_own" on public.favorite_models
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- uploaded_files
drop policy if exists "files_all_own" on public.uploaded_files;
create policy "files_all_own" on public.uploaded_files
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------------------------------------------------------------------
-- Storage bucket for uploaded files (private)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('uploads', 'uploads', false)
on conflict (id) do nothing;

drop policy if exists "uploads_own" on storage.objects;
create policy "uploads_own" on storage.objects
  for all to authenticated
  using (bucket_id = 'uploads' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'uploads' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------------------------------------------------------------------
-- projects + project_files (AI-built files per project)
-- ---------------------------------------------------------------------
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default 'Untitled project',
  description text not null default '',
  conversation_id uuid references public.conversations(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists projects_user_idx on public.projects (user_id, updated_at desc);

create table if not exists public.project_files (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  path text not null,
  content text not null default '',
  size integer not null default 0,
  language text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, path)
);
create index if not exists project_files_project_idx on public.project_files (project_id);
create index if not exists project_files_user_idx on public.project_files (user_id);

alter table public.projects enable row level security;
alter table public.project_files enable row level security;

drop policy if exists "projects_all_own" on public.projects;
create policy "projects_all_own" on public.projects
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "project_files_all_own" on public.project_files;
create policy "project_files_all_own" on public.project_files
  for all using (
    auth.uid() = user_id
    and exists (select 1 from public.projects p where p.id = project_files.project_id and p.user_id = auth.uid())
  ) with check (
    auth.uid() = user_id
    and exists (select 1 from public.projects p where p.id = project_files.project_id and p.user_id = auth.uid())
  );

-- ---------------------------------------------------------------------
-- obliterated_settings (interface style, browser behaviour, network shield)
-- ---------------------------------------------------------------------
create table if not exists public.obliterated_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  button_finish text not null default 'flat',
  dock_placement text not null default 'split',
  accent text not null default 'violet',
  font text not null default 'inter',
  sounds_enabled boolean not null default true,
  sound_volume real not null default 0.5,
  tab_mode text not null default 'auth_incognito',
  preferred_browser text not null default 'system',
  network_shield boolean not null default true,
  custom_theme boolean not null default false,
  custom_accent text not null default '#8b5cf6',
  custom_bg text not null default '#07060b',
  custom_surface text not null default '#0f0e17',
  custom_text text not null default '#eceae5',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Full custom theme columns for existing databases
alter table public.obliterated_settings add column if not exists custom_theme boolean not null default false;
alter table public.obliterated_settings add column if not exists custom_accent text not null default '#8b5cf6';
alter table public.obliterated_settings add column if not exists custom_bg text not null default '#07060b';
alter table public.obliterated_settings add column if not exists custom_surface text not null default '#0f0e17';
alter table public.obliterated_settings add column if not exists custom_text text not null default '#eceae5';
alter table public.obliterated_settings add column if not exists theme_tokens jsonb;
alter table public.obliterated_settings add column if not exists saved_themes jsonb not null default '[]'::jsonb;

-- ---------------------------------------------------------------------
-- Project revisions, build history and workspace settings
-- ---------------------------------------------------------------------
alter table public.projects add column if not exists settings jsonb not null default '{}'::jsonb;

create table if not exists public.project_revisions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  revision integer not null default 1,
  label text not null default '',
  kind text not null default 'save',
  snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists project_revisions_project_idx on public.project_revisions (project_id, revision desc);
create index if not exists project_revisions_user_idx on public.project_revisions (user_id);

create table if not exists public.project_builds (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  command text not null default '',
  exit_code integer,
  ok boolean not null default false,
  stdout text not null default '',
  stderr text not null default '',
  duration_ms integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists project_builds_project_idx on public.project_builds (project_id, created_at desc);
create index if not exists project_builds_user_idx on public.project_builds (user_id);

alter table public.project_revisions enable row level security;
alter table public.project_builds enable row level security;

drop policy if exists "project_revisions_all_own" on public.project_revisions;
create policy "project_revisions_all_own" on public.project_revisions
  for all using (
    auth.uid() = user_id
    and exists (select 1 from public.projects p where p.id = project_revisions.project_id and p.user_id = auth.uid())
  ) with check (
    auth.uid() = user_id
    and exists (select 1 from public.projects p where p.id = project_revisions.project_id and p.user_id = auth.uid())
  );

drop policy if exists "project_builds_all_own" on public.project_builds;
create policy "project_builds_all_own" on public.project_builds
  for all using (
    auth.uid() = user_id
    and exists (select 1 from public.projects p where p.id = project_builds.project_id and p.user_id = auth.uid())
  ) with check (
    auth.uid() = user_id
    and exists (select 1 from public.projects p where p.id = project_builds.project_id and p.user_id = auth.uid())
  );

alter table public.obliterated_settings enable row level security;

drop policy if exists "obliterated_all_own" on public.obliterated_settings;
create policy "obliterated_all_own" on public.obliterated_settings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---- Upgrade: FREE MODE preferences + verified model capabilities ----
alter table public.user_preferences add column if not exists free_mode boolean not null default false;
alter table public.user_preferences add column if not exists free_model_preference text;
alter table public.user_preferences add column if not exists local_model_preference text;
alter table public.user_preferences add column if not exists auto_free_select boolean not null default false;

create table if not exists public.model_capability_checks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  model_id text not null,
  status text not null default 'untested',
  report jsonb not null default '{}'::jsonb,
  config_hash text not null default '',
  tested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, model_id)
);

alter table public.model_capability_checks enable row level security;

drop policy if exists "model_capability_checks_all_own" on public.model_capability_checks;
create policy "model_capability_checks_all_own" on public.model_capability_checks
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
