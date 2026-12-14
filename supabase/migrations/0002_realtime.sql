-- MY_IA · 0002: políticas de Realtime para el canal privado de control `myia-control`.
-- Aplicar DESPUÉS del login (supabase db push). Verificar la sintaxis contra la versión
-- de tu proyecto en el SQL Editor antes de dar por activo el relay web↔Setup PC:
-- solo usuarios AUTENTICADOS de Supabase pueden publicar/recibir órdenes en el canal.
-- La clave de servidor del backend (service role) no necesita estas políticas.

drop policy if exists "myia control authenticated insert" on realtime.messages;
create policy "myia control authenticated insert" on realtime.messages
  for insert to authenticated
  with check (realtime.topic() = 'myia-control');

drop policy if exists "myia control authenticated select" on realtime.messages;
create policy "myia control authenticated select" on realtime.messages
  for select to authenticated
  using (realtime.topic() = 'myia-control');
