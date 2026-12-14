# MY_IA — 06 Airi

- **Identidad visual** (de `Cuerpo_Del_Chat_Airi\jpeg.jpg`, verificada): pelo azul eléctrico, traje blanco/azul, fondo navy oscuro con circuitos neón turquesa/rosa. Paleta de toda la app: azul oscuro `#050b1a`, negro, turquesa `#22d3ee`, azul eléctrico `#2f6bff`, acento rosa `#f472b6`, texto claro.
- **Cuerpo 3D**: `model.glb` (108 MB) es una malla estática **sin rig ni animaciones** (0 skins, 0 clips, verificado). El visor (`AiriAvatar.tsx`, three.js GLTFLoader, lazy):
  - muestra el póster mientras carga, fondo transparente;
  - flota/respira con el cuerpo entero y gira hacia el cursor (mirar), se inclina al hablar;
  - si un GLB futuro trae clips `Idle/Wave/Talk/Greet/Listen/Wait`, los reproduce por nombre automáticamente.
  - Para gestos reales con huesos hace falta un GLB rigged (esqueleto + clips); se puede producir con Blender o un servicio de rigging — queda preparada la pala de animación y documentado en «Pendiente» del README.
- **Voz**: femenina, la misma en las 4 sesiones. Kokoro local (`ef_dora` ES / `af_heart`) cuando el servicio Python esté levantado; si no, voz femenina `speechSynthesis` es-ES del sistema, etiquetado en pantalla.
- **Bienvenida** (por defecto, editable en Ajustes sin tocar código):
  «¡Oh, mi gran señor todopoderoso, creador de toda la programación de la Dark Web! Espero su mensaje, mi sabio señor»
- **Personalidad**: sirve y coordina a los agentes; saluda, explica resultados y estados (`escuchando`, `hablando`, `generando…`) en los chats de las 4 sesiones.
