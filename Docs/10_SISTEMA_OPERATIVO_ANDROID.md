# MY_IA · Diagnóstico Android y viabilidad AOSP

## Estado comprobado

- El Setup ya tiene una ficha Android de solo lectura dentro de **Inyectar Código**. Esta versión amplía la lectura ADB para incluir fabricante, marca, modelo, nombre y familia del dispositivo, SoC, ABI, versión Android y API, kernel, resolución, RAM y espacio total/disponible en `/data`.
- `adb devices -l` distingue dispositivos autorizados, no autorizados y desconectados. No se consultan propiedades del teléfono si el estado no es `device`; MY_IA no desbloquea el bootloader, no borra datos, no instala ni flashea.
- En la revisión actual `adb` no está disponible en el `PATH`, por lo que no se detectó ni inspeccionó ningún teléfono. Las especificaciones del dispositivo objetivo siguen desconocidas.
- No existe en MY_IA un pipeline de construcción de ROM AOSP, recovery, OTA ni una herramienta de instalación Android. El generador de proyectos/APK existente no equivale a compilar un sistema operativo.

## Viabilidad de compilar AOSP en el PC indicado

La orden de proyecto informa Windows 10, 16 GB de RAM, AMD A8-6600K y NVIDIA GT 730 de 4 GB. La guía oficial de AOSP para la rama actual exige una estación x86-64 con Linux, al menos 64 GB de RAM y unos 400 GB libres para checkout y build. El equipo indicado no cumple esos mínimos y Windows no es el entorno de compilación documentado. No se inició ninguna descarga ni compilación.

Fuente oficial: [AOSP build requirements](https://source.android.com/docs/setup/start/requirements).

Un servidor Linux remoto podría cubrir recursos de compilación, pero no demuestra compatibilidad del teléfono. Antes de diseñar una ROM hacen falta el fabricante/modelo exactos, codename, bootloader, particiones, kernel, device tree, vendor blobs, estado de soporte y método de recuperación autorizado. No se debe seleccionar una imagen o recovery por parecido de nombre.

## Lo que queda pendiente

1. Instalar/configurar ADB por decisión del propietario y conectar el teléfono con depuración USB autorizada.
2. Leer y confirmar la ficha técnica exacta; verificar por separado soporte del fabricante y fuentes del dispositivo.
3. Decidir si el objetivo es una app/launcher, una capa AOSP personalizada o una ROM basada en una plataforma existente.
4. Estimar recursos y espacio de un servidor Linux después de identificar el objetivo; no descargar fuentes antes de esa evaluación.
5. Diseñar pruebas de arranque/emulador, verificación criptográfica y recuperación antes de contemplar cualquier instalación.

La sesión solo ofrece hoy diagnóstico ADB de lectura; no presenta una propuesta, interfaz de muestra o APK como si fuese una ROM terminada.
