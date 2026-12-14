# MY_IA — 02 Arquitectura definitiva (Etapa 2)

## Decisiones (según lo verificado en la Etapa 1)

| Pieza | Tecnología elegida | Por qué |
|---|---|---|
| Web | Vite + React + TypeScript, three.js para el GLB de Airi (carga diferida) | Node 26 ya instalado; bundle ligero; el 3D solo carga cuando se abre el chat |
| Backend principal | Node (Express) en `services/api`, puerto 8000 | Sin dependencias nativas; sirve API, descargas ZIP y proxy a inferencia |
| Escritorio Windows x64 | Electron (electron-builder → NSIS) | Electron usa Node/Chromium ya disponibles; Tauri descartado (sin Rust). El puente local va en el proceso principal con `contextBridge`, sin puertos expuestos |
| Instalador | electron-builder NSIS → `D:\My_AI\Setup\MY_IA_Setup.exe` | No hay Inno/NSIS del sistema; builder lo aporta vía npm sin instalar programas |
| Base de datos / auth / storage | Supabase (PostgreSQL + RLS + Storage) tras `.env` | Migraciones versionadas preparadas; sin credenciales la app funciona en **modo local privado** (una columna de estado lo dice claramente) |
| Inferencia IA | Gateway HTTP configurable (`LLM_*`, `IMAGE_*`, `VIDEO_*`, `3D_*`, `TTS_*` en `.env`) + cola de tareas | Los modelos grandes no caben en GT 730/16 GB; viven en servidor GPU externo. Kokoro corre local en CPU como servicio Python aparte |
| Voz por defecto | Kokoro (endpoint local si está levantado) → fallback `speechSynthesis` del navegador (voz femenina es-ES si existe) | Sin Kokoro no se finge voz IA: el fallback se etiqueta en pantalla |

## Estructura de carpetas

```
D:\My_AI\
  Setup\                  MY_IA_Setup.exe + README.txt + versiones\ + paquetes\
  Modelos_AI\             (intactos, fuera de git; el backend solo lee tamaños/licencias)
  Cuerpo_Del_Chat_Airi\   model.glb + jpeg.jpg originales (el build los copia a web/public/airi/)
  Proyectos\              proyectos/descargas del usuario en runtime (fuera de git)
  apps\web\               Vite React TS — las 4 sesiones + Airi
  apps\desktop\           Electron: main + preload (puente) + builder NSIS
  services\api\           Express: chat, agentes, proyectos, archivos, generadores, detección de herramientas
  services\tts-kokoro\    FastAPI Kokoro (requiere venv Python 3.11/3.12, ver su README)
  supabase\migrations\    SQL versionado con RLS
  Docs\                   esta documentación
  scripts\                prepare-airi, dev, build installer
```

## Las 4 sesiones y Airi (comparten chat, historial y configuración)

1. **Construcción y Programación** — creador de proyectos (juego/app), géneros y controles (teclado/ratón/mando), 1–4 jugadores, motor Unity 6/Web/Windows; generador real de esqueleto Unity (C#) o juego web jugable (HTML5); complementos Minecraft Bedrock reales (.mcpack/.mcaddon con manifiestos, entidad, receta y textura PNG generada); informe de requisitos por proyecto.
2. **Imágenes y Vídeos** — biblioteca (subida propia + resultados), editor de imagen real en canvas (filtros, aspecto), reproductor de vídeo, línea de tiempo de clips con subtítulos (.srt real), generación vía endpoint si está configurado (si no, tarea en cola marcada «necesita proveedor»).
3. **Electricidad e Inventos** — plano por piezas numeradas en cuadrícula SVG (ancho/alto configurables), vista de pieza y plano completo, zoom, exportación PNG alta resolución de cada pieza + plano completo, ZIP con `lista-materiales.csv` y memoria técnica con fórmulas `P=V·I`, `R=V/I` solo con valores introducidos por el usuario (nunca inventados) y avisos de seguridad.
4. **Inyectar Código** — detección real de herramientas (Unity, Blender, VS, PlatformIO, arduino-cli) y de puertos COM (solo comandos allowlist vía bridge/backend), editor de código, generador de sketches Arduino/ESP32 desde parámetros del usuario, compilación solo si la herramienta está detectada y tras confirmación. Web Serial en la web cuando el navegador lo permite.

Airi: avatar (GLB diferido o póster), voz femenina (misma en las 4 sesiones), mensaje de bienvenida editable en Ajustes sin tocar código:
«¡Oh, mi gran señor todopoderoso, creador de toda la programación de la Dark Web! Espero su mensaje, mi sabio señor».

Coordinación de agentes (`services/api`): el agente coordinador clasifica la petición y crea tareas en cola (programación / 3D / visual / coordinación) que pueden delegar entre sí; cada tarea tiene estado (`queued|running|needs-provider|completed|failed`), reintentos y registro. Sin endpoint LLM configurado, Airi responde con su motor local de reglas (etiquetado `airi-local` en la UI) capaz de ejecutar los generadores deterministicos reales (juegos, Minecraft, planos, Arduino) — nunca inventa una generación de IA.

## Seguridad

- Secretos solo en `.env` local (fuera de git): `SUPABASE_ACCESS_TOKEN` (admin, solo CLI), service-role (solo backend), URL + anon/publishable (frontend). Nada en el instalador.
- RLS activada en todas las tablas (ver `supabase/migrations`); el usuario solo ve lo suyo.
- Puente de escritorio: sin HTTP expuesto; IPC allowlist (detectar herramientas/puertos, lanzar Unity/Blender y abrir carpetas **tras confirmación**, compilar tras confirmación). La web nunca toca el disco local salvo `Proyectos` del propio backend con validación anti path-traversal y límites de tamaño.
- Seguridad eléctrica y de hardware: textos de advertencia; «diseño generado por software, no validado físicamente».

## Flujos de datos

Web/Electron → API (8000 en local; en producción la misma API detrás de tu dominio) → Supabase (auth/datos/storage) y → gateway de inferencia (endpoint externo OpenAI-compatible u otro documentado en `05_MODELOS_E_INFERENCIA.md`). Electron añade el puente local IPC. Los archivos viven en Storage/Supabase o en `Proyectos\` local según el modo.
