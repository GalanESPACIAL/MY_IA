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

Después del login, el agente verificará con `supabase projects list` que existe tu proyecto **MY-IA**, te confirmará su ref antes de vincular (nunca crea otro proyecto ni toca GALAX-PC-REPAIR), y seguirá: `supabase link --project-ref <REF>` → `supabase db push` (migraciones + RLS + buckets de `0001_init.sql`) → verificación de tablas/RLS/storage. La integración con GitHub y las clés del proyecto (URL/anon/service) se hacen en tu panel: cópialas tú directamente a `D:\My_AI\.env`.

1. Crea `D:\My_AI\.env` desde `.env.example` y rellena **solo en tu disco** (nunca lo pegues en el chat ni en git):
   - `SUPABASE_ACCESS_TOKEN=` — **dejar vacío en `.env`**: el PAT vive en el keyring tras `supabase login` (solo se usa como variable en CI/terminal propia). El backend de MY_IA no lo necesita.
   - `SUPABASE_URL=` — Project Settings → General → Project URL.
   - `SUPABASE_ANON_KEY=` — clave pública/publishable (frontend, protegida por RLS).
   - `SUPABASE_SERVICE_ROLE_KEY=` — secreta (solo backend).
2. Aplica las migraciones: `supabase link --project-ref <REF>` y `supabase db push`, o pega `supabase/migrations/0001_init.sql` en el SQL Editor.
3. Crea los buckets `myia-files` y `myia-media` (Storage) — las políticas ya vienen en la migración.

## Esquema (0001_init.sql)
`profiles`, `workspaces_sessions` (las 4 sesiones), `conversations`, `messages`, `projects`, `files`, `models`, `agents`, `tasks`, `generations`, `downloads`, `app_settings`, `activity_log`. Claves foráneas, índices por usuario/proyecto/fecha, `updated_at` con trigger.

## RLS
Todas las tablas con RLS activada: cada usuario solo SELECT/INSERT/UPDATE/DELETE de filas con `user_id = auth.uid()` (o proyecto propio). Los administradores usan service-role solo desde el backend.

## Modos de la app
- **Supabase configurado** (URL + anon en el frontend): login real con Supabase Auth; el backend sincroniza metadatos de proyectos/tareas vía REST con la service key del servidor.
- **Modo local privado** (sin credenciales): la app funciona en tu PC con datos en `services/api/data` y `Proyectos\`; la UI lo indica. No es un fallo: es el estado hasta que rellenes `.env`.
