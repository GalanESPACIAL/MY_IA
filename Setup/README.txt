MY_IA_Setup.exe — Instalador de MY_IA (Windows x64)
====================================================

Qué instala: la aplicación MY_IA (web empaquetada + backend local en
loopback interno solo en tu PC + puente de escritorio).

Qué NO instala: ningún modelo de IA (FLUX, LTX, TRELLIS, Qwen, Kokoro).
Los modelos viven en tu servidor de inferencia y se conectan por .env
(ver Docs\05_MODELOS_E_INFERENCIA.md del proyecto). Sin secretos en el instalador.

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
