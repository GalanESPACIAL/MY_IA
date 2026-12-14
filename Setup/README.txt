MY_IA_Setup.exe — Instalador de MY_IA (Windows x64)
====================================================

Qué instala: la aplicación MY_IA (web empaquetada + backend local en
127.0.0.1:8000 solo en tu PC + puente de escritorio).

Qué NO instala: ningún modelo de IA (FLUX, LTX, TRELLIS, Qwen, Kokoro).
Los modelos viven en tu servidor de inferencia y se conectan por .env
(ver Docs\05_MODELOS_E_INFERENCIA.md del proyecto). Sin secretos en el instalador.

Al arrancar, MY_IA crea tus datos en: Documentos\My_AI\ (Proyectos, .env opcional).
Tu proyecto de desarrollo y tus modelos permanecen en D:\My_AI\.

Requisitos: Windows 10/11 64-bit. Opcional: Unity 6, Blender 5.3,
PlatformIO/arduino-cli (la app los detecta y usa si están presentes).
Actualizaciones: ejecuta el nuevo instalador; tu configuración y
Proyectos\ no se borran.
