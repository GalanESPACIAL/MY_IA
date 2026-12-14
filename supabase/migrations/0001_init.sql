-- MY_IA · Proyecto Supabase MY-IA · Migración 0001: esquema inicial + RLS
-- Aplicar con Supabase CLI (supabase db push) o pegar en el SQL Editor.
-- Sin secretos en este archivo.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ws_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('build','media','electrical','inject')),
  title text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid references public.ws_sessions(id) on delete set null,
  session_kind text not null default 'build',
  title text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user','airi','agent','system')),
  content text not null,
  attachments jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  kind text not null default 'game',
  session_kind text not null default 'build',
  engine text,
  genre text,
  controls jsonb not null default '[]'::jsonb,
  players int not null default 1,
  status text not null default 'draft',
  requirements jsonb not null default '{}'::jsonb,
  local_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  bucket text not null default 'myia-files',
  storage_path text not null,
  file_name text not null,
  mime text,
  size_bytes bigint,
  created_at timestamptz not null default now()
);

create table if not exists public.models (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  kind text not null,
  license text,
  size_bytes bigint,
  endpoint text,
  enabled boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.agents (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  role text not null,
  model_name text,
  capabilities jsonb not null default '[]'::jsonb,
  enabled boolean not null default true
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  session_kind text not null default 'build',
  agent text,
  type text not null,
  status text not null default 'queued' check (status in ('queued','running','needs-provider','completed','failed')),
  prompt text,
  params jsonb not null default '{}'::jsonb,
  result jsonb,
  error text,
  attempts int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.generations (
  id uuid primary key default gen_random_uuid(),
  task_id uuid references public.tasks(id) on delete set null,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  model_name text,
  file_id uuid references public.files(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.downloads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  file_id uuid references public.files(id) on delete cascade,
  downloaded_at timestamptz not null default now()
);

create table if not exists public.app_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  airi_welcome text not null default '¡Oh, mi gran señor todopoderoso, creador de toda la programación de la Dark Web! Espero su mensaje, mi sabio señor',
  airi_voice text not null default 'ef_dora',
  config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.activity_log (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete set null,
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_conv on public.messages(conversation_id, created_at);
create index if not exists idx_projects_user on public.projects(user_id, created_at desc);
create index if not exists idx_tasks_user_status on public.tasks(user_id, status, created_at desc);
create index if not exists idx_files_project on public.files(project_id);
create index if not exists idx_activity_user on public.activity_log(user_id, created_at desc);

-- updated_at automático
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
do $$ declare t text; begin
  foreach t in array array['profiles','conversations','projects','tasks','app_settings'] loop
    execute format('drop trigger if exists trg_touch_%s on public.%s;', t, t);
    execute format('create trigger trg_touch_%s before update on public.%s for each row execute function public.touch_updated_at();', t, t);
  end loop; end $$;

-- RLS: cada usuario solo ve lo suyo
do $$ declare t text; begin
  foreach t in array array['profiles','ws_sessions','conversations','messages','projects','files','tasks','generations','downloads','app_settings','activity_log'] loop
    execute format('alter table public.%s enable row level security;', t);
    execute format('drop policy if exists "own rows" on public.%s;', t);
    execute format('create policy "own rows" on public.%s for all using (user_id = auth.uid()) with check (user_id = auth.uid());', t);
  end loop; end $$;
-- profiles usa su propio id
drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for all using (id = auth.uid()) with check (id = auth.uid());
-- models/agents: lectura para usuarios autenticados, escritura solo service_role
alter table public.models enable row level security;
alter table public.agents enable row level security;
drop policy if exists "catalog read" on public.models;
create policy "catalog read" on public.models for select using (auth.role() = 'authenticated');
drop policy if exists "catalog read" on public.agents;
create policy "catalog read" on public.agents for select using (auth.role() = 'authenticated');

-- Storage: buckets privados del proyecto
insert into storage.buckets (id, name, public) values ('myia-files','myia-files',false),('myia-media','myia-media',false)
  on conflict (id) do nothing;
drop policy if exists "own storage objects" on storage.objects;
create policy "own storage objects" on storage.objects for all
  using (bucket_id in ('myia-files','myia-media') and owner = auth.uid())
  with check (bucket_id in ('myia-files','myia-media') and owner = auth.uid());

-- Agentes y catálogo de modelos (los modelos NO viajan en el instalador)
insert into public.agents (name, role, model_name, capabilities) values
  ('airi-coordinadora','Coordinación y chat','Qwen3-Coder-Next (LLM)','["chat","routing","tasks"]'),
  ('agente-programacion','Programación y desarrollo','Qwen3-Coder-Next-GGUF','["code","unity","minecraft","apps"]'),
  ('agente-3d','Construcción y recursos 3D','microsoftTRELLIS.2-4B','["image-to-3d","characters","props"]'),
  ('agente-visual','Imagen y vídeo','FLUX.1-schnell / LTX-2.3','["text-to-image","text-to-video","edit"]'),
  ('voz-airi','Voz femenina','Kokoro-82M','["tts"]')
on conflict (name) do nothing;

insert into public.models (name, kind, license) values
  ('Qwen3-Coder-Next-GGUF','llm','apache-2.0'),
  ('FLUX.1-schnell','image','apache-2.0'),
  ('LTX-2.3','video','ltx-2-community'),
  ('TRELLIS.2-4B','3d','mit'),
  ('Kokoro-82M','tts','apache-2.0')
on conflict (name) do nothing;
