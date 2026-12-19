-- MY_IA · 0004: restringe el catálogo y la cola a usuarios autenticados.
-- Los trabajos solo son visibles para el usuario que los creó; service_role
-- conserva el acceso de Setup/relay mediante bypass de RLS.

alter table public.my_ia_inference_jobs
  add column if not exists owner_id uuid references auth.users(id) on delete cascade;
alter table public.my_ia_inference_jobs
  alter column owner_id set default auth.uid();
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
  for insert to authenticated
  with check (owner_id = auth.uid() and status = 'pending');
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
  if p_sha256 is null or p_sha256 !~ '^[0-9a-fA-F]{64}$' then
    raise exception 'Huella SHA-256 no válida';
  end if;
  update public.my_ia_models
     set api_key_sha256 = lower(p_sha256), has_api_key = true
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
