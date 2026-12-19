MY_IA_Setup.exe — Instalador de MY_IA (Windows x64)
====================================================

Qué instala: la aplicación MY_IA (web empaquetada + backend local en
loopback interno solo en tu PC + puente de escritorio).

Qué NO instala: ningún modelo de IA (FLUX, LTX, TRELLIS, Qwen, Kokoro).
Los modelos viven en tu servidor de inferencia y se conectan por .env
(ver Docs\05_MODELOS_E_INFERENCIA.md del proyecto). Sin secretos en el instalador.

El lanzador Setup\Iniciar_My_AI.bat abre la aplicación local completa en
http://127.0.0.1:8000/ cuando la API está lista. Ahí están las sesiones
(Chat, Cuerpo 3D, Minecraft, editor multimedia, APP 3D, Electricidad,
Inyectar Código y Modelos IA); estas usan la misma API local y configuración
de proveedores del Setup.

La página de GitHub Pages Docs\My_IA_preview.html es una página estática de
presentación, no ejecuta modelos ni puede acceder por sí sola a este PC. La
inferencia la ejecuta el backend local mediante los proveedores configurados
en .env. El relay remoto requiere Supabase configurado además de las claves
del proveedor; nunca copies una service-role key a GitHub ni al navegador.
Los pesos en Modelos_AI, sin un runtime/proveedor compatible, no significan
que el modelo ya pueda generar.

Al arrancar, MY_IA crea tus datos en: Documentos\My_AI\ (Proyectos, .env opcional).
Tu proyecto de desarrollo y tus modelos permanecen en D:\My_AI\.

Requisitos: Windows 10/11 64-bit. Opcional: Unity 6, Blender 5.3,
PlatformIO/arduino-cli (la app los detecta y usa si están presentes).
Actualizaciones: ejecuta el nuevo instalador; tu configuración y
Proyectos\ no se borran.

Compatibilidad: Windows 10/11 de 64 bits (x64) con procesador AMD o Intel
(la arquitectura x64 es la misma en ambos fabricantes). No requiere rutas
concretas de este equipo: detecta GPU, Unity, Blender y herramientas en
cada computadora. Recomendado: 8 GB de RAM o más y SSD para arrancar rápido;
en equipos modestos funciona con 4 GB (los modelos grandes se ejecutan fuera).
