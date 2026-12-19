# MY_IA · Cuerpo 3D avanzado — auditoría, coordinación y comparación

Fecha de auditoría en vivo: 19/12/2026 (API local, `GET /api/health`, `GET /api/models/states` y comprobaciones de runtime).

## Estado actual de ejecución

Los pesos locales están presentes, pero las pruebas de esta máquina no detectan PyTorch, Diffusers, Transformers, `hy3dshape` ni el runtime TRELLIS. La GPU disponible es una NVIDIA GeForce GT 730 con 4 GB. Por ello, no se puede seleccionar honestamente un motor 3D local ni comparar calidad de salida. La sesión no debe llamar esto una generación IA terminada.

La ruta «Automático» solo usa un endpoint 3D propio si está configurado. TRELLIS/Hunyuan requieren selección explícita; TRELLIS necesita imagen y un proveedor, y Hunyuan envía la imagen al Space externo. Ninguna ruta cae a Blender para inventar un personaje. Sin motor utilizable, el chat devuelve `failed`/`needs-provider` y conserva cualquier versión anterior.

La prueba en vivo de Hunyuan3D-2.1 confirmó que el Space remoto exige 13 entradas Gradio; se corrigió el estado omitido. Después, el Space rechazó la solicitud porque estimó 270 s de GPU y excedía el límite gratuito, indicando Hugging Face PRO. No se pagó ni se produjo un GLB. La imagen de prueba sí se envió al Space externo. No hay un endpoint de visión configurado para producir un análisis semántico estructurado.

`Modelos_AI` contiene 11 carpetas, 251 archivos y aproximadamente 687,61 GB. Se inspeccionaron los archivos recursivamente; el inventario más relevante para esta sesión es:

| Carpeta | Archivos | Tamaño | Uso potencial / situación |
|---|---:|---:|---|
| `microsoftTRELLIS.2-4B` | 22 | 15,12 GB | Encoder/decoder de forma y textura, checkpoints img→shape/imgshape→texture; imagen→malla PBR/GLB. Linux, CUDA y ≥24 GB VRAM exigidos por su README. |
| `Hunyuan3D-2.1` | 26 | 13,28 GB | DiT de forma y pesos PaintPBR. La demo necesita `hy3dshape` y `hy3dpaint`; esos módulos no están instalados aquí. El demo local usa imagen aunque el proyecto también documenta text→3D. |
| `black-forest-labsFLUX.1-schnell` | 28 | 53,87 GB | Checkpoint de imagen, encoders, tokenizadores y VAE; runtime de difusión ausente, sin creación de mapas UV. |
| `anime-desire-illustrious` | 13 | 6,49 GB | Checkpoint SDXL/Illustrious e imágenes de ejemplo; runtime SDXL ausente. |
| `gemma-4-E4B-it` | 9 | 14,92 GB | Pesos, tokenizer y configuración de LLM/visión; runtime de inferencia ausente. |
| `QwenQwen3-Coder-Next-GGUF` | 29 | 437,64 GB | Varias cuantizaciones GGUF; runtime llama.cpp/vLLM no configurado. |
| `LTX-2.3` | 11 | 145,29 GB | Modelos de vídeo, LoRAs y upscalers; no participan en la malla 3D. |
| `hexgradKokoro-82M` | 72 | 0,34 GB | Recursos de voz; disponible para TTS, no para geometría. |
| `AI-Por_nworks-characters-tifa-lockhart-pony` | 9 | 0,21 GB | LoRA SDXL/Pony y muestras; requiere runtime SDXL. |
| `po3_2works-characters-dva-from-overwatch-sdxl` | 12 | 0,20 GB | LoRA SDXL y muestras; requiere runtime SDXL. |
| `por_1nworks-characters-chun-li-lora-for-sdxl` | 20 | 0,25 GB | LoRA SDXL y muestras; requiere runtime SDXL. |

## Los once modelos: capacidad real comprobada

| # | Modelo | Tipo / ejecución | Capacidades en MY_IA hoy | Prueba real |
|---|--------|------------------|--------------------------|-------------|
| 1 | Gemma-4-E4B-it | LLM multimodal, motor externo | Coordinación/razonamiento (tarea `coordinate` en planes) | `config-pending`: sin motor/proveedor viable en esta GPU/RAM |
| 2 | Qwen3-Coder-Next | LLM texto/código (OpenRouter/custom/…) | Instrucciones del chat y código cuando haya clave | `config-pending`: sin clave en `.env` |
| 3 | FLUX.1-schnell | Imagen (fal/…) | Imagen de referencia fusionada previa a TRELLIS si hay clave | `config-pending`: sin clave |
| 4 | LTX-2.3 | Vídeo (fal/…) | Vídeo/escenas (fuera del pipeline 3D) | `config-pending`: sin clave |
| 5 | TRELLIS.2-4B | **Geometría 3D IA imagen→GLB** (fal/Runware/custom propio) | Escultura desde imagen cuando hay clave **e imagen**; se verificó que el candidato remoto se registra al presentar clave (proceso temporal, sin persistirla) | `config-pending` sin clave; pesos locales en disco **no ejecutables** aquí (sin código de inferencia, GPU insuficiente) |
| 6 | Hunyuan3D-2.1 | **Geometría 3D + PaintPBR** (imagen→malla/material) | Candidato alternativo; Space externo solo con selección explícita | Pesos locales presentes, runtime no instalado; inferencia no probada |
| 7 | Kokoro-82M | TTS local CPU (onnx int8) | Voz de Airi | ✅ **Activo** (`tts.available=true`, WAV real generado) |
| 8 | Anime Desire Illustrious v3 | Checkpoint SDXL completo (6,49 GB, 2516 tensores verificados) | Base local para imágenes anime | Registrado; sin motor SDXL local (ComfyUI/diffusers) |
| 9 | Tifa Lockhart XL (LoRA Pony) | LoRA SDXL/Pony (199 MB, claves `lora_*`) | Complemento de personaje para SDXL/Pony | Registrado; necesita checkpoint + motor |
| 10 | D.Va SDXL (LoRA) | LoRA SDXL (199 MB) | Ídem | Registrado; necesita checkpoint + motor |
| 11 | Chun-Li SDXL (LoRA) | LoRA SDXL (199 MB) | Ídem | Registrado; necesita checkpoint + motor |

Claves API: todas las de proveedor están **vacías** en `.env` (verificado por presencia, nunca por valor). Supabase: solo URL; relay apagado. Por eso ningún modelo externo ejecuta hoy una generación real.

## Coordinador (solo sesión build, `build3dFromChat`)
- Detecta intención crear/editar; registra pasos de validación, selección de motor, geometría y verificación en la cola.
- «Automático» no ejecuta proveedores de pago y no usa Blender como sustituto del modelo IA. Puede seleccionar un endpoint propio configurado.
- TRELLIS y Hunyuan solo se ejecutan si el usuario los elige en el coordinador. La imagen se envía al proveedor indicado; en TRELLIS se escoge un único proveedor y no se prueba una cadena que pueda generar cargos repetidos.
- El endpoint 3D propio recibe la instrucción original más guía de reconstrucción, `params.operation` (`image-to-3d` o `text-to-3d`), formato GLB y hasta cuatro imágenes como referencias codificadas. Debe implementar esas capacidades para usarlas: el proveedor TRELLIS remoto procesa solo la primera imagen y no aplica la instrucción de texto a la geometría; Hunyuan remoto también procesa una imagen y no recibe el prompt.
- Los adjuntos se validan por formato y tamaño (PNG/JPG/WEBP/GIF, máximo 9 MB cada uno). La verificación del GLB comprueba que exista geometría y exportación legible; no certifica similitud visual con la referencia.
- Las ediciones locales se aplican sobre el último modelo o la versión seleccionada (`baseTaskId`). Los motores TRELLIS/Hunyuan son generadores, no editores localizados; sus selecciones no se reinterpretan como edición Blender.

## Blender local: procesamiento, no generación IA
Blender 5.3 está instalado y puede importar, editar de forma estructural modelos compatibles, ejecutar scripts `bpy` y exportar GLB/BLEND/OBJ/FBX. No analiza semánticamente una imagen y no se usa para generar personajes nuevos a partir de palabras clave o colores. La sesión verifica que el GLB contenga vértices y triángulos y muestra los conteos de mallas, materiales, texturas, rig y animaciones que realmente encuentre.

## Comparación objetiva
| Función | Meshy AI | Blender | Sloyd AI | MY_IA Cuerpo 3D hoy |
|---|---|---|---|---|
| Texto/imagen→3D IA | ✅ | ❌ manual | Paramétrico | ❌ runtime local ausente; remoto requiere selección |
| Fusión de referencias | Parcial | Manual | Plantillas | ❌ solo se conserva más de una referencia; TRELLIS procesa una |
| Rig/automático | Disponible en planes compatibles | Manual/add-on | Depende de plantilla | ❌ no se aplica rig automáticamente a los GLB IA |
| Texturas PBR | Sí, según modo | Manual | Según modo | Solo si vienen en la malla de salida; no se generan UV maps desde FLUX |
| Edición por lenguaje | ✅ | Requiere scripts | Parcial | ⚠️ limitada a cambios estructurales reconocibles |
| Export formats | GLB/FBX… | GLB/BLEND/OBJ/FBX | Limitado | Solo formatos generados y verificados por esta sesión |
| Coste/offline | Servicio | Local | Servicio | No se invocan servicios externos automáticamente |

## Limitaciones pendientes (no ocultas)
1. No hay un motor IA 3D ejecutable en este PC. TRELLIS local requiere Linux, CUDA y GPU NVIDIA de al menos 24 GB; Hunyuan necesita sus runtimes `hy3dshape`/`hy3dpaint` y dependencias CUDA.
2. No hay runtime local de FLUX/SDXL para generar referencias o texturas. Una imagen generada por FLUX tampoco sería automáticamente una textura UV.
3. La generación solo por texto no está conectada a un motor disponible. El demo local de Hunyuan está basado en imagen; el Space conectado también recibe imagen.
4. No se hace retopología, unwrap UV, weight painting ni rig automático de una malla IA. Se informa solo del rig y las animaciones presentes en el archivo.

## Pruebas realizadas (evidencia en la entrega)
Una reproducción con el API antiguo (iniciado antes de los cambios en disco) produjo un humanoide procedural con Blender y reportó éxito incorrectamente. Se reinició el API con el código corregido: las generaciones IA no usan ese fallback, y los resultados antiguos de ese tipo no se muestran, editan, sincronizan ni exportan como reconstrucciones.

La prueba real con la imagen adjunta al chat llegó al Space de Hunyuan, pero el servicio gratuito la rechazó por el límite GPU de 270 s y exigió Hugging Face PRO. No se insistió ni se pagó; no hubo GLB, no se sustituyó el cubo y la prueba no se declara exitosa. TRELLIS no se ejecutó: no hay proveedor configurado. Las pruebas API y el build web pasaron.

## Exportación para videojuegos (investigación, sin humo)
- **Unity 6** (ya detectado en este PC): construye Windows x86_64 con un clic (*Build Settings → PC, Mac & Linux Standalone → x86_64*). La versión 32 bits clásica de Unity quedó en desuso en Unity 6 (solo x86_64). Para Steam: mismo build x86_64 + Steamworks SDK (steam_appid, overlay) y subida a SteamPipe/steamcmd — **no implementado aquí** hasta tener proyecto Unity real que construir; no se anuncia como funcional sin probarlo.
- **Godot 4**: exporta Windows Desktop x86_64 (y arm64) con templates oficiales gratuitas; viable como segundo motor ligero. Tampoco conectado todavía a un proyecto concreto.
- **MY_IA Setup (Electron)**: el instalador de la app es x64 (NSIS); es el instalador de MY_IA, no el de un juego.
- **Minecraft Bedrock**: paquete `.mcaddon/.mcpack` real desde Cuerpo 3D y desde la sesión Cuerpo Minecraft (BP+RP validados, textura desde los colores del personaje/GI de la malla simplificada a geometría Bedrock — la malla GLB completa no entra directa en Bedrock, limitación del formato).

## Flujo de sesión y verificación de versiones

- Al volver a entrar en Cuerpo 3D, el visor empieza en el cubo y el chat en bienvenida. Se limpian solo el identificador local de conversación activa, la referencia temporal y la selección de versión; las conversaciones guardadas siguen disponibles en «Chats» y no se borran proyectos.
- Cada generación/edición crea una carpeta nueva bajo `Proyectos/_generados3d`. `project.json` conserva `projectId`, instrucción, formatos y tarea padre; `instrucciones.txt` guarda el texto exacto. Las ediciones apuntan a la versión base y conservan sus referencias sin sobrescribirla.
- Las imágenes adjuntas se validan antes de generar y se incluyen en el ZIP. Si falta un archivo, la tarea falla explícitamente. Con un endpoint propio se envían hasta cuatro referencias y la instrucción; su uso visual depende de ese runtime. TRELLIS/Hunyuan requieren selección explícita; sus adaptadores solo procesan la primera referencia y Hunyuan envía la imagen al Space remoto.
- Las ediciones solo se marcan completas si Blender aplica un cambio reconocible o crea una animación. «Mejora sus brazos/piernas/rostro» modifica piezas nombradas del modelo estructurado. La orden de añadir piernas no duplica piezas que ya existen y falla honestamente cuando la malla no expone estructura suficiente; ante un error la versión anterior permanece intacta.
- El ZIP incluye únicamente exportaciones no vacías, la metadata, las instrucciones y las referencias disponibles. En la prueba local con Blender 5.3, el GLB se importó, el BLEND se reabrió y OBJ/FBX se reimportaron; se comprobó también que una edición crea una versión enlazada y no cambia el hash de la anterior.
- La prueba de chat usó un directorio de proyectos temporal aislado, no `Proyectos` real, y no configuró proveedores externos ni descargó modelos. El build web y las pruebas API existentes también pasaron.
- La inspección local confirma pesos/configuración de TRELLIS, pero su README exige Linux y una GPU NVIDIA de al menos 24 GB; este PC usa Windows y una GT 730 de 4 GB. Hunyuan tiene pesos, pero su `demo.py` importa `hy3dshape`, que no está en la carpeta local. Ninguno de esos dos pesos se ejecutó localmente ni se instaló nada.
