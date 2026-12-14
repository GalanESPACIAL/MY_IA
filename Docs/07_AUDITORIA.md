# MY_IA — 07 Auditoría completa (2026-12-14)

Método: evidencia en vivo (comandos, smoke test `scripts/smoke-test.ps1` = **14/14 PASS**, API de GitHub, inventario de disco). Los valores de secretos nunca se muestran (solo presente/vacío).

## Lo que TIENE y está probado

| Pieza | Evidencia |
|---|---|
| Repo GitHub | `GalanESPACIAL/MY_IA` **PRIVATE**, rama `main`, HEAD `0a260f0` = local (ls-remote). 46 archivos versionados, único binario >500 KB: foto de referencia de Airi (2,15 MB, para la preview). `GALAX-PC-REPAIR` intacto (último push 2026-12-11, no tocado). |
| Higiene de secretos | `git grep sbp_` en versionados: **0 coincidencias**. `.gitignore` verificado con `git check-ignore`: excluye `.env`, `Modelos_AI/`, `Setup/*.exe`, `tools/`, GLB y `node_modules`. |
| Backend (Node/Express :8000) | Smoke 14/14: health, providers, chat/bienvenida, cálculo eléctrico exacto + rechazo sin valores inventados, sketch Arduino, `.mcaddon` (ZIP válido con BP/RP+manifiestos), esqueleto Unity, detección Unity/Blender/COM1, inventario de 5 modelos, upload+download+ZIP, media=202 `needs-provider` honesto. |
| Frontend (React/Vite) | Compila (tsc+vite ✓). 4 sesiones + Chat My_IA siempre visible con el cuerpo 3D de Airi (desde `Cuerpo_Del_Chat_Airi`, dist: GLB 108,31 MB + póster 2,15 MB). |
| Escritorio + instalador | `Setup\MY_IA_Setup.exe` 135,5 MB; `MY_IA.exe` payload **x64** (PE AMD64 verificado; el stub NSIS es x86 estándar). App empaquetada lanzada: API+web+Airi sirvieron en :8000. |
| Modelos (auditoría local) | 5 carpetas, 650+ GB: Qwen GGUF 437,6 GB · LTX-2.3 145,3 GB · FLUX 53,9 GB · TRELLIS 15,1 GB · Kokoro 0,34 GB. Duplicidades detectadas (~350 GB recuperables solo con tu autorización para borrar copias). |
| Herramientas del PC | Unity 6000.6.12f1 ✓ · Blender 5.3 ✓ (detectadas por la API) · VS 2026 · Node 26 · Python 3.15 · Git · **gh 2.107 y Supabase CLI 3.6.0 en `tools/`** (checksums verificados). |
| Docs | 01 inspección · 02 arquitectura · 03 Supabase · 04 GitHub · 05 modelos/proveedores · 06 Airi · 07 esta auditoría · preview estática `My_IA_preview.html`. |

## Lo que FALTA — bloqueado por acción tuya (credencial/acceso)

| Falta | Por qué | Cómo se desbloquea |
|---|---|---|
| Supabase: login, link y `db push` | Sin login la CLI se niega («This needs a Supabase account… run supabase login in their own terminal»). No hay `supabase/config.toml`, ni tablas/RLS aplicadas (migración `0001_init.sql` lista). `.env` solo tiene `SUPABASE_URL` (la de tu captura). | Tu terminal: `tools\supabase-cli\supabase.exe login` (igual que gh) + copiar anon/service keys de Settings→API a `.env`. Después yo enlazo `uepuuytavvbcxmbqvvxq` y subo la migración. |
| Generación IA en vivo (LLM/imagen/vídeo/3D) | Adaptadores automáticos implementados y probados en vacío; **ninguna clave** en `.env` (OpenRouter/FAL/etc. vacías). | Alta gratuita tuya en fal.ai/OpenRouter y pegar la clave **solo en tu `.env`**. Sin pagos hasta generar. |
| Voz Kokoro local | Venv/modelos ONNX **no instalados** (solo Python 3.15, incompatible). Script listo: `scripts/enable-kokoro.ps1`. | Ejecutar el script (descarga ~350 MB) o decirme «ejecuta Kokoro». Hasta entonces: voz femenina del navegador, etiquetada. |
| Link de la vista previa | Tu elección: repo **privado sin Pages** (x2). En plan Free privado = 404 siempre (verificado hoy). | Solo si cambias a público + Pages (decisión tuya, reversible no: el código ya está auditado sin secretos). La preview oficial vive en https://galanespacial.github.io/My_IA/Docs/My_IA_preview.html (repo público + Pages, actualizado tras la auditoría). |

## Lo que FALTA — pendiente de implementar/probar (sin credenciales de por medio)

1. **Airi sin rig**: tu GLB es malla estática (0 skins/clips). Gestos = cuerpo entero; animaciones con huesos requieren un GLB rigged nuevo.
2. **Puente Electron sin E2E real**: IPC (detectar/lanzar Unity-Blender/compilar) está codificado; solo se probó el arranque empaquetado, no los diálogos ni la compilación en la app instalada.
3. **PlatformIO/arduino-cli no instalados**: la Sesión 4 detecta su ausencia; compilar/flashear de verdad requiere instalarlos (tu autorización) y probar con una placa.
4. **Media**: editor/canvas/pistas/SRT/ZIP codificados y compilados, sin test E2E en navegador; render final a MP4 con efectos/upscale real de vídeo = requiere proveedor (exporta assets+subs+audio). Motion Tracking y suavizado están desactivados y etiquetados.
5. **Electricidad**: cálculo probado por API; la exportación SVG/PNG/DXF está codificada (compila) sin E2E de navegador. El DXF es contorno de piezas (CNC básico), no un CAM completo.
6. **Unity/Blender headless**: se detectan y el esqueleto trae guía; no hay pipeline automático de build de Unity desde MY_IA (el `.mcaddon` sí se genera entero; no se ha probado instalándolo en Minecraft).
7. **Suite de tests formal**: no existe; hay smoke reproducible (`scripts/smoke-test.ps1`, 14 checks). Recomendado: CI en GitHub (Actions) ejecutándolo en cada push.
8. **Supabase Edge Functions**: no implementadas (backend Node en su lugar; no son necesarias para el MVP).

## Riesgos y notas

- **Binarios que desaparecen de `node_modules`** en este PC (tsc/esbuild/electron/app-builder): las builds se resolvieron reinstalando + usando la caché de npx; `scripts/build-installer.ps1` ya refleja ese método. Vigilar si reaparece (posible antivirus).
- **Python 3.15** del sistema: incompatible con torch/kokoro-onnx (<3.14); por eso Kokoro va aislado con uv+3.12.
- **GT 730 (4 GB, driver 2018)**: no ejecuta los modelos grandes; la arquitectura externa es obligada, no opcional.
- **Instalador sin firmar**: Windows SmartScreen puede advertir al instalar (normal en instaladores personales sin certificado).
- **Restos de prueba**: `Proyectos\smoke-myia-60b9389c` (proyecto del smoke) y carpeta vacía `Dosc\` heredada; borrables cuando quieras.
- **Carpeta `Modelos_AI` intacta**: nunca modificada ni versionada (650+ GB fuera de git e instalador, como se pidió).

## Mapa rápido (pedido original → estado)

Web ✓ · Escritorio x64 ✓ · Puente local ✓ (sin E2E) · 4 sesiones ✓ · Airi 3D ✓ (sin rig) · Voz ~ (navegador; Kokoro pendiente) · Agentes ✓ código / ✗ en vivo sin claves · Modelos: inventario ✓, ejecución externa lista, en vivo ✗ · Supabase: esquema ✓, conexión ✗ (login tuyo) · GitHub ✓ privado+push (Pages ✗ por elección) · Juegos/apps ✓ esqueletos · Minecraft ✓ .mcaddon · Imagen/vídeo: editor ✓, generación ✗ claves · Planos ✓ · Dispositivos: código+detalles ✓, flash ✗ herramientas · Proyectos/descargas/ZIP ✓ · Instalador ✓ probado.

---

## Actualización post-auditoría — Orden final de ingeniería (2026-12-14, después)

Informe completo en **`08_FINALIZACION.md`**. Cambios sobre esta auditoría:

- **Panel Modelos IA** (pestaña nueva): estados reales por modelo, **Probar conexión** (sin clave = `config-pending` honesto, con latency/error guardados), **Activar/Desactivar** (no interrumpe tareas en curso; sin nuevos trabajos al desactivar), formulario seguro de claves → solo al `.env` local del backend, nunca de vuelta a la interfaz.
- **Coordinador**: un videojuego con personaje 3D e imágenes genera el plan enlazado Qwen→TRELLIS→FLUX con prioridades P1–P3 (probado: 4 pasos); tareas con Cancelar/Reintentar probados.
- **Kokoro instalado y probado**: venv Python 3.12 (uv) + kokoro-onnx int8 en CPU; WAV real generado vía API con auto-arranque (lento en A8: ~70 s incl. arranque para una frase corta).
- **Webhook GitHub** preparado (`POST /api/github/webhook`, HMAC con secreto; hoy 503 sin secreto y sin URL pública — CI es la automatización activa).
- **CI**: `.github/workflows/ci.yml` (build web + smoke en modo CI).
- **Importar mundo Minecraft** sobre copia (probado) y guía Steam en el esqueleto.
- **Supabase sigue BLOQUEADO por login**: la CLI rechaza el flujo automático en entornos no interactivos (evidencia en 08). Nada aplicado aún en la nube.
- Instalador reconstruido y re-verificado (arranque + PE x64) con todo lo anterior.
