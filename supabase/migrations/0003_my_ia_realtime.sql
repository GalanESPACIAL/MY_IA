-- MY_IA · 0003: esquema del panel web de modelos + heartbeat + cola de inferencia.
-- Aplicar con `supabase db push` tras login, o pegar tal cual en el SQL Editor del proyecto MY-IA.
-- Sin secretos en este archivo. Las claves reales solo viven en tu .env local / panel de Supabase.
-- IMPORTANTE: esta migración histórica crea permisos iniciales amplios. Aplicar 0004_private_model_jobs.sql inmediatamente después; no dejar 0003 como estado final.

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
