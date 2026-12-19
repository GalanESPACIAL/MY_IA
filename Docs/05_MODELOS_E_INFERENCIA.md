# MY_IA — 05 Modelos e inferencia: decisión automática (2026-12-14)

Tu GT 730 (4 GB, Kepler) no ejecuta ninguno de los modelos grandes. **Decisión tomada por mí, sin contratar nada** (cero pagos, cero cuentas creadas por el agente): MY_IA lleva adaptadores para los proveedores elegidos y elige solo el primero que tenga clave en `.env`, con cadena de reserva si falla. Tú no configuras nada por sesión: las 4 sesiones usan el mismo registro (`services/api/src/providers.mjs`), visible sin secretos en Ajustes y en `GET /api/providers`.

Inventario y licencias de tus archivos locales: `01_INSPECCION_Y_INVENTARIO.md` (Qwen 437,6 GB en 6 cuantizaciones, LTX 145,3 GB, FLUX 53,9 GB, TRELLIS 15,1 GB, Kokoro 0,34 GB).

## LLM · Qwen3-Coder-Next (agentes de programación y Airi)

| Orden | Proveedor | Precio verificado (2026-12) | Modelo/endpoint |
|---|---|---|---|
| 1 | **Servidor propio** (`LLM_BASE_URL`) | $0 marginal | Tus GGUF exactos (Q4_K_M 45 GB) con llama.cpp/vLLM en GPU alquilada/propia |
| 2 | **OpenRouter** (Parasail) | **$0.12 / $0.80 por 1M** in/out, 262K ctx | `https://openrouter.ai/api/v1`, `qwen/qwen3-coder-next` |
| 3 | DeepInfra | ~$0.23/$1.00 (estimaciones públicas) | `https://api.deepinfra.com/v1/openai` |
| 4 | Together AI | $0.50/$1.20 | `Qwen/Qwen3-Coder-Next-FP8` — consta **deprecado desde 2026-05-14**; queda como reserva |

Por qué OpenRouter primero entre los alojados: es el más barato verificado para *este* modelo exacto, endpoint OpenAI-compatible y 100% uptime (3 días) en su página. Self-host de referencia sin contratar: 1×A100 80GB ≈ $0.33/h en RunPod (solo si lo autorizas algún día).

## Imagen · FLUX.1-schnell / Vídeo · LTX-2.3 / 3D · TRELLIS.2

**Primario: fal.ai con una sola `FAL_KEY`** — es el único proveedor verificado que aloja los tres modelos exactos con API síncrona simple (`POST https://fal.run/<modelo>`, `Authorization: Key …`):

| Modelo | Endpoint fal | Precio |
|---|---|---|
| FLUX.1 schnell | `fal-ai/flux/schnell` | $0.003/MP |
| LTX-2.3 t2v | `fal-ai/ltx-2.3/text-to-video` (duración 6/8/10 s, 1080p, audio) | ~$0.06-0.08/s publicado |
| TRELLIS.2 img→3D | `fal-ai/trellis-2` (`image_url`, 512/1024/1536) | $0.25 / $0.30 / $0.35 |

Reservas automáticas si están configuradas: imagen → DeepInfra (`black-forest-labs/FLUX-1-schnell`, la más barata: ~$0.0005/paso ≈ $0.002/imagen 4 pasos) y Replicate (`black-forest-labs/flux-schnell`, $0.003/imagen); vídeo → Replicate `lightricks/ltx-2-fast` ($0.04/s 1080p); 3D → Runware `microsoft:trellis-2@4b` (~$0.02–0.05 en sus ejemplos, 10× menos que fal: si generas mucho 3D, regístralo también). Y siempre primero tu URL propia (`IMAGE_API_URL`/`VIDEO_API_URL`/`THREE_D_API_URL`), que es como se conectarían tus pesos descargados en un servidor GPU tuyo (RunPod/Modal con los GGUF/safetensors de `Modelos_AI`). El contrato del endpoint 3D recibe `{prompt,imageUrl,referenceImages,params}` y devuelve `{url}` o GLB binario. `params.operation` distingue `image-to-3d` de `text-to-3d`; el runtime propio recibe hasta cuatro referencias, mientras los adaptadores TRELLIS externos solo usan la primera. El campo `prompt` incorpora la instrucción del usuario y guía de reconstrucción; un runtime debe implementar ese contrato para aprovechar texto y múltiples referencias.

TRELLIS.2 necesita **imagen inicial** (URL pública): se genera con FLUX en la Sesión 2 o se pega una URL en la Sesión 1. Sin imagen/clave, la tarea queda `needs-provider`/`failed` con el motivo — nunca se simula un GLB.

## Voz · Kokoro-82M local (automática)

Sin clave ni pago: **kokoro-onnx en CPU** con Python 3.12 aislado vía `uv` (tu Python 3.15 queda intacto; kokoro-onnx exige <3.14). Voz ES femenina `ef_dora` (G2P español con espeak incluido en el paquete). MY_IA **auto-arranca** el servicio de voz local (puerto interno solo de esta máquina) en la primera frase si el venv/modelos están en `services/tts-kokoro` (`.venv` + `models\*.onnx`); si no, la web usa voz femenina del navegador y lo etiqueta. Instalación reproducible: `scripts\enable-kokoro.ps1`.

## Cuotas y seguridad

- `MAX_TASKS_PER_DAY`, timeouts por proveedor y cadena de reserva están en el backend; cada tarea guarda proveedor usado.
- Nada se contrata solo: crear cuentas/claves (OpenRouter y fal.ai tienen alta gratuita; se paga por uso) es tu paso cuando quieras activarlas, pegando la clave **solo en tu `.env`** (nunca en el chat). Mientras no haya claves, Airi responde con su motor local etiquetado y los generadores deterministicos reales (Minecraft, esqueletos, planos, sketches).

## Coordinación por sesión: alcance real

`services/api/src/orchestrator.mjs` crea un plan por intención, sesión, imagen adjunta y estado real del registro de modelos. El chat muestra el coordinador, los especialistas pertinentes y qué proveedor o runtime falta; los saludos no despiertan modelos. Un estado `available` significa que hay un proveedor configurado, no que todos los especialistas hayan ejecutado trabajo en paralelo.

- Las rutas con ejecutor real conservan sus tareas y estados: generación 3D por proveedor/Blender, creación de paquetes Bedrock, y los endpoints de imagen/vídeo y herramientas locales. No se crean tareas `queued` para modelos sin ejecutor.
- El progreso de tareas activas aparece en el chat de cualquier sesión y en la cola global. Los adjuntos de imagen se muestran en la conversación; solo los flujos compatibles de imagen→3D pueden procesarlos como entrada visual. El chat LLM de texto no recibe píxeles por sí solo.
- MICRA se ofrece como taller general y comparte el enrutamiento, pero este repositorio no contiene una especificación ni un motor MICRA dedicado. No se atribuyen herramientas especializadas que no existan.
- Los modelos de `Modelos_AI` que solo están en disco no se consideran ejecutables hasta que tengan un runtime compatible. TRELLIS/Hunyuan requieren que el endpoint/runtime responda; Blender es un generador procedural local y no equivale a reconstrucción generativa fotorrealista.

Fuentes consultadas 2026-12-14: páginas de modelo/precio de OpenRouter, Together, DeepInfra, fal.ai (docs de flux/schnell, ltx-2.3 y trellis-2), Replicate (flux-schnell, ltx-2-fast), Runware (TRELLIS.2), comparativas de precios de diciembre 2026 y PyPI/docs de kokoro-onnx.
