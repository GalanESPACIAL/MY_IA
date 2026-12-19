# MY_IA — 03 Supabase (proyecto MY-IA)

Estado verificado (2026-12-14): Supabase CLI oficial **v3.6.0** instalada en local (`D:\My_AI\tools\supabase-cli\supabase.exe`, SHA-256 verificado contra la release; fuera de git). Aún **sin login**: no se ha comprobado en vivo el proyecto MY-IA ni su ref.

## Login seguro (hazlo tú en tu terminal — el agente nunca recibe el token)

> ⚠️ Si pegaste un PAT en cualquier chat, considéralo expuesto: revócalo en Supabase → Account → Access Tokens y genera uno nuevo para el login. No lo pegues en chats, código ni GitHub.

Dónde guarda la CLI el token (documentación oficial): en el **almacén nativo de credenciales del sistema** (keyring; en Windows, Credential Manager) y solo si no está disponible, en el archivo de texto `C:\Users\<tu-usuario>\.supabase\access-token` (permisos 0600 del perfil). Salir con `supabase logout` lo borra.

```powershell
# 1) Flujo con navegador (preferido: no escribes el token en ningún sitio)
D:\My_AI\tools\supabase-cli\supabase.exe login
# 2) Alternativa con token, solo en TU terminal (el prompt lo pedirá):
D:\My_AI\tools\supabase-cli\supabase.exe login --no-browser
# Cuando el CLI diga "Finished supabase login", vuelve aquí y di «ya inicié sesión».
# NO pegues el token en este chat.
```

Después del login, el agente verificará con `supabase projects list` que existe tu proyecto **MY-IA**, te confirmará su ref antes de vincular (nunca crea otro proyecto ni toca GALAX-PC-REPAIR), y seguirá: `supabase link --project-ref <REF>` → revisión y aplicación explícita de las migraciones. No se debe ejecutar `db push` sin revisar el proyecto/ref y el SQL pendiente. La integración con GitHub y las claves del proyecto (URL/anon/service) se hacen en tu panel: cópialas tú directamente a `D:\My_AI\.env`.

1. Crea `D:\My_AI\.env` desde `.env.example` y rellena **solo en tu disco** (nunca lo pegues en el chat ni en git):
   - `SUPABASE_ACCESS_TOKEN=` — **dejar vacío en `.env`**: el PAT vive en el keyring tras `supabase login` (solo se usa como variable en CI/terminal propia). El backend de MY_IA no lo necesita.
   - `SUPABASE_URL=` — Project Settings → General → Project URL.
   - `SUPABASE_ANON_KEY=` — clave pública/publishable (frontend, protegida por RLS).
   - `SUPABASE_SERVICE_ROLE_KEY=` — secreta (solo backend).
2. Aplica `0001_init.sql`, `0002_realtime.sql`, `0003_my_ia_realtime.sql` y `0004_private_model_jobs.sql` en ese orden. Para el SQL Editor, ejecuta cada migración por separado; no uses solo `0003`, porque sus permisos públicos iniciales se revocan en `0004`.
3. Crea los buckets `myia-files` y `myia-media` (Storage) — las políticas ya vienen en la migración.
4. Crea una cuenta Supabase para el administrador y, desde el SQL Editor con privilegios de propietario, autorízala una sola vez: `insert into public.my_ia_admins(user_id) select id from auth.users where email = '<correo-administrador>' on conflict do nothing;`. Sustituye el marcador por el correo de la cuenta; no lo compartas en el chat.

## Esquema (0001_init.sql)
`profiles`, `workspaces_sessions` (las 4 sesiones), `conversations`, `messages`, `projects`, `files`, `models`, `agents`, `tasks`, `generations`, `downloads`, `app_settings`, `activity_log`. Claves foráneas, índices por usuario/proyecto/fecha, `updated_at` con trigger.

## RLS y control de acceso
- Las tablas de proyectos y tareas aplican ownership (`user_id = auth.uid()`).
- `my_ia_inference_jobs` no permite acceso anónimo; usuarios autenticados solo pueden insertar trabajos pendientes propios y leer sus resultados. El SDK JS/Python requiere `accessToken` de Supabase Auth además de la clave publishable y la clave API del modelo.
- El catálogo de modelos y el heartbeat quedan reservados a cuentas incluidas en `my_ia_admins`. Las funciones RPC de configuración y el canal `myia-control` también requieren ese rol; la huella SHA-256 no se devuelve al cliente.
- `service_role` queda limitado al Setup/backend/relay. Nunca se introduce en el navegador, SDK cliente, repositorio ni chat.
- La página estática de control requiere iniciar sesión como administrador para sincronizar. Sin autenticación solo muestra su interfaz local; no lee ni modifica la base de datos.
- La migración `0004` **está preparada pero no aplicada** al proyecto remoto. Hasta aplicarla, no se puede afirmar que el proyecto Supabase existente tenga estas restricciones.

## Modos de la app
- **Supabase configurado** (URL + anon en el frontend): el panel estático usa Supabase Auth para el control administrativo; el backend sincroniza metadatos vía REST con la service key del servidor.
- **Modo local privado** (sin credenciales): la app funciona en tu PC con datos en `services/api/data` y `Proyectos\`; la UI lo indica. No es un fallo: es el estado hasta que rellenes `.env`.
