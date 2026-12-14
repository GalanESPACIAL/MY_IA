# MY_IA — Plataforma privada de inteligencia artificial

Web + escritorio Windows x64 con 4 sesiones y **Airi** como asistente principal.
Sin depender de ChatGPT: los modelos son los tuyos (Qwen3-Coder-Next, FLUX.1-schnell, LTX-2.3, TRELLIS.2, Kokoro-82M en `Modelos_AI\`), ejecutados en un servidor de inferencia externo que configuras por `.env` — **nunca dentro del instalador**. En este PC (GT 730, 16 GB) solo Kokoro puede correr local en CPU; el resto se conecta por red (ver `Docs/01` y `Docs/05`).

## Las 4 sesiones
1. **Construcción y Programación** — videojuegos/apps (Unity 6/Web), controles y 1–4 jugadores, personaje 3D vía TRELLIS, complementos Minecraft Bedrock `.mcaddon` reales, informe de requisitos.
2. **Imágenes y Vídeos** — biblioteca, editor de imagen (canvas), reproductor, línea de tiempo con subtítulos `.srt`, generación FLUX/LTX si hay endpoint.
3. **Electricidad e Inventos** — plano por piezas numeradas en cuadrícula, zoom, PNG alta resolución, ZIP con lista de materiales y memoria técnica. Nunca inventa valores eléctricos.
4. **Inyectar Código** — detección de Unity/Blender/VS/PlatformIO/arduino-cli y puertos COM, Web Serial, generador de sketches Arduino/ESP32, compilación por puente con confirmación.

**Airi**: cuerpo 3D diferido (GLB actual = malla estática sin rig, verificada), retrato fallback, voz femenina (Kokoro local o fallback del navegador etiquetado), bienvenida editable en Ajustes:
«¡Oh, mi gran señor todopoderoso, creador de toda la programación de la Dark Web! Espero su mensaje, mi sabio señor».

## Ejecutar (desarrollo)
```powershell
cd D:\My_AI
npm install
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1   # API :8000 + Web :5173
```
O por separado: `npm run dev:api` y `npm run dev:web`. Prueba: `http://127.0.0.1:8000/api/health`.

## Instalador
```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-installer.ps1
# Resultado: D:\My_AI\Setup\MY_IA_Setup.exe
```
El instalador muestra bienvenida/términos/ubicación/progreso/finalización, crea accesos si autorizas, y **no incluye modelos ni secretos**. Datos de usuario en `Documentos\My_AI`. Actualizar = ejecutar el nuevo instalador sobre el anterior (no borra proyectos ni config).

## Puesta en marcha (Docs/)
1. `Docs/01_INSPECCION_Y_INVENTARIO.md` — tu PC real y los modelos (437 GB de Qwen, etc.).
2. `Docs/02_ARQUITECTURA.md` · `Docs/03_SUPABASE.md` (rellena `.env`) · `Docs/04_GITHUB.md` (repo privado MY_IA; falta `gh`) · `Docs/05_MODELOS_E_INFERENCIA.md` · `Docs/06_AIRI.md`.

## Estado honesto
✅ Verificado ejecutando (smoke tests reales): API (`/api/health`, chat con bienvenida), cálculo eléctrico exacto y rechazo sin valores inventados, detección Unity/Blender/COM1, proyecto creado en `Proyectos\`, `.mcaddon` ZIP válido, inventario de modelos. Web compilada (`npm run build:web` ✓). **Instalador real y probado**: `Setup\MY_IA_Setup.exe` (135,5 MB; la app empaquetada arrancó y sirvió API+web+Airi en :8000). Vista previa estática creada en `Docs\My_IA_preview.html` para la URL `https://galanespacial.github.io/My_IA/Docs/My_IA_preview.html` — **aún 404**: se publica subiendo el repo y activando Pages desde la raíz (ver `Docs/04_GITHUB.md`). Git local iniciado con 44 archivos staged (modelos/.env/.exe fuera); falta tu identidad Git para el primer commit.
⏳ Pendiente de tus credenciales/servidor (preparado, no fingido): repo GitHub `galanespacial/MY_IA` (instalar `gh` + login + push + Pages), Supabase MY-IA (`.env` + migración), inferencia GPU (`LLM/Image/Video/3D_API_URL`), Kokoro local (venv Python 3.12), GLB de Airi rigged con animaciones para gestos con huesos, PlatformIO/arduino-cli en la Sesión 4.
