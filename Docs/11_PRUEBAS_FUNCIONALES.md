# MY_IA · Pruebas funcionales reales (2026-12-24)

Estados: **APROBADO** (ejecutado y correcto) · **FALLIDO** (ejecutado con error) · **BLOQUEADO** (falta credencial/servicio/recurso) · **NO EJECUTADO** (no se pudo realizar). Nada se declara aprobado sin evidencia.

## 1. Aplicación general

| Prueba | Estado | Resultado / error | Corrección / pendiente |
|---|---|---|---|
| Arranque API (8000) y web (4173) | APROBADO | `/api/health` ok, preview HTTP 200 | — |
| Sesiones visibles: Chat, Cuerpo 3D, Minecraft, APP 3D, Inyectar Código | APROBADO | Pestañas presentes en el navegador | — |
| Electricidad no aparece | APROBADO | 0 referencias en `apps/web/src` y `services/api/src`; endpoint 404 | — |
| Navegación entre sesiones | APROBADO | Chat/Cuerpo/Minecraft/APP 3D/Inject abren y montan sus paneles | — |
| Errores graves de consola | APROBADO | Sin errores tras arrancar API (los vistos antes eran por API caída en reinicio) | — |
| Airi visible en su chat | APROBADO | Avatar 3D (canvas) en la barra lateral del Chat y en los paneles de chat de las sesiones | Captura: `capturas/chat-qwen-avatar3d.jpg` |

## 2. Chat de Airi

| Prueba | Estado | Resultado / error | Corrección / pendiente |
|---|---|---|---|
| Crear conversación y enviar/recibir | APROBADO | `POST /api/chat` responde con `conversationId` y routing del coordinador | Sin proveedor LLM la respuesta es local de Airi, etiquetada (no se finge modelo real) |
| Continuidad e historial | APROBADO | Misma conversación acumula 2 user + 2 airi; persiste en `conversations.json` | — |
| Conversación independiente | APROBADO | Nuevo id distinto, ambas en el listado | — |
| Selección del coordinador | APROBADO | Etiqueta 🧭/🎯 en cada respuesta (ver §7) | — |
| Entrada de voz (micrófono) | NO EJECUTADO | La API `SpeechRecognition` existe en el navegador de prueba, pero la captura real de micrófono no se puede verificar sin Chrome/Edge con permiso | Probar en Chrome/Edge con micrófono real |
| Salida de voz (Kokoro) | APROBADO | `POST /api/tts` → HTTP 200, 148 940 bytes, cabecera RIFF (WAV real) | — |
| Cuerpo 3D de Airi en el chat | APROBADO | Canvas Three.js del avatar montado (sidebar del Chat y panel lateral de sesiones) | Labial/expresiones: pendiente de recursos (sin morphs en el GLB actual) |

## 3. Cuerpo 3D

| Prueba | Estado | Resultado / error | Corrección / pendiente |
|---|---|---|---|
| Carga del visor, rotación/zoom (botones y arrastre) | APROBADO | Canvas monta; botones de vista y Oscar funcionan; encuadre frontal automático al cargar modelos generados | Captura: `capturas/cuerpo3d-villano.jpg` (overlay de generación visible con tarea en curso) |
| Generación procedural local (Blender) | APROBADO | Gato por chat (28 mallas), perro rapeo y villano cyberpunk previos: GLB con rig 13 huesos y animación (`Rap_Beat_Loop`, `Villain_Presentation`) | Es estilizado, **no** fotorrealista (declarado en la UI) |
| Generación externa Hunyuan (ZeroGPU) | APROBADO | Tarea build completada: malla **texturizada PBR** (40 000 tris, 1 material, 2 texturas) + autorrig 13 huesos; formatos GLB/BLEND/OBJ/FBX | La otra ejecución del día dio white-mesh por cupo ZeroGPU; el flujo anota el motivo real |
| TRELLIS / TripoSG / Step1X-3D externos | BLOQUEADO | TRELLIS intenta fal/runware y la clave falsa de prueba devuelve 401 (ruta real); TripoSG/Step1X-3D sin runtime/Space conectado | Falta clave fal/runware o Space; el coordinador lo indica |
| Modificación conservando el personaje | APROBADO tras corrección | «Haz que camine» editó la base Hunyuan: mismo `projectId`, `baseTaskId` encadenado, animación `Walk` añadida, base intacta | **FALLO encontrado y corregido**: el clasificador tomaba «Haz que…» como creación; ahora las ediciones animadas ganan |
| Materiales/texturas y botón Huesos | APROBADO | sRGB explícito + vertexColors; overlay de huesos desde el skin (verificado también con autorrig sobre GLB estático: 13 joints) | — |

## 4. Mycra (sesión Minecraft)

| Prueba | Estado | Resultado / error | Corrección / pendiente |
|---|---|---|---|
| Carga del entorno y controles | APROBADO | Panel «Cuerpo Minecraft \| Personajes Bedrock», visor con cubo inicial, outliner y propiedades | — |
| Creación/modificación de personaje Bedrock | APROBADO | Formulario (nombre, id, HP, daño, color) + empaquetado real `.mcaddon/.mcpack` (manifests v2 UUID v4, entidad, `geo.json` de 6 huesos, textura pixel-art 32×32) | — |
| Independencia frente a Cuerpo 3D | APROBADO | Sesiones separadas (`SessionMinecraft` vs `SessionBuild`); la ruta Minecraft usa su propio empaquetador, no el visor de Cuerpo 3D para el cubo inicial | Nota: sí comparten el visor Three.js y el chat lateral (misms componentes) |

## 5. Imágenes y vídeos

| Prueba | Estado | Resultado / error | Corrección / pendiente |
|---|---|---|---|
| Generación de imagen (manual Qwen-Image / Auto) | APROBADO (vía Space HF) | FLUX.1-schnell (Space oficial HF · ZeroGPU con `HF_TOKEN`) genera y el chat la muestra; sin clave fal/runware el resto de proveedores siguen pendientes | Conectar clave fal/runware para salidas directas 4K del proveedor |
| **Prueba 4K desde el Chat (pedida expresamente)** | **APROBADO** | Prompt exacto de la ciudad futurista enviado por API y por la UI: coordinador Nemotron → **FLUX.1-schnell (Space HF · ZeroGPU)**, 15 s (API) / 13 s (UI); motor **1280×720 WebP** → **upscale a 3840×2160 PNG** (4 958 768 bytes, dims reales leídas del PNG y `naturalWidth/Height` en el navegador); imagen visible en la conversación con botón de descarga; historial conserva petición y resultado. Es **ampliación (upscale)**, no detalle nuevo recuperado — el texto de Airi lo declara. Evidencia: `Proyectos/pruebas-chat4k/` (4K + original + `resultado.json`) | El Space no genera 3840×2160 nativo; para 4K nativo hace falta proveedor con ese tamaño o modelo local con GPU suficiente |
| Vídeogeneración (LTX) | BLOQUEADO | Mismo motivo (sin clave de vídeo); el endpoint responde 202 needs-provider | Conectar una clave de vídeo |
| Descarga/visualización | NO EJECUTADO | Sin archivos generados reales que descargar en esta sesión de pruebas | — |

## 6. Entorno de desarrollo (APP 3D + Inyectar Código)

| Prueba | Estado | Resultado / error | Corrección / pendiente |
|---|---|---|---|
| Crear proyecto en carpeta propia | APROBADO | `POST /api/projects` creó `prueba-funcional-qa-…` con docs/exports/fuentes/imagenes/modelos3d/README.md (luego borrado) | — |
| Abrir carpeta / explorar archivos (web) | NO EJECUTADO | El navegador no permite selector de carpeta del sistema; el puente Electron sí cablea `folderPath/openProject` | Probar dentro de la app de escritorio instalada |
| Esqueleto Unity/Web/Android (.zip) | APROBADO | `POST /api/generators/skeleton` (cubierto por smoke) | — |
| Terminal y comandos | BLOQUEADO (parcial) | No hay terminal web; Inyectar Código sí detecta en vivo: Unity ✓, Blender 5.3 ✓, VS ✓, PlatformIO ✗, arduino-cli ✗, ADB ✗, COM1 presente | Instalar PlatformIO/arduino-cli/ADB si se quieren esas rutas |
| Detección de dispositivos | APROBADO | Log en vivo tras «Redetectar»: herramientas y puerto COM1 reales, voltaje «no medido» (nunca inventado) | — |

## 7. Coordinador Nemotron

| Prueba | Estado | Resultado / error | Corrección / pendiente |
|---|---|---|---|
| Clasificación código | APROBADO | «script en bpy…» → `code` → Qwen3-Coder-Next (sin clave LLM, declarado) | — |
| Selección imagen-anime | APROBADO | «dibuja un gato estilo anime» → `image-anime` → Anime Desire + LoRA (pendiente de motor SDXL) | — |
| Selección vídeo | APROBADO | → `video` → LTX-2.3 (sin clave de vídeo) | — |
| Selección chat general | APROBADO | → `chat` → Gemma (desactivado en el Setup por defecto, declarado) | Activar Gemma en el panel si se conecta proveedor |
| Selección 3D (imagen/texto) | APROBADO | Cadena TRELLIS→Hunyuan→TripoSG→Step1X-3D; con token HF fuerza Hunyuan ZeroGPU | Cupo ZeroGPU variable (ver §3) |
| Selección manual (selector del chat) | APROBADO | «🎯 Manual → TripoSG/Qwen-Image» con motivo real cuando no hay runtime/clave | — |
| Esfuerzo + modo persistente | APROBADO | Rápido=2 pasos, Máximo=8-9 pasos; agente encadena 2D→3D→código y se detiene en el paso bloqueado con el motivo | Sin proveedores, los pasos IA quedan bloqueados honestamente |
| Kokoro (única ejecución local pesada) | APROBADO | Audio WAV real generado (148 940 bytes) | — |
| Modelos registrados ≠ ejecutando | APROBADO | Los 15 `MODEL_DEFS` figuran `config-pending` salvo Kokoro; ningún estado se finge | — |

## 8. Traducción de vídeos/contenido

| Prueba | Estado | Resultado / error | Corrección / pendiente |
|---|---|---|---|
| Recibir/procesar vídeo y generar traducción | BLOQUEADO | No existe pipeline de traducción en el backend (0 referencias a translate/whisper/subtítulos en `services/api/src`) | Hay que construirlo (extracción de audio + modelo de transcripción/traducción); no se simuló nada |

## 9. APP 3D y SETUP

| Prueba | Estado | Resultado / error | Corrección / pendiente |
|---|---|---|---|
| Panel del SETUP visible con estado | APROBADO | Píldoras reales: instalador 92,1 MB y ZIP 92,1 MB tras compilar | — |
| Compilación del instalador | APROBADO tras correcciones | 1er intento: shims `tsc`/`esbuild` borrados por el antivirus → `npm install` restauró. 2º: electron-builder EBUSY copiando `esbuild.exe` → `npmRebuild:false` + parar la preview. 3º: OK (NSIS x64, sin firmar) | — |
| ZIP íntegro con el instalador correcto | APROBADO | `MY_IA_SETUP_v1.4.0.zip`: PK válido, entradas `MY_IA_Setup.exe` (MZ, idéntico al compilado), `LEEME_INSTALACION.txt`, `version.json` | — |
| Instalación en este equipo | NO EJECUTADO | Por diseño y por orden previa del usuario: no se instala en el equipo principal; falta entorno aislado (VM) para la prueba completa | Probar en VM/máquina desechable |

## 10. Supabase y GitHub

| Prueba | Estado | Resultado / error | Corrección / pendiente |
|---|---|---|---|
| Supabase: migraciones presentes | APROBADO | `0001_init`, `0002_realtime`, `0003_my_ia_realtime`, `0004_private_model_jobs` | — |
| Supabase: sincronización | BLOQUEADO | `POST /api/three-d/sync` → `{"synced":false,"reason":"Supabase sin SUPABASE_SERVICE_ROLE_KEY en .env (modo local)…"}` (respuesta honesta, 200) | Poner la service key en `.env` para sincronizar de verdad |
| Supabase: auth por correo | BLOQUEADO | No verificado como operativo (depende del proveedor de correo de Supabase) | Configurar proveedor y probar registro real |
| GitHub: repo, historial y push | APROBADO | `origin/main` sincronizado tras cada fase; tag de restauración `pre-auditoria-maestra-20261224` | — |

## Resumen

- **Funciona hoy (verificado)**: Chat de Airi completo (conversaciones, historial, coordinador, voz Kokoro, avatar 3D), Cuerpo 3D (procedural Blender + Hunyuan ZeroGPU texturizado con autorrig y edición conservando el personaje), Mycra/Minecraft (empaquetado Bedrock real), desarrollo básico (proyectos en carpetas, esqueletos, detección de equipo), Canvas del chat, y el SETUP + ZIP de Windows.
- **Necesita configuración**: claves de proveedor para imágenes/vídeo/LLM/TRELLIS (hoy todo `config-pending`), service key de Supabase, cupo ZeroGPU (y/o HF PRO) para Hunyuan/TripoSG/Step1X, instalación de PlatformIO/arduino-cli/ADB, y micrófono real en Chrome/Edge.
- **No existe aún**: pipeline de traducción de vídeos; carpeta del sistema/terminal solo dentro de la app de escritorio.
- **Error real encontrado y corregido en esta misión**: los botones «Caminar/Saludar» de Cuerpo 3D no editaban (el clasificador leía «Haz que…» como creación). Corregido y re-verificado con animación `Walk` sobre la base Hunyuan, conservando la versión anterior.
