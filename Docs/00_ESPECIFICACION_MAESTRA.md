# MY_IA — Especificación maestra (fuente canónica del proyecto)

> Documento de requisitos aportado por el propietario (2026-12-14). Es la definición
> de producto de MY_IA: ante cualquier duda, manda este texto + `07_AUDITORIA.md` + `08_FINALIZACION.md`.

## 1. Qué es MY_IA
Plataforma **personal** de IA para crear prácticamente cualquier proyecto (videojuegos, aplicaciones, personajes 2D/3D, mundos, sistemas operativos personalizados, apps de celular, inventos electrónicos, placas, circuitos, robots, dispositivos, imágenes, vídeos, animaciones, firmware, controladores, herramientas de diagnóstico) con modelos especializados trabajando en equipo.

Solo dos elementos de distribución:
1. **Página web** de control de modelos.
2. **Aplicación de escritorio Windows x64** (instalador `Setup\MY_IA_Setup.exe`), con las 4 sesiones.
Los modelos **no** van dentro del instalador.

## 2. Página web oficial
- Dirección canónica en uso: `https://galanespacial.github.io/MY_IA/Docs/My_IA_preview.html` (ruta sensible a mayúsculas: `Docs/`).
- Moderna, futurista, compacta y rápida; azul oscuro con turquesa/verde neón; **solo** tarjetas de modelos (sin chat ni sesiones).
- 6 tarjetas: Gemma-4-E4B-it, Qwen3-Coder-Next-GGUF, FLUX.1-schnell, LTX-2.3 Video, Kokoro-82M, TRELLIS.2-4B. Cada una: nombre, descripción, tipo de ejecución, estado, indicador de conexión, errores, ACTIVAR/DESACTIVAR funcionales.
- Activar = comprobar dónde corre y sus dependencias, enviar orden autenticada al servicio, esperar confirmación y mostrar el **estado real**. Desactivar = detener solo ese modelo y confirmar. Sin botones decorativos ni estados falsos.
- Comunicación web↔Setup por canal seguro autenticado (Supabase Realtime/WSS con conexión saliente desde el PC); nunca se exponen puertos del PC. Si el PC está apagado, la web muestra los modelos locales **desconectados**.

## 3. Aplicación de escritorio
Ventana cómoda para monitor de 19″ (se ajusta sola al área de trabajo, sin pantalla completa obligatoria; minimizable/maximizable/restaurable). Ligera: sin cargar modelos innecesarios. Instalable en cualquier Windows x64 (AMD o Intel), sin depender de rutas de un equipo concreto (se detectan rutas/herramientas/GPU en cada máquina) y conservando proyectos/config al actualizar.

## 4. Los seis modelos (equipo coordinado)
- **Gemma-4-E4B-it** (`Modelos_AI\gemma-4-E4B-it`): razonamiento y **coordinación** general (cuando su ejecución lo.info permita).
- **Qwen3-Coder-Next-GGUF**: programación (juegos, apps, Android, firmware, Unity…).
- **TRELLIS.2-4B**: 3D (personajes, criaturas, armas, vehículos, edificios… + preparación materiales/geometría/rigging/animaciones).
- **FLUX.1-schnell**: imágenes, texturas, iconos, diseños, personajes, escenarios.
- **LTX-2.3 Video**: vídeos, escenas, clips, animaciones visuales.
- **Kokoro-82M**: voz femenina de Airi (lectura, saludo, respuestas; español con voz `ef_dora`).
Colaboración por coordinador con cola de trabajos, estados, reintentos y errores; no todos en todas las tareas. Ejecución: local solo si el equipo lo soporta de verdad (Kokoro en CPU); el resto en infraestructura externa con adaptadores por proveedor, sin prometer capacidad ilimitada. Sin depender de ChatGPT.

## 5. Airi
Mismo personaje/cuerpo 3D en las 4 sesiones, voz femenina consistente (Kokoro cuando está operativo), estados de escucha/habla/espera/trabajando, saludo configurable:
«¡Oh, mi gran señor todopoderoso, creador de toda la programación de la Dark Web! Espero su mensaje, mi sabio señor».
El GLB actual no tiene rig: gestos de cuerpo entero; rig completo = trabajo pendiente documentado (script en `scripts/rig-airi-blender.py`), sin declararlo hecho.

## 6. Sesión 1 — Construcción y programación
Videojuegos 2D/3D (RPG, estrategia, supervivencia, terror, fantasía, aventuras, mundo abierto, mascotas/criaturas), controles configurables (teclado/ratón/mandos/personalizados), 1–4 jugadores y multijugador si la infraestructura existe; personajes/recursos 3D exportables a Unity/Blender; **Minecraft Bedrock** (MCPACK/MCADDON, BP/RP, texturas, criaturas, animaciones, armas, recetas, eventos, mundos personalizados y de supervivencia/apocalipsis zombi) importando mundos **sobre copias** y validando manifiestos/dependencias; aplicaciones Windows/portables/APK; proyectos Unity; exportación/distribución (ejecutables/ZIP/instaladores/Steam con informe de requisitos — sin afirmar publicación sin el proceso real).

## 7. Sesión 2 — Imágenes y vídeos
Generar/editar imágenes y vídeos (personajes, escenarios, clips), referencias, corrección por instrucciones conservando contexto, visor que cambia imagen↔reproductor, editor con línea de tiempo (vídeo/audio/subtítulos/transiciones/efectos), exportación individual o en ZIP. Sin afirmar renders completados si el proveedor no devolvió el archivo.

## 8. Sesión 3 — Electricidad e inventos
Laboratorio de electrónica: circuitos, diagramas, inventos, placas (PC/celular), robots, luces programables, audio, controles, electrodomésticos y automatización. **Planos por piezas numeradas** (Plano 01… + completo, cuadrícula con continuidad entre piezas, actualizaciones por pasos «genera el paso 2»), ZIP con piezas/completo/documentación (V/I/P reales del usuario, materiales, cableado, protecciones; conceptual ≠ verificado físicamente, con avisos de seguridad). KiCad solo si se instala (hoy: no detectado; DXF de corte ya exportable).

## 9. Sesión 4 — Inyectar código
Arduino/ESP32/microcontroladores/placas/celulares/impresoras/USB/COM: detección con fabricante/modelo/puerto/arquitectura/firmware consultable, generación y edición de código, compilación (PlatformIO/arduino-cli cuando estén), carga solo con identificación previa y confirmación. **Android/AOSP:** arquitectura de proyectos (sin desbloqueo ni flasheo automáticos), detección ADB/Fastboot de solo lectura, backups y confirmación antes de cualquier operación destructiva; sin prometer compatibilidad universal ni «acelerar» borrando apps sin medir. Diagnóstico de impresoras/dispositivos sin drivers de procedencia desconocida.

## 10. Proyectos y descargas
Carpeta por proyecto (`Proyectos\`: código, imágenes, vídeos, 3D, texturas, docs, scripts, firmware, exportaciones, versiones) con crear/abrir/importar/duplicar/continuar/exportar/archivar sin sobrescribir originales. Modalidades por sesión: **ARCHIVOS** (ZIP/código/imágenes/proyectos), **SETUP** (instaladores reales cuando el motor los produce), **STEAM** (preparación Steamworks ≠ publicado). Especializados: Minecraft (mcpack/mcaddon/ZIP), electricidad (planos+ZIP), multimedia (archivos+ZIP), firmware (código+ZIP).

## 11. Seguridad
Autenticación y autorización, secretos solo en el entorno del servidor/PC (nunca en la página pública ni en el repo), validación de archivos y rutas, puente local sin exposición a Internet, confirmación en operaciones sensibles (flashear, drivers, sobrescribir firmware, borrar, formatear, particiones) y registro de errores. Sin comandos arbitrarios desde chats.

## 12. Supabase y GitHub
Supabase **MY-IA** (existente; no crear otro): auth, usuarios, configuración, historial, conversaciones, proyectos, metadatos, archivos, tareas, agentes/modelos y estados con RLS. Esquemas y migraciones en `supabase/migrations/` (0001 base, 0002 realtime, 0003 panel/cola/heartbeat).
GitHub: solo `GalanESPACIAL/MY_IA`. **Visibilidad: decisión pendiente del propietario** (pública = enlace de panel vivo en plan Free; privada = enlace 404). Sin modelos, tokens ni instaladores en el repo.

## 13. Instalador final
`D:\My_AI\Setup\MY_IA_Setup.exe` — Windows x64 real (payload verificado), asistente con términos/ubicación/progreso/finalización/acceso directo opcional/desinstalación, sin modelos ni secretos, reutilizable en otros equipos x64 y con rutas dinámicas.

## 14. Resultado buscado
Un taller personal completo y verificable —página de modelos + Setup con 4 sesiones + Airi + 6 modelos colaborando— nada de demostraciones: cada estado visible debe corresponder a una comprobación real, y lo que falte (credenciales, hardware, proveedor) debe decirse tal cual.
