# MY_IA — 08 Informe de finalización (orden final de ingeniería)

Fecha: 2026-12-14 · Versión: **1.4.0** · Repo: `GalanESPACIAL/MY_IA` (PRIVATE, `main`) · Base auditada: `71c289c` (no se rehízo nada: se partió del código existente).

## Qué está terminado y probado (evidencia real)

| Área | Estado | Evidencia |
|---|---|---|
| Git | ✓ | HEAD local/remoto sincronizados (ls-remote); `GALAX-PC-REPAIR` intacto (push 2026-12-11, solo lectura). |
| Smoke general | ✓ 14/14 | `scripts/smoke-test.ps1` ejecutado 2 veces en esta orden: health, providers, chat, cálculo+rechazo, Arduino, `.mcaddon`, esqueleto Unity, tools, inventario, upload/download/ZIP, media 202 honesto. |
| Panel Modelos IA | ✓ | Pestaña «Modelos IA» visible en el navegador de OpenCode (captura): tarjetas Qwen/FLUX/LTX/TRELLIS con proveedor, estado real, modelo local (GB/licencia), última prueba y botones **Probar conexión / Activar / Desactivar** funcionando contra la API (test sin clave = `config-pending` con error guardado; desactivar/activar imagen probado conservando tareas en curso). |
| Claves seguras (formulario) | ✓ | `POST /api/providers/keys` escribe solo en el `.env` local del backend, valida formato y **nunca devuelve la clave**; `DELETE` la borra. Sin claves hoy (todas vacías en `.env` salvo defaults no secretos). |
| Coordinador de agentes | ✓ | Mensaje de videojuego con personaje 3D e imágenes → 4 tareas enlazadas: coordinadora P1 (completed) + Qwen code P1 + TRELLIS P2 + FLUX P2, todas `needs-provider` sin clave (probado). Cola con prioridad, `POST /tasks/:id/cancel` y `/retry` probados. |
| Sesión 1 Construcción | ✓ (con límites) | Visor 3D (ejes/rejilla/Rotar/Mover/Zoom/Restablecer), importar imagen, descargar ZIP del visor, proyectos CRUD, esqueleto Unity/Web (+`STEAM_PREPARACION.txt`), `.mcaddon` válido (manifiestos/UUID/dependencias en el ZIP), **importar mundo probado** (zip de prueba → copia en `Proyectos/`, original intacto). |
| Sesión 2 Media | ✓ editor | Biblioteca, preview imagen/vídeo, presets (incl. cámara lenta 0,5×), upscale 2× y recorte de estabilización aplicados **al exportar PNG**, voz por clip (Kokoro), música por clip, transiciones de preview, pistas T1/FX/V2/V1/A1/A2, `.srt`, ZIP. Generación = `needs-provider` sin clave. |
| Sesión 3 Electricidad | ✓ (cálculo probado) | Plano por piezas numeradas en cuadrícula, estilos técnico/PCB, líneas de corte, puentes, capas, importar plano cortado, exportaciones SVG/PNG/**DXF CNC**, lista de materiales y memoria con fórmulas y advertencias. Cálculo probado por API; export visual compilado sin E2E de navegador. |
| Sesión 4 Inyectar | ✓ detección/código | Detecta Unity/Blender/VS/PlatformIO/arduino-cli/COM1 (API y puente Node probados); sketch Arduino/ESP32 generado y descargable; terminal con log/copiar/autoscroll; paquete de drivers ZIP. Compilar→ `ok:false` honesto sin herramientas (probado en `bridge.cjs` directo). |
| Airi | ✓ cuerpo · ✓ voz Kokoro | Cuerpo 3D (`Cuerpo_Del_Chat_Airi/model.glb`) en el chat de las 4 sesiones, carga única con retrato mientras carga; **sin rig** (0 skins/clips: gestos de cuerpo entero únicamente). **Kokoro-ONNX instalado y probado**: venv Python 3.12 aislado (tu 3.15 intacto), WAV real 3,7 s/24 kHz de «Hola mi señor, soy Airi…» vía API (auto-arranque :8010). Lento en esta CPU (~70 s con arranque en la primera frase): limitación registrada. |
| Web en navegador | ✓ | Servida por la API local del Setup (loopback interno; sin dirección web pública) y abierta en el navegador de OpenCode durante la verificación: sesiones, chat de Airi, panel de modelos y estado de backend verificados visualmente (snapshot + captura). El dev-server Vite falló porque `esbuild` desapareció de `node_modules` (problema conocido del PC, ver riesgos); la build de producción es la que se sirve. |
| Escritorio + puente | ✓ arranque | `Setup\MY_IA_Setup.exe` reconstruido: payload `MY_IA.exe` **x64 (PE AMD64)**, stub NSIS x86 estándar. App empaquetada lanzada: API+web+Airi OK. Puente IPC (detectar/puertos/compilar-con-confirmación) probado a nivel `bridge.cjs` en Node; diálogos Electron no ejercitados E2E. La web muestra «Escritorio conectado/desconectado» según `window.myiaBridge`. |
| CI GitHub Actions | ✓ en verde | `.github/workflows/ci.yml` (windows-latest, Node 22): instalación, `node --check` ×2, build web y smoke en modo CI (`MYIA_CI=1`). **Run `49331361505` superada en 56 s** (todos los pasos ✓, verificado con `gh run watch --exit-status` = 0). |

## Modelos y proveedores (estado real, sin inventar disponibilidad)

| Modelo | Local (disco) | Proveedor elegido (orden automático) | En vivo hoy |
|---|---|---|---|
| Qwen3-Coder-Next | GGUF 437,6 GB (varias cuantizaciones) | Propio `LLM_BASE_URL` → OpenRouter `qwen/qwen3-coder-next` ($0.12/$0.80·1M)* → DeepInfra → Together (FP8 deprecado) | ✗ sin clave (`config-pending` probado) |
| FLUX.1-schnell | 53,9 GB | Propio → **fal.ai** ($0.003/MP)* → DeepInfra (más barato/ paso) → Replicate | ✗ sin clave |
| LTX-2.3 | 145,3 GB | Propio → **fal.ai** por segundo* → Replicate LTX-2 Fast | ✗ sin clave |
| TRELLIS.2-4B | 15,1 GB | Propio → **fal.ai** ($0.30/1024)* → Runware (~$0.02–0.05)* | ✗ sin clave; requiere imagen de partida |
| Kokoro-82M | 0,34 GB | **Local** (kokoro-onnx CPU) | ✓ probado (lento en A8) |

\* Precios públicos verificados el 2026-12-14 en las páginas de cada proveedor/modelo (detalle en `05_MODELOS_E_INFERENCIA.md`). **Coste contratado: 0 €** — no se creó ninguna cuenta ni se activó nada facturable. El coste futuro es solo por uso generado con tus claves.

## Supabase — BLOQUEADO POR TU LOGIN (con evidencia)

- La CLI v3.6.0 instalada **se niega** a loguear desde entornos no interactivos/agente: `LoginMissingTokenError: Cannot use automatic login flow inside non-TTY environments. Please provide --token flag or set the SUPABASE_ACCESS_TOKEN environment variable.`
- `supabase projects list` responde: *«This needs a Supabase account… run supabase login in their own terminal»*. Sin `config.toml`, sin token almacenado, `.env` con solo `SUPABASE_URL` (proyecto MY-IA de tu captura).
- **No aplicado aún**: link, `db push` de `0001_init.sql`, tablas/RLS/buckets. Migración lista y revisada en el repo.
- Desbloqueo (1 comando en **tu** terminal, flujo de navegador como el de GitHub):

```powershell
D:\My_AI\tools\supabase-cli\supabase.exe login
```

Después yo verifico el proyecto MY-IA, enlazo con tu ref y subo la migración sin imprimir secretos. El PAT pegado en un chat anterior debe considerarse expuesto: revócalo y usa uno nuevo solo en ese prompt.

## Webhook de GitHub (investigado + preparado, no activado)

| Dirección | Valor |
|---|---|
| Web (superficie pública) | Panel de control: https://galanespacial.github.io/My_IA/Docs/My_IA_preview.html (en vivo, ver actualización al final); la app completa se sirve desde el Setup PC por su loopback interno |
| Repositorio | `https://github.com/GalanESPACIAL/MY_IA` |
| Endpoint webhook | `POST /api/github/webhook` en el backend — **503** si no hay `GITHUB_WEBHOOK_SECRET`; con secreto verifica HMAC `x-hub-signature-256` y solo registra la tarea (no ejecuta nada) |
| Escritorio | Sin URL: puente IPC local, sin puertos a Internet |

GitHub no puede llegar a una máquina local sin túnel/hosting público HTTPS; por eso hoy la automatización es **CI en cada push** (Actions), no webhook. Al desplegar el backend en un hosting privado, el webhook queda listo sin tocar código.

## Actualización de arquitectura v1.4.1 — Panel web de modelos + relay al Setup PC

- **Panel rehecho como vista exclusiva de modelos** (https://galanespacial.github.io/My_IA/Docs/My_IA_preview.html, sin chat ni pestañas), con el diseño oscuro azul-verde neón de la referencia: 6 tarjetas (Gemma-4-E4B-it, Qwen3-Coder-Next-GGUF, FLUX.1-schnell, LTX-2.3 Video, Kokoro-82M, TRELLIS.2-4B) y botón directo ACTIVAR/DESACTIVAR por modelo. Datos **reales**: Kokoro en ejecución local probada; el resto «Configuración pendiente» (sin clave); Gemma ni siquiera está descargado en `Modelos_AI` (aparece como no descargado, desactivado por defecto — tampoco se fingen GPU RTX ni VRAM de la maqueta).
- **Relay web↔Setup PC por Supabase Realtime** (`services/api/src/relay.mjs`): el backend del Setup se conecta **saliente** por WebSocket al canal privado `myia-control`; la página envía órdenes `toggle` solo con sesión Supabase autenticada y políticas RLS de `supabase/migrations/0002_realtime.sql`; el PC aplica la preferencia local y responde con el estado real. Sin Supabase conectado, el relay queda `configured:false` y la página lo dice en pantalla (ningún botón ejecuta nada en falso).
- **Sin enlace local como superficie web:** fuera del panel y de los textos para el usuario toda dirección loopback con puerto; la app de escritorio sigue hablando con su backend empaquetado por loopback interno (bind solo-local, sin exposición a la red) — es transporte entre procesos de la misma máquina, no el canal web↔PC, que ahora es el relay. El smoke/dev de desarrollo también usan ese loopback interno iniciado por el propio script.
- **La URL pública de la preview vivirá solo con repo público + Pages** (hoy privado por tu elección reiterada): el archivo está en el repo listo para servirse en cuanto cambies la visibilidad.

## Limitaciones que quedan

1. Sin claves de proveedor no hay generación en vivo de Qwen/FLUX/LTX/TRELLIS (todo queda `needs-provider` visible, nunca simulado).
2. Kokoro funciona pero es lento en un A8-6600K (frases largas = decenas de segundos).
3. Airi sin rig: sin gestos corporales por huesos ni expresiones faciales.
4. Sin PlatformIO/arduino-cli no hay compilación/flash real; instalarlos requiere tu autorización.
5. Render final de vídeo (MP4 con efectos/upscale) requiere proveedor o editor externo; el ZIP lleva assets reales.
6. No hay pipeline headless de Unity/Blender (solo detección, lanzamiento con confirmación y esqueletos).
7. Los binarios de `node_modules` desaparecen periódicamente en este PC (builds resueltas con reinstalación + caché npx; `build-installer.ps1` ya lo refleja). Instalador sin firma digital (SmartScreen avisará).
8. Carpeta de prueba `Proyectos\smoke-myia-…` y `mundoaudit-mundo-…` (de esta verificación): borrables cuando quieras.

## Archivos modificados en esta orden

`services/api/src/providers.mjs` (estados/prueba/activación) · `services/api/src/server.mjs` (rutas modelos/claves/tareas/webhook/import-world/coordinador) · `services/api/src/generators.mjs` (guía Steam) · `apps/web/src/App.tsx` (pestaña Modelos, pill puente, acciones de tareas) · `apps/web/src/api.ts` · `apps/web/src/sessions.tsx` (SessionModels + importar mundo) · `scripts/smoke-test.ps1` (modo CI) · `scripts/enable-kokoro.ps1` (detección uv) · `.github/workflows/ci.yml` (nuevo) · `Docs/08_FINALIZACION.md` (nuevo) · `Docs/07_AUDITORIA.md` (actualización) · `README.md`.

Versión sin cambios: **1.4.0**. Sin XAMPP. Sin tocar `GALAX-PC-REPAIR` ni `Modelos_AI`.

## Actualización — enlace público en vivo (2026-12-14, después del informe)

Por petición expresa del usuario («que tenga este https://…»), el repo pasó de **PRIVATE a PUBLIC** (aceptando las consecuencias que exige GitHub CLI; el contenido está auditado: sin `.env`, sin tokens, sin modelos, sin el `.exe`) y se activó **GitHub Pages** (`main`, `/`, https enforced). Verificado:

- API de Pages: `status: "built"`, `public: true`, `html_url: https://galanespacial.github.io/MY_IA/`
- La URL `https://galanespacial.github.io/MY_IA/Docs/My_IA_preview.html` responde **200** con el panel de modelos (verificado también renderizado en navegador: 6 tarjetas, sin ninguna referencia loopback).
- Homepage del repo fijada a `https://galanespacial.github.io/MY_IA/`.

Matiz honesto: Pages sirve la página **estática**; el control real de modelos en el PC se activa al conectar Supabase Realtime (login pendiente, ver §Supabase), momento en el que los botones de la página —ya cableados a ese canal— ejecutarán sobre el Setup PC.

---

## Orden maestra definitiva — continuación y clasificación de pruebas (2026-12-14, después)

Solo se ha hecho lo que faltaba; nada de lo que funcionaba se ha rehecho. Cambios: Gemma integrado como modelo detectado, panel Android/AOSP (solo lectura, ADB/Fastboot reales por API+puente), plantillas de hardware + paso progresivo en Electricidad, esqueleto Android/APK, `.mcpack` + animación de criatura, importación de mundos como proyecto descargable en ZIP, Kokoro **desactivable de verdad** (`tts-disabled` probado), KiCad detectado (no instalado), ventana 1280×800, y `scripts/rig-airi-blender.py` preparado **sin ejecutar** (el GLB original sigue intacto y sin rig).

**Gemma-4-E4B-it (verificado en esta orden):** descarga **completa** — `model.safetensors` de 15.252 MB, 2.130 tensores BF16, ~8,0B parámetros, tamaño exacto según offsets de cabecera (integridad OK, probado con parseo de cabecera sin cargar pesos); config `Gemma4ForConditionalGeneration`, licencia Apache-2.0 (README local). **Generación local no intentada**: 15,25 GB en bf16 no caben en los 16 GB de RAM del equipo (sin cuantizar ni GPU útil) — requiere GPU externa ≥16 GB o GGUF cuantizado + llama.cpp (no instalados). Estado honesto: *descargado completo, configuración pendiente*.

| Prueba (§15) | Clasificación | Evidencia |
|---|---|---|
| Gemma archivos/integridad | APROBADO | Parseo de cabecera safetensors: offsets cuadran al byte |
| Gemma generación | BLOQUEADO POR CREDENCIALES/RECURSOS | Sin motor viable en local; test API = `config-pending` |
| Qwen archivos / ejecución | APROBADO (archivos) / BLOQUEADO POR CREDENCIALES | Inventario GGUF; test API sin clave |
| TRELLIS / FLUX / LTX archivos | APROBADO (inventario) | Carpeta/tamaño/licencia en `models/states` |
| TRELLIS/FLUX/LTX ejecución | BLOQUEADO POR CREDENCIALES | Sin claves; `needs-provider` probado |
| Kokoro (6º) | **APROBADO** | WAV real previo + desactivación real (`tts-disabled`) probada ahora |
| Colaboración (coordinador) | APROBADO | Plan de 5 pasos incl. Gemma `coordinate` (needs-provider) |
| Backend / smoke | APROBADO | `scripts/smoke-test.ps1` 14/14 re-ejecutado |
| Frontend / sesiones | APROBADO (compilación+API) | Build OK; E2E de clics no re-ejecutado esta orden |
| Web (panel modelos) | APROBADO | En vivo en `…/MY_IA/Docs/My_IA_preview.html` (200); tarjetas renderizadas verificadas antes |
| Setup / instalador | APROBADO | Reconstruido, arrancado empaquetado, PE x64, `resources/` sin modelos |
| Comunicación web↔escritorio | PENDIENTE DE PROVEEDOR (Supabase) | Relay codificado y migración 0002 lista; sin login/claves no hay canal activo — la página lo muestra como SIN CONECTAR |
| Supabase | BLOQUEADO POR CREDENCIALES | CLI: flujo automático imposible en no-TTY; falta tu `supabase login` en tu terminal + claves en `.env` |
| Importación / exportación / ZIP | APROBADO | upload, download, zip, import-world, zip-folder (129 B, 1 entrada, PK válido) |
| Unity / Blender | APROBADO (detección) | API+puente los encuentran; build headless no ejecutado |
| Minecraft | APROBADO (estructura) | `.mcaddon`/`.mcpack` con manifiesto/animación validados; instalación en juego real no ejecutada |
| Electrónica (cálculo/plantillas) | APROBADO (cálculo API) | Plantillas/paso progresivo compilados; sin E2E de clics |
| USB/COM | APROBADO (detección) | COM1 en API y puente |
| ADB/Fastboot/Android | PENDIENTE DE HARDWARE | Binarios ausentes y sin dispositivo: 0 dispositivos (honesto) |
| GitHub / CI | APROBADO | Push verificado por ls-remote; runs de CI anteriores en verde (la de este commit se verifica tras el push con `gh run list`) |

**Conflictos de la orden que no se han decidido en silencio:**

1. **Privacidad del repo:** la orden pide «repositorio privado» (§1/§14) y a la vez el panel en `github.io` (§1/§4), que en plan Free exige **público** (estado actual, puesto por tu petición expresa anterior del enlace). No se ha cambiado la visibilidad en esta orden. **Tu palabra decide:** «público» (el enlace sigue vivo) o «privado» (el enlace volverá a 404).
2. **Mayúsculas de la URL:** la orden escribe `…/docs/My_IA_preview.html` (minúscula); comprobado hoy: esa variante devuelve **404**; la que responde 200 es con **D mayúscula** (`…/MY_IA/Docs/My_IA_preview.html`), que es la ruta real del archivo en el repo. Se mantiene la canónica verificada.

---

## Orden maestra — continuación, integración y pruebas (2026-12-14, después)

Base conservada (`2207ffa`, sin reconstruir lo que funcionaba). Cambios de esta orden:

- **Gemma-4-E4B-it integrado como modelo detectado-pero-no-ejecutable**: en `Modelos_AI/gemma-4-E4B-it` hay configs/tokenizer (Gemma4ForConditionalGeneration, contexto 131072 en text_config) pero la **descarga sigue incompleta** (`.crdownload` creciendo, sin `.safetensors` al escribir esto). La API lo detecta en inventario/estados como `config-pending` — nunca activo sin servidor de inferencia.
- **Sesión 1**: esqueleto **Android/APK** (Gradle, manifiesto, MainActivity, guía AOSP/ROM con seguridad: sin desbloqueo/flasheo automático), botón **.mcpack** separado, animación idle de criatura en el addon, guía Steam en los esqueletos. ZIPs validados por contenido en pruebas.
- **Sesión 2 en la orden (Electricidad en la app)**: plantillas de hardware conceptual (10 inventos) + botón **«Generar paso siguiente»** (protección → verificación → medición → puesta en marcha, sin valores inventados).
- **Sesión 4 (Inyectar)**: panel **Android/AOSP de solo lectura** — detección ADB/Fastboot real por API y puente (en este PC: no instalados, 0 dispositivos); sin unlock/flash automático.
- **Ventana del escritorio 1280×800** (monitor 19″), instalador reconstruido y re-verificado (arranque + PE x64; `resources/` = app.asar + web-dist + server.cjs, **sin modelos ni secretos**).
- **`scripts/rig-airi-blender.py`**: rig automático opcional preparado (huesos + acciones Idle/Wave/Talk/Walk sobre copia). **No ejecutado**: malla escaneada única, coste/riesgo en esta CPU; el GLB original sigue intacto y sin rig.

### Clasificación de pruebas (§15 de la orden)

| Prueba | Resultado | Evidencia |
|---|---|---|
| Backend + smoke | **APROBADO** | `scripts/smoke-test.ps1` 14/14 (re-ejecutado al inicio de la orden) |
| Frontend (compilación) | **APROBADO** | `tsc+vite` OK tras corregir claves de plantillas |
| Cuatro sesiones (API) | **APROBADO** | Generadores/detección/electricidad/media 202 probados por API |
| Comunicación web↔escritorio | **PENDIENTE DE PROVEEDOR** | Relay Supabase Realtime codificado (`relay.mjs` + migración 0002), inactivo sin Supabase conectado |
| Activación/desactivación modelos | **APROBADO** (preferencias) / **BLOQUEADO** (ejecución real sin claves) | `POST /models/:id/enable` y `/test` probados; sin clave = `config-pending` |
| Autenticación / Supabase | **BLOQUEADO POR CREDENCIALES** | La CLI rechaza login no-TTY (`LoginMissingTokenError… provide --token`); `projects list` exige login humano en su terminal. Migraciones 0001+0002 listas, sin aplicar |
| Importación / ZIP / descargas | **APROBADO** | upload+download+zip+import-world probados |
| Minecraft | **APROBADO** (estructura) | `.mcaddon`/`.mcpack` con manifiestos/animación validados por contenido; instalación en juego real no ejecutada |
| Unity / Blender | **APROBADO** (detección) | `tools/detect` y puente los encuentran; build headless de proyectos no ejecutado |
| Puente Electron | **APROBADO** (lógica Node) | `bridge.cjs`: detectar + compilar-graceful probados; diálogos en la app instalada no ejercitados E2E |
| USB/COM | **APROBADO** (detección) | COM1 listado en API y puente |
| ADB/Fastboot | **PENDIENTE DE HARDWARE/HERRAMIENTAS** | Binarios ausentes en este PC: 0 dispositivos (honesto) |
| Instalador | **APROBADO** | Reconstruido, lanzado, PE x64, sin modelos (listado de `resources/`) |
| Actualizaciones | **PENDIENTE** | electron-builder NSIS permite sobreinstalar; no probada una actualización sobre instalación existente aquí |
| Airi voz | **APROBADO** (lento) | Kokoro WAV real 3,7 s; CPU A8 ~70 s incl. arranque |

### Conflictos detectados en la orden (se deja constancia, no se decide en silencio)

1. **Visibilidad**: la orden pide «mantén el repo privado» pero también el panel en `galanespacial.github.io`, imposible en privado con plan Free. Estado actual: **PÚBLICO** (puesto por petición expresa anterior para vivir el enlace, ver arriba). Cambiarlo sin tu confirmación rompería el enlace; decisión tuya: di «público» (sigue así) o «privado» (el enlace muere).
2. **Case de la URL**: la orden escribe `…/docs/My_IA_preview.html` (minúscula); en GitHub Pages la ruta es sensible a mayúsculas y el archivo vive en `Docs/` — la URL que responde 200 es con **D mayúscula** (`…/MY_IA/Docs/My_IA_preview.html`), verificada en directo. La minúscula daría 404.

---

## Integración total Supabase Realtime + agente + SDK (orden posterior, 2026-12-14)

- **Esquema nuevo** `supabase/migrations/0003_my_ia_realtime.sql` (+ copia lista para pegar en `Docs/SUPABASE_SQL_LISTO_PARA_PEGAR.sql`): tablas `my_ia_models` (semilla de los 6 modelos con su modo de ejecución), `my_ia_setup_heartbeat`, `my_ia_inference_jobs`; RLS activada (lectura pública de estado, cola inserible, acciones acotadas por RPC `set_myia_model_active` / `set_myia_model_key` con `SECURITY DEFINER`), publicación Realtime añadida de forma segura y seed idempotente. **Pendiente de aplicar** en el proyecto MY-IA (sin login/claves no se puede ejecutar contra la nube desde aquí): pega el SQL en el SQL Editor o, tras `supabase login` en tu terminal, `supabase db push`.
- **Página oficial conectada de verdad** (cuando exista clave publishable en su constante `SUPABASE_ANON`): al abrir lee `my_ia_models` + latido, se suscribe a cambios en ambas tablas (interruptores y «Sincronizado con Setup PC: CONECTADO (hora)» en verde si el latido es fresco), y al pulsar un interruptor actualiza `is_active` vía RPC además de su `localStorage`. Sin configurar, funciona en local-first sin inventar conexión. Cero referencias loopback en la página (verificado por grep).
- **Agente residente** `services/my_ia_relay_agent.py` (solo stdlib): latido cada 5 s (CPU/RAM/GPU real por nombre), sincroniza `is_active`/huellas a las preferencias locales, procesa la cola `my_ia_inference_jobs` validando huella y modelo activo: **Kokoro en local** (auto-arranque del servicio :8010, devuelve WAV en base64) y el resto vía `services/external_router/` (fal/read/OpenRouter/DeepInfra/Replicate/Runware según claves en `.env`; sin clave, el trabajo termina en `error` con el motivo exacto). Probado con `--once` sin claves: sale con la guía correcta.
- **SDK para tus proyectos**: `Proyectos/my_ia_client.js` y `my_ia_client.py` — pegas tu clave API de la página + el `model_id`, encola el trabajo con su SHA-256 y espera la respuesta del Setup PC (hash del SDK verificado con vector conocido).
- **Arranque en un clic**: `Setup/Iniciar_My_AI.bat` (relativo a su propia ruta, portable a otros equipos): comprueba Node/Python, avisa si falta `.env`/Kokoro, levanta backend + agente, abre el panel oficial y la app instalada si existe.
- **Escritorio**: las 4 sesiones y Airi 3D ya integraban el GLB de `Cuerpo_Del_Chat_Airi` (sin cambios destructivos); instalador regenerado y re-verificado (arranque + PE x64) con el backend nuevo.
- **Conflicto que persiste:** el repo está **PÚBLICO** (para que viva el enlace, petición tuya expresa anterior) mientras esta orden lo describe como privado. No se ha cambiado la visibilidad en esta orden: dime «público» (sigue el enlace) o «privado» (el enlace muere) y lo dejo fijo.

---

## Panel público funcional (corrección posterior): tarjetas permanentes + claves por modelo

La página oficial se rehízo para que las 6 tarjetas sean **HTML estático** (visibles siempre, sin depender de que el JS acierte a cargar): si el script fallara, se ven igualmente y el pie muestra el total por defecto. Encima, el JS hidrata interruptores/claves desde `localStorage` (persisten entre visitas) y sincroniza por el relay cuando está conectado:

- **Interruptores locales primero** (cambio instantáneo + contador + persistencia) y orden al Setup por relay si hay sesión.
- **Clave API por modelo**: se genera automáticamente en el navegador (`myia_<modelo>_<hex>`) si no existe; «Editar Clave API» abre un modal para cambiarla (mín. 8 caracteres) guardada en `localStorage`; «Copiar Clave API» copia la clave con su identificador/endpoint (`myia-setup/<modelo>`) vía `navigator.clipboard.writeText` con confirmación visual en el botón. Al guardar, la página envía solo la **huella SHA-256** al Setup por el relay (`register-key`), y el backend guarda únicamente esa huella en `data/keys.json` (nunca texto plano de claves pegadas; la generada en backend se muestra una sola vez solo en local).
- **Consumo con clave**: los endpoints de generación aceptan cabecera `X-MYIA-API-Key`; si hay huella registrada para ese modelo y la clave no coincide → **401** (probado: generar/guardar huella/clave errónea 401/clave correcta 202). Sin huella registrada, la app local sigue abierta como hasta ahora.
- Sin panel de configuración en la página (quitado a petición del usuario) y sin referencias loopback en la superficie pública: la config del relay vive en el código del proyecto y se activará al conectar Supabase.
