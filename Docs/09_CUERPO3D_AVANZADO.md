# MY_IA · Cuerpo 3D avanzado — auditoría, coordinación y comparación

Fecha de auditoría en vivo: 15/12/2026 (API local, `GET /api/health`, `GET /api/models/states`, `POST /api/models/:id/test` por modelo).

## Los diez modelos: capacidad real comprobada

| # | Modelo | Tipo / ejecución | Capacidades en MY_IA hoy | Prueba real |
|---|--------|------------------|--------------------------|-------------|
| 1 | Gemma-4-E4B-it | LLM multimodal, motor externo | Coordinación/razonamiento (tarea `coordinate` en planes) | `config-pending`: sin motor/proveedor viable en esta GPU/RAM |
| 2 | Qwen3-Coder-Next | LLM texto/código (OpenRouter/custom/…) | Instrucciones del chat y código cuando haya clave | `config-pending`: sin clave en `.env` |
| 3 | FLUX.1-schnell | Imagen (fal/…) | Imagen de referencia fusionada previa a TRELLIS si hay clave | `config-pending`: sin clave |
| 4 | LTX-2.3 | Vídeo (fal/…) | Vídeo/escenas (fuera del pipeline 3D) | `config-pending`: sin clave |
| 5 | TRELLIS.2-4B | **Geometría 3D IA imagen→GLB** (fal/Runware/custom propio) | Escultura desde imagen cuando hay clave **e imagen**; se verificó que el candidato remoto se registra al presentar clave (proceso temporal, sin persistirla) | `config-pending` sin clave; pesos locales en disco **no ejecutables** aquí (sin código de inferencia, GPU insuficiente) |
| 6 | Kokoro-82M | TTS local CPU (onnx int8) | Voz de Airi | ✅ **Activo** (`tts.available=true`, WAV real generado) |
| 7 | Anime Desire Illustrious v3 | Checkpoint SDXL completo (6,49 GB, 2516 tensores verificados) | Base local para imágenes anime | Registrado; sin motor SDXL local (ComfyUI/diffusers) |
| 8 | Tifa Lockhart XL (LoRA Pony) | LoRA SDXL/Pony (199 MB, claves `lora_*`) | Complemento de personaje para SDXL/Pony | Registrado; necesita checkpoint + motor |
| 9 | D.Va SDXL (LoRA) | LoRA SDXL (199 MB) | Ídem | Registrado; necesita checkpoint + motor |
| 10 | Chun-Li SDXL (LoRA) | LoRA SDXL (199 MB) | Ídem | Registrado; necesita checkpoint + motor |

Claves API: todas las de proveedor están **vacías** en `.env` (verificado por presencia, nunca por valor). Supabase: solo URL; relay apagado. Por eso ningún modelo externo ejecuta hoy una generación real.

## Coordinador (solo sesión build, `build3dFromChat`)
- Detecta intención crear/editar/animar; si es sencilla usa **un** especialista; si hay fusión, crea tarea `coordinate` + pasos hijas (`analisis-referencias` → `geometria` → `materiales-rig-export`) visibles en la cola 📋, con recuperación: TRELLIS→Blender si falla, y **un reintento** de Blender.
- Orden de geometría: 1) TRELLIS remoto si hay candidato **e imagen** (fusión: primero FLUX genera la referencia fusionada si hay clave); 2) Blender local headless (`scripts/gen3d_blender.py`); 3) error honesto si falta todo.
- Edición: aplica sobre el último modelo **o la versión elegida** (`baseTaskId`), conservando cambios anteriores. Versiones recuperables desde el selector del visor.

## Motor local Blender (sustituto honesto sin clave)
Geometría procedural real (gato, humanoide con rig de 13 articulaciones y skin por pieza, criatura, estructura, trajes Chun-Li/D.Va por palabras clave), materiales PBR con relieve procedural, subdivisión orgánica, animación Wave/Walk por poses de huesos, exportación GLB/BLEND/OBJ/FBX verificada. **No** esculpe desde la foto: usa tu texto + colores dominantes de las referencias.

## Comparación objetiva
| Función | Meshy AI | Blender | Sloyd AI | MY_IA Cuerpo 3D hoy |
|---|---|---|---|---|
| Texto/imagen→3D IA | ✅ escalado, fotorrealista | ❌ manual | Paramerétrico por plantilla | ⚠️ TRELLIS cableado, sin clave; local procedural |
| Fusión de referencias | Parcial | Manual | Plantillas | ✅ por chat (paleta/rasgos local; IA completa con claves) |
| Rig/automático | ✅ add-ons | Manual experto | Plantillas rigged | ✅ humanoide (13 joints) local |
| Animación básica | ✅ | ✅ completo | Básica | ✅ Wave/Walk procedural |
| Edición por lenguaje | ✅ | ❌ | Parcial | ✅ continua con versiones |
| Export formats | GLB/FBX… | Todo | Limitado | ✅ GLB/BLEND/OBJ/FBX en ZIP |
| Coste/offline | Pago por créditos | Gratis local | Suscripción | ✅ Gratis local en tu PC |

## Limitaciones pendientes (no ocultas)
1. Fotorrealismo desde imagen = TRELLIS con `FAL_KEY`/`RUNWARE_API_KEY` (o `THREE_D_API_URL` propio).
2. Checkpoint/LoRAs SDXL sin motor local (ComfyUI sin instalar; no se descargó por tu regla de no descargar GB sin autorización).
3. Visión de Gemma/Qwen: sin proveedor configurado que exponga imágenes al coordinador; el análisis local usa color dominante por imagen.
4. Animación local limitada a ciclos procedurales (caminar/saludar) sobre rig humanoide.

## Pruebas realizadas (evidencia en la entrega)
Gato por chat (dev + paquete, captura), humano completo, conversión desde imagen (D.Va/Chun-Li de ejemplo), multi-imagen y fusión de 3 referencias (materiales por referencia en el GLB), personaje original fusionado, edición de color conservando cambios, rig (skins=1, 13 joints), animación (`animations=Wave`), visor + LIMPIAR (clic real, vuelve el cubo), BLEND reabierto en Blender (28 objetos), ZIP con 6 entradas, smoke 14/14 en el resto de sesiones, y candidato remoto TRELLIS detectado con clave temporal de proceso (descartada, nunca escrita a disco).

## Exportación para videojuegos (investigación, sin humo)
- **Unity 6** (ya detectado en este PC): construye Windows x86_64 con un clic (*Build Settings → PC, Mac & Linux Standalone → x86_64*). La versión 32 bits clásica de Unity quedó en desuso en Unity 6 (solo x86_64). Para Steam: mismo build x86_64 + Steamworks SDK (steam_appid, overlay) y subida a SteamPipe/steamcmd — **no implementado aquí** hasta tener proyecto Unity real que construir; no se anuncia como funcional sin probarlo.
- **Godot 4**: exporta Windows Desktop x86_64 (y arm64) con templates oficiales gratuitas; viable como segundo motor ligero. Tampoco conectado todavía a un proyecto concreto.
- **MY_IA Setup (Electron)**: el instalador de la app es x64 (NSIS); es el instalador de MY_IA, no el de un juego.
- **Minecraft Bedrock**: paquete `.mcaddon/.mcpack` real desde Cuerpo 3D y desde la sesión Cuerpo Minecraft (BP+RP validados, textura desde los colores del personaje/GI de la malla simplificada a geometría Bedrock — la malla GLB completa no entra directa en Bedrock, limitación del formato).
