-- MY_IA · SQL de las migraciones 0003 + 0004.
-- Ejecutar solo después de 0001 y 0002. Este archivo contiene el cierre privado 0004;
-- no detenerse en el bloque 0003, que conserva permisos iniciales históricos.
-- Sin secretos en este archivo. Las claves reales solo viven en tu .env local / panel de Supabase.

create extension if not exists pgcrypto;

-- ---------- Tablas ----------
create table if not exists public.my_ia_models (
  model_id text primary key,
  display_name text not null,
  category text not null default '',
  is_active boolean not null default false,
  execution_mode text not null default 'external_engine' check (execution_mode in ('local_cpu', 'external_engine')),
  api_key_sha256 text,
  has_api_key boolean not null default false,
  status_text text not null default 'Configuración pendiente',
  updated_at timestamptz not null default now()
);

create table if not exists public.my_ia_setup_heartbeat (
  setup_id text primary key,
  is_online boolean not null default false,
  gpu_name text,
  cpu_load double precision,
  ram_usage double precision,
  last_seen_at timestamptz not null default now()
);

create table if not exists public.my_ia_inference_jobs (
  job_id uuid primary key default gen_random_uuid(),
  model_id text not null references public.my_ia_models(model_id) on delete restrict,
  api_key_sha256 text,
  input_payload jsonb not null default '{}'::jsonb,
  output_payload jsonb,
  status text not null default 'pending' check (status in ('pending', 'processing', 'completed', 'error')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_myia_jobs_status_created on public.my_ia_inference_jobs(status, created_at);

-- ---------- updated_at automático ----------
create or replace function public.myia_touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists trg_myia_models_touch on public.my_ia_models;
create trigger trg_myia_models_touch before update on public.my_ia_models
  for each row execute function public.myia_touch_updated_at();
drop trigger if exists trg_myia_jobs_touch on public.my_ia_inference_jobs;
create trigger trg_myia_jobs_touch before update on public.my_ia_inference_jobs
  for each row execute function public.myia_touch_updated_at();

-- ---------- Realtime ----------
do $$
begin
  alter publication supabase_realtime add table public.my_ia_models;
exception when duplicate_object then null;
when undefined_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.my_ia_setup_heartbeat;
exception when duplicate_object then null;
when undefined_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.my_ia_inference_jobs;
exception when duplicate_object then null;
when undefined_object then null;
end $$;

-- ---------- RLS ----------
alter table public.my_ia_models enable row level security;
alter table public.my_ia_setup_heartbeat enable row level security;
alter table public.my_ia_inference_jobs enable row level security;

-- Lectura pública de estado (solo campos no secretos; la huella sha256 no es reutilizable)
drop policy if exists "myia models public read" on public.my_ia_models;
create policy "myia models public read" on public.my_ia_models
  for select to anon, authenticated using (true);

drop policy if exists "myia heartbeat public read" on public.my_ia_setup_heartbeat;
create policy "myia heartbeat public read" on public.my_ia_setup_heartbeat
  for select to anon, authenticated using (true);

-- Un usuario anónimo/autenticado puede ENCOLAR trabajos y leer su resultado;
-- solo el service_role (agente en tu PC) completa procesos (update) vía bypass de RLS.
drop policy if exists "myia jobs public insert" on public.my_ia_inference_jobs;
create policy "myia jobs public insert" on public.my_ia_inference_jobs
  for insert to anon, authenticated with check (true);

drop policy if exists "myia jobs public read" on public.my_ia_inference_jobs;
create policy "myia jobs public read" on public.my_ia_inference_jobs
  for select to anon, authenticated using (true);

-- Escritura de modelos solo autenticada (además de las RPC acotadas de abajo)
drop policy if exists "myia models authenticated update" on public.my_ia_models;
create policy "myia models authenticated update" on public.my_ia_models
  for update to authenticated using (true) with check (true);

-- ---------- RPC acotadas para el panel web ----------
create or replace function public.set_myia_model_active(p_model_id text, p_active boolean)
returns public.my_ia_models language plpgsql security definer set search_path = public as $$
declare r public.my_ia_models;
begin
  update public.my_ia_models set is_active = p_active where model_id = p_model_id returning * into r;
  if r.model_id is null then raise exception 'Modelo no encontrado: %', p_model_id; end if;
  return r;
end $$;

create or replace function public.set_myia_model_key(p_model_id text, p_sha256 text)
returns public.my_ia_models language plpgsql security definer set search_path = public as $$
declare r public.my_ia_models;
begin
  if p_sha256 is null or length(p_sha256) < 32 then raise exception 'Huella SHA-256 no válida'; end if;
  update public.my_ia_models
     set api_key_sha256 = lower(p_sha256), has_api_key = true
   where model_id = p_model_id returning * into r;
  if r.model_id is null then raise exception 'Modelo no encontrado: %', p_model_id; end if;
  return r;
end $$;

grant execute on function public.set_myia_model_active(text, boolean) to anon, authenticated;
grant execute on function public.set_myia_model_key(text, text) to anon, authenticated;

-- ---------- SEED: los 6 modelos ----------
insert into public.my_ia_models (model_id, display_name, category, is_active, execution_mode, has_api_key, status_text) values
  ('gemma-4-e4b-it',      'Gemma-4-E4B-it',      'Texto & Visión Multimodal', false, 'external_engine', false, 'Configuración pendiente (sin motor viable en esta GPU/RAM)'),
  ('qwen3-coder-next-gguf','Qwen3-Coder-Next-GGUF', 'Programación & Código',   true,  'external_engine', false, 'Configuración pendiente (sin clave)'),
  ('flux-1-schnell',      'FLUX.1-schnell',      'Generación de Imágenes',   true,  'external_engine', false, 'Configuración pendiente (sin clave)'),
  ('ltx-2-3-video',       'LTX-2.3 Video',       'Generación de Vídeo',      true,  'external_engine', false, 'Configuración pendiente (sin clave)'),
  ('kokoro-82m',          'Kokoro-82M',          'Síntesis de Voz (TTS)',    true,  'local_cpu',       false, 'En ejecución (probado)'),
  ('trellis-2-4b',        'TRELLIS.2-4B',        'Generación 3D',            true,  'external_engine', false, 'Configuración pendiente (sin clave; requiere imagen)')
on conflict (model_id) do nothing;

-- ---------- 0004: privacidad y ownership de trabajos ----------
-- Ejecutar después del bloque 0003 anterior.
alter table public.my_ia_inference_jobs
  add column if not exists owner_id uuid references auth.users(id) on delete cascade;
alter table public.my_ia_inference_jobs alter column owner_id set default auth.uid();
create index if not exists idx_myia_jobs_owner_created
  on public.my_ia_inference_jobs(owner_id, created_at desc);

create table if not exists public.my_ia_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.my_ia_admins enable row level security;
revoke all on table public.my_ia_admins from public, anon, authenticated;
grant all privileges on table public.my_ia_admins to service_role;

create or replace function public.myia_is_admin()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and exists (
    select 1 from public.my_ia_admins where user_id = auth.uid()
  )
$$;
revoke all on function public.myia_is_admin() from public, anon;
grant execute on function public.myia_is_admin() to authenticated, service_role;

drop policy if exists "myia models public read" on public.my_ia_models;
drop policy if exists "myia heartbeat public read" on public.my_ia_setup_heartbeat;
drop policy if exists "myia jobs public insert" on public.my_ia_inference_jobs;
drop policy if exists "myia jobs public read" on public.my_ia_inference_jobs;
drop policy if exists "myia models authenticated update" on public.my_ia_models;
drop policy if exists "myia models authenticated read" on public.my_ia_models;
drop policy if exists "myia heartbeat authenticated read" on public.my_ia_setup_heartbeat;
drop policy if exists "myia jobs owner insert" on public.my_ia_inference_jobs;
drop policy if exists "myia jobs owner read" on public.my_ia_inference_jobs;

create policy "myia models authenticated read" on public.my_ia_models
  for select to authenticated using (public.myia_is_admin());
create policy "myia heartbeat authenticated read" on public.my_ia_setup_heartbeat
  for select to authenticated using (public.myia_is_admin());
create policy "myia jobs owner insert" on public.my_ia_inference_jobs
  for insert to authenticated with check (owner_id = auth.uid() and status = 'pending');
create policy "myia jobs owner read" on public.my_ia_inference_jobs
  for select to authenticated using (owner_id = auth.uid());

do $$
begin
  alter publication supabase_realtime drop table public.my_ia_models;
exception
  when undefined_object then null;
  when object_not_in_prerequisite_state then null;
end $$;
do $$
begin
  alter publication supabase_realtime drop table public.my_ia_setup_heartbeat;
exception
  when undefined_object then null;
  when object_not_in_prerequisite_state then null;
end $$;

drop policy if exists "myia control authenticated insert" on realtime.messages;
create policy "myia control authenticated insert" on realtime.messages
  for insert to authenticated
  with check (realtime.topic() = 'myia-control' and public.myia_is_admin());
drop policy if exists "myia control authenticated select" on realtime.messages;
create policy "myia control authenticated select" on realtime.messages
  for select to authenticated
  using (realtime.topic() = 'myia-control' and public.myia_is_admin());

revoke all on table public.my_ia_models from public, anon, authenticated;
revoke all on table public.my_ia_setup_heartbeat from public, anon, authenticated;
revoke all on table public.my_ia_inference_jobs from public, anon, authenticated;
grant select (model_id, display_name, category, is_active, execution_mode, has_api_key, status_text, updated_at)
  on table public.my_ia_models to authenticated;
grant select (setup_id, is_online, last_seen_at)
  on table public.my_ia_setup_heartbeat to authenticated;
grant select (job_id, owner_id, model_id, status, output_payload, created_at, updated_at)
  on table public.my_ia_inference_jobs to authenticated;
grant insert (model_id, api_key_sha256, input_payload, status)
  on table public.my_ia_inference_jobs to authenticated;
grant all privileges on table public.my_ia_models, public.my_ia_setup_heartbeat, public.my_ia_inference_jobs
  to service_role;

drop function if exists public.set_myia_model_active(text, boolean);
create function public.set_myia_model_active(p_model_id text, p_active boolean)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare r public.my_ia_models;
begin
  if not public.myia_is_admin() then raise exception 'Se requiere una cuenta administradora MY_IA'; end if;
  update public.my_ia_models set is_active = p_active
   where model_id = p_model_id returning * into r;
  if r.model_id is null then raise exception 'Modelo no encontrado: %', p_model_id; end if;
  return jsonb_build_object(
    'model_id', r.model_id, 'is_active', r.is_active, 'has_api_key', r.has_api_key,
    'status_text', r.status_text, 'updated_at', r.updated_at
  );
end $$;
drop function if exists public.set_myia_model_key(text, text);
create function public.set_myia_model_key(p_model_id text, p_sha256 text)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare r public.my_ia_models;
begin
  if not public.myia_is_admin() then raise exception 'Se requiere una cuenta administradora MY_IA'; end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-fA-F]{64}$' then raise exception 'Huella SHA-256 no válida'; end if;
  update public.my_ia_models set api_key_sha256 = lower(p_sha256), has_api_key = true
   where model_id = p_model_id returning * into r;
  if r.model_id is null then raise exception 'Modelo no encontrado: %', p_model_id; end if;
  return jsonb_build_object(
    'model_id', r.model_id, 'has_api_key', r.has_api_key,
    'status_text', r.status_text, 'updated_at', r.updated_at
  );
end $$;
revoke all on function public.set_myia_model_active(text, boolean) from public, anon, authenticated;
revoke all on function public.set_myia_model_key(text, text) from public, anon, authenticated;
grant execute on function public.set_myia_model_active(text, boolean) to authenticated, service_role;
grant execute on function public.set_myia_model_key(text, text) to authenticated, service_role;

-- Añade tu UUID de Supabase a public.my_ia_admins después de crear la cuenta:
-- insert into public.my_ia_admins(user_id)
-- select id from auth.users where email = '<correo-administrador>'
-- on conflict do nothing;
