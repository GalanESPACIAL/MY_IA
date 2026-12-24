# MY_IA · Auditoría maestra y estado real (2026-12-24)

Punto de restauración antes de esta auditoría: tag Git `pre-auditoria-maestra-20261224` (en remoto).

## 1. Mapa del proyecto y conexiones

| Pieza | Ruta | Qué es | Conexión real |
|---|---|---|---|
| Web | `apps/web` | React + Vite (sesiones: Chat, Cuerpo 3D, Minecraft [=Mycra], APP 3D, Inyectar Código, Modelos) | Llama a la API local (`/api/*`) vía proxy/fetch; el puente de claves adjunta `x-myia-keys` desde el navegador |
| API local | `services/api` (puerto 8000) | Express: coordinador Nemotron, rutas 3D/2D, Minecraft, proyectos, claves (`.env`), Supabase sync opcional | Procesos locales; Blender headless para procedural/conversión; HF Spaces vía `@gradio/client` |
| Escritorio | `apps/desktop` | Electron + electron-builder (NSIS x64) | Empaqueta web dist + API bundle + script Blender + cliente Gradio como recursos |
| Script 3D | `scripts/gen3d_blender.py` | Generador procedural y conversión/autorig con Blender 5.3 | Invocado por el servidor en build/micra; salidas GLB/BLEND/OBJ/FBX |
| Modelos | `Modelos_AI` (17 carpetas) | Pesos y código descargados | Se inventarían por `/api/models/inventory`; la ejecución depende de runtime/proveedor, no del peso solo |
| Airi 3D | `Cuerpo_Del_Chat_Airi` | Ejemplo GLB del avatar | Sirve como referencia de calidad en el visor |
| Datos | `Proyectos`, `services/api/data` | Proyectos, tareas, conversaciones, generaciones | Almacenamiento local JSON + archivos |
| Supabase | `supabase/migrations` 0001–0004 | Tablas `my_ia_models`/`my_ia_inference_jobs`, bucket `myia-files`, relay en tiempo real | Sincronización **opcional**: sin `SUPABASE_SERVICE_ROLE_KEY` devuelve `synced:false` honesto; el relay de la preview usa solo clave publishable |
| Preview pública | `Docs/My_IA_preview.html` | GitHub Pages (tarjetas de modelos 17/17) | Estática; sincroniza el token HF al API local si está en marcha |

## 2. Sesiones (las 5 principales de la misión)

1. **Chat de Airi** — `ChatHome.tsx` (estilo Qwen + neón) con avatar `AiriAvatar` (Three.js, cuerpo 3D real, no imagen estática). Voz: Kokoro local (CPU) con fallback del navegador. Conversaciones CRUD reales.
2. **Cuerpo 3D** — visor Blender-like (`SessionBuild` + `AiriAvatar`): importación directa al motor 3D, presupuestos Hunyuan/TRELLIS, autorrig, timeline, presupuestos procedural (perro rapeo, villano cyberpunk).
3. **Mycra** — la sesión Minecraft actual conserva su identidad geométrica/cuadrada (molde Steve, geo.json Bedrock). No se mezcla con Cuerpo 3D.
4. **Imágenes y vídeos** — modelos registrados (FLUX.1, FLUX.3 Klein, Qwen-Image-2.1, Anime+LoRAs, LTX-2.3) y rutas del coordinador desde el chat (chips 🎨/🎬). Sin claves de proveedor no generan (respuesta honesta, sin simulación).
5. **Desarrollo y herramientas** — APP 3D (marco editor: proyectos Unity/Web/Android + Minecraft) e Inyectar Código (detección de herramientas/COM/ADB, sketch Arduino, terminal, paquete de drivers). **Electricidad eliminada por completo** (UI, componente, endpoint y generador).

## 3. Coordinador y modelos (estado real medido)

- `MODEL_DEFS` = 15 modelos + Kokoro (TTS). Estados: **config-pending** en todos salvo Kokoro (local, probado). Gemma `enabled=false` por defecto en el Setup.
- Proveedores configurados en `.env`: ninguno salvo defaults y `HF_TOKEN` (ZeroGPU). Por eso el coordinador resuelve a *pendiente* con el motivo exacto (sin clave / sin motor).
- **Operativos hoy (con evidencia)**: Chat local Airi + reglas Nemotron; Kokoro TTS local; Blender procedural (perro/villano/gato/humanoide con rig y animación); Hunyuan3D remoto por ZeroGPU (malla real + textura cuando hay cupo; autorig 13 huesos tras la conversión); empaquetado Minecraft `.mcaddon/.mcpack`; proyectos/esqueletos; detección de herramientas (Unity y Blender 5.3 sí; PlatformIO/arduino-cli/ADB no).
- **No operativos sin configuración**: TRELLIS (fal/runware), FLUX/LTX/Qwen-Image (claves), Gemma/Qwen LLM (clave LLM), TripoSG/Step1X-3D (sin runtime/Space conectado), SDXL+LoRAs (sin motor ComfyUI/diffusers local).

## 4. Supabase / cuentas / GitHub

- Migraciones 0001–0004 presentes. La sincronización de modelos usa tablas y bucket si hay service key; sin ella, `synced:false` con motivo. El login por correo de la preview depende del relay existente (no se inventa verificación de correo).
- GitHub: `origin/main` con CI de humo; la URL temporal de desarrollo es `http://127.0.0.1:4173/` (vite preview), renovable relanzando el preview; la app no depende de esa URL (el Setup sirve la web desde recursos).

## 5. Fase 7 SETUP (evidencia)

- `apps/desktop`: `build:installer` = bundle de la API (esbuild) + electron-builder NSIS x64 → `Setup/MY_IA_Setup.exe`.
- La sesión APP 3D expone estado (existe/tamaño), **Compilar instalador** (proceso en segundo plano con log) y **Empaquetar y descargar ZIP** (`MY_IA_SETUP_v1.4.0.zip` con el `.exe`, `LEEME_INSTALACION.txt` y `version.json`). Endpoints: `GET /api/setup/status`, `POST /api/setup/build`, `POST /api/setup/package`.
- El instalador **no se instala automáticamente** en esta auditoría; se verifica existencia, ZIP íntegro (PK) y contenido.

## 6. Límites honestos y pendientes

- Personajes fotorrealistas de videojuego: no disponibles sin TRELLIS/Hunyuan con cupo/proveedor; el procedural local es estilizado (declarado en la UI).
- ZeroGPU se agota por cuotas diarias de segundos/ejecuciones; con HF PRO o clave de proveedor se repone.
- Desarrollo en carpetas reales desde la web: no hay selector de carpeta del sistema (el navegador no lo permite sin el puente Electron `folderPath`/`openProject`, ya cableado en el escritorio).
- Auth por correo: depende de la configuración del proveedor Supabase (no verificada como operativa en esta auditoría).
