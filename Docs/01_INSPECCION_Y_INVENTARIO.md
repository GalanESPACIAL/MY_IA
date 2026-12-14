# MY_IA — 01 Inspección real del equipo (Etapa 1)

Fecha de inspección: 2026-12-14. Datos obtenidos ejecutando comandos en esta computadora. No se ha instalado, desinstalado ni modificado nada fuera de `D:\My_AI` (y scripts temporales de inspección en `%TEMP%\opencode`).

## Hardware y sistema (verificado)

| Componente | Real verificado | Coincide con lo indicado |
|---|---|---|
| SO | Windows 10 Pro, 10.0.19045 (22H2), 64 bits, PC x64 | Sí |
| CPU | AMD A8-6600K APU, 2 núcleos / 4 hilos, 3900 MHz | Sí |
| RAM | 15,96 GB utilizables | Sí (16 GB) |
| GPU | NVIDIA GeForce GT 730, VRAM reportada por Windows 4 GB, driver 23.21.13.9135 de 22/03/2018, estado OK | Sí, driver muy antiguo |
| CUDA / nvcc | `nvidia-smi` y `nvcc` **no encontrados** en PATH | Sin toolchain CUDA |
| Disco C: | 222,73 GB total, 104,65 GB libres | — |
| Disco D: | 931,5 GB total, 241,7 GB libres | — |
| Disco E: | 465,75 GB total, 394,91 GB libres | — |

### Implicación GPU (importante, sin promesas falsas)
La GT 730 es Kepler (Compute Capability 3.5, 2013). Las versiones actuales de PyTorch/diffusers ya no proporcionan kernels para CC 3.5 y el driver de 2018 no soporta los CUDA modernos. **Esta GPU no puede ejecutar FLUX, LTX-2.3, TRELLIS.2 ni Qwen-80B.** Esos modelos deben ejecutarse en un servidor de inferencia externo (propio remoto o proveedor), nunca dentro del instalador de Windows, tal como pide el proyecto. En local solo Kokoro-82M (82M) es plausible en CPU.

## Software verificado

| Herramienta | Versión / ruta real | Estado |
|---|---|---|
| Python | 3.15.2 (64-bit), `C:\Users\…\AppData\Local\Python\pythoncore-3.15-64\python.exe`, pip 26.2.2 | OJO: 3.15 es muy nuevo; muchas librerías ML (torch/diffusers) aún no publican wheels para 3.15. Para Kokoro/inferencia local se necesitará un venv Python 3.11/3.12 separado (pendiente de tu autorización, es una dependencia del proyecto) |
| Node.js | v26.14.0 en `D:\Node_INSTALADO\node.exe`, npm 11.21.3 | OK |
| Git | 2.56.1.windows.2 en `C:\Program Files\Git` | OK. `user.name`/`user.email` globales: **no configurados** |
| GitHub CLI (`gh`) | **No instalado** en PATH | No se puede crear/verificar el repo MY_IA ni listar GALAX-PC-REPAIR hasta instalarlo o usar la web con tu sesión |
| VS Code | 1.149.0 en `D:\Visual_Studio_Codex_INSTALADO\…\code` | OK |
| Visual Studio | Community 2026, 18.12.1, en `D:\Visual_Studio_Community_INSTALADO_01` (detectado con vswhere) | OK |
| .NET | `dotnet --version` → 11.0.100 | OK |
| Unity | Unity.exe existe: `C:\Program Files\Unity\Hub\Editor\6000.6.12f1\Editor\Unity.exe` (Hub con editor 6000.6.12f1) | OK |
| Blender | 5.3.0 en `D:\Blender_INSTALADO\blender.exe` (build 2026-11-10) | OK, no está en PATH |
| Supabase CLI | No encontrado | Pendiente (las migraciones SQL se preparan igual) |
| PlatformIO / arduino-cli | No encontrados | Sesión 4 los detectará y lo indicará; no se instala nada sin autorización |
| Inno Setup / NSIS (`iscc`/`makensis`) | No encontrados | El instalador se generará con electron-builder (incluye NSIS) vía npm, sin instalar programas del sistema |
| Rust/cargo | No encontrados | Descarta Tauri; escritorio con Electron (Node ya disponible) |
| Ollama / llama-server | No encontrados en PATH | El LLM se conecta por endpoint HTTP configurable |

Puertos probados libres: 3000, 5173, 8000, 8080, 11434, 7860, 54321 (ninguno en uso). Red: se obtuvo IPv4 local. Variables `SUPABASE_ACCESS_TOKEN` y `HF_TOKEN`: **no presentes** en el entorno (no se imprimió ningún secreto).

## Carpetas existentes en D:\My_AI (verificado)

```
D:\My_AI\
  Cuerpo_Del_Chat_Airi\   jpeg.jpg (2,15 MB), model.glb (108,31 MB)
  Dosc\                   vacía
  Modelos_AI\             5 modelos (ver abajo) — NO se modifican
  Setup\                  vacía (aquí irá MY_IA_Setup.exe)
```

En la raíz de D: no existe carpeta GALAX-PC-REPAIR; ese proyecto vive (según indicas) en GitHub. **No se ha tocado.**

## Inventario de modelos en D:\My_AI\Modelos_AI (verificado, tamaños reales)

| Modelo | Tamaño total en disco | Formato / notas | Licencia (README local) | Ejecución viable |
|---|---|---|---|---|
| `QwenQwen3-Coder-Next-GGUF` | **437,64 GB** (6 cuantizaciones duplicadas: F16 148,5 GB, Q8_0 79,0 GB, Q6_K 61,0 GB, Q5_K_M 52,8 GB, Q5_0 51,2 GB, Q4_K_M 45,1 GB) | GGUF, 80B totales / 3B activados (MoE), contexto 256k | Apache-2.0 | **No en este PC**: hasta la Q4_K_M (45 GB) supera RAM 16 GB + VRAM 4 GB. Requiere servidor GPU ≥48–80 GB VRAM o llama.cpp remoto |
| `LTX-2.3` | **145,29 GB** (22B dev/distilled/distilled-1.1 × ~44 GB cada uno + LoRAs + upscalers) | safetensors, texto/imagen→vídeo | LTX-2 Community License | Servidor GPU ≥32 GB VRAM. No en local |
| `black-forest-labsFLUX.1-schnell` | **53,87 GB** (transformer diffusers ~22,7 GB + `flux1-schnell.safetensors` 22,1 GB duplicados) | 12B, imagen | Apache-2.0 (README local) | Servidor GPU (ideal ≥24 GB; cuantizado/offload ≥12–16 GB). No en local |
| `microsoftTRELLIS.2-4B` | **15,12 GB** | imagen→3D, 4B, checkpoints 512 y 1024 | MIT | GPU ≥8–16 GB recomendada. No en GT 730 |
| `hexgradKokoro-82M` | **0,34 GB** | TTS 82M, `kokoro-v1_0.pth` 312 MB, 54 voces `.pt` | Apache-2.0 | **Sí en CPU local** con venv Python compatible. Voces femeninas EN: af_* (heart, bella, sarah…), bf_*; ES: ef_dora. Para español de Airi: ef_dora o af_heart con texto ES a probar |

Observación: hay duplicidades enormes (varias cuantizaciones de Qwen, 3 copias de LTX-22B, FLUX en dos formatos). No se borra nada sin tu autorización (regla 6/7), pero el inventario queda documentado: solo necesitas **una** cuantización por modelo en el servidor de inferencia (p. ej. Qwen Q4_K_M o Q5_K_M, LTX distilled-1.1, FLUX schnell bf16).

## Airi — cuerpo 3D (verificado leyendo el GLB)

- `model.glb`: 113.570.260 bytes, glTF 2.0, **1 malla, 1 nodo, 0 skins, 0 animaciones**, 1 textura JPEG. Generado con pygltflib.
- Conclusión técnica: es una malla **estática sin esqueleto**. No puede saludar/hablar con huesos ni morphs tal cual. El visor 3D la presenta con flotación/respiración de cuerpo entero y mirada al cursor, y el código reproduce automáticamente clips (Idle/Wave/Talk/Listen…) si se reemplaza el GLB por uno rigged. `jpeg.jpg` (retrato azul/blanco sobre fondo oscuro con circuitos neón) es el póster/fallback y la referencia visual de la interfaz.
- 108 MB es demasiado para la carga inicial web: se carga de forma diferida (lazy) mostrando primero el póster, y se recomienda optimizarlo con Blender (decimación + compresión de textura) sin tocar el original.

## Conclusión Etapa 1

- Equipo aprovechable tal cual: Node 26, Python 3.15, Git, VS 2026 + .NET 11, VS Code, Unity 6 (6000.6.12f1), Blender 5.3, discos con espacio (241 GB libres en D:).
- Bloqueos reales (no inventados): (1) sin `gh` ni credenciales GitHub/sin identidad Git → el repo privado MY_IA se crea cuando autorices instalar `gh` e iniciar sesión; (2) sin token/URL/claves de Supabase → migraciones preparadas, conexión por `.env` local; (3) la GPU local no ejecuta los modelos grandes → arquitectura de inferencia remota por endpoints HTTP configurables, con Kokoro local como única inferencia en-PC.
