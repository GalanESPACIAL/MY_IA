# MY_IA · Aprendizaje visual de Airi (memoria visual del chat)

Airi aprende visualmente de las imágenes que el usuario comparte en la sesión Chat: las analiza localmente, guarda un perfil de cada referencia y usa esos perfiles para guiar generaciones futuras con un estilo parecido. **No es reentrenamiento del modelo base** y ningún análisis sale de tu equipo.

## Arquitectura implementada

- **Análisis local (sin IA externa ni envío de imágenes)**: Blender headless calcula sobre los píxeles — dimensiones, paleta dominante (5 colores con %), luminosidad y contraste, saturación, densidad de bordes (textura), ratio de piel y proporciones. Es un análisis estadístico real del archivo, no una descripción inventada. Si Blender no está disponible, se guarda la referencia con «análisis limitado» explícito.
- **Categorización automática** por el contexto (nombre de archivo + texto del mensaje y, en su defecto, por el análisis): Personajes, Rostros, Anatomía, Ropa, Armaduras, Criaturas, Robots, Paisajes, Arquitectura, Otros.
- **Almacenamiento persistente**: `services/api/data/visual-refs.json` (metadatos y perfiles) + copias en `Proyectos/_refs_visuales/` (fuera de Git). Carpeta protegida por el `.gitignore` de `Proyectos/*`.
- **Recuperación**: el coordinador selecciona referencias relevantes por categoría según la petición (hasta 8) y construye un descriptor de estilo con los colores dominantes (traducidos a palabras), la iluminación (clara/oscura/equilibrada), la saturación y la textura medias, más las categorías presentes. Ese descriptor se añade al prompt en inglés que recibe el generador de imágenes.
- **Mecanismo de influencia honesto**: hoy es **prompt-level** (descriptores de estilo derivados de los perfiles). No hay IP-Adapter/ControlNet/embeddings porque no hay motor local compatible conectado (sin ComfyUI) y los proveedores usados (Space HF/Pollinations) no aceptan imagen de referencia de estilo por API en esta integración. Cuando exista un motor compatible, el mismo almacén sirve de entrada sin cambiar la interfaz.
- **Privacidad**: el análisis es local; las imágenes solo se envían a un proveedor externo cuando el usuario pide generar/editar con ellas (mismo flujo que ya existía). Nada se publica en GitHub. Las referencias se pueden borrar una a una desde el panel o todas vía API.

## Interfaz (sesión Chat)

- Adjuntar con «+» (o arrastrar/pegar): vista previa antes de enviar, varias imágenes.
- Casilla **«🧠 Aprender de estas imágenes»** (activada por defecto al adjuntar): si la desmarcas, la imagen se usa solo para esa petición y no se guarda.
- Al enviar, Airi confirma en la conversación: «🧠 Memoria visual: guardé N referencia(s) (categorías)…».
- Botón **«🧠 Memoria visual (n)»** en la barra superior: abre el panel con miniaturas, categoría, paleta de colores y botón 🗑 para eliminar cada referencia.

## Endpoints

| Ruta | Uso |
|---|---|
| `POST /api/visual/analyze` `{imagePath, hint}` | Analiza y guarda una referencia ya subida |
| `GET /api/visual/refs?category=` | Lista las referencias |
| `GET /api/visual/profile` | Resumen: total, categorías y referencias |
| `DELETE /api/visual/refs/:id` | Borra la referencia y su archivo local |

En `/api/chat`, `learnVisual: true` + imágenes adjuntas activa la ingesta antes de responder; el descriptor de las referencias relevantes se añade al prompt de generación.

## Pruebas ejecutadas (2026-12-24)

| # | Prueba | Resultado |
|---|---|---|
| 1 | Enviar imagen y analizarla | ✅ Personaje 1496×2304 con paleta, brillo 0,426, saturación 0,133 y ratio de piel 0,279 reales |
| 2 | Cinco imágenes distintas | ✅ 5 referencias acumuladas (Personajes, Paisajes, Arquitectura, Rostros) |
| 3 | Reiniciar el servidor | ✅ Las 5 referencias siguen disponibles |
| 4 | Generar con el estilo aprendido | ✅ El prompt registrado incluye `visual style learned from user references (…): black, grey, brown, white dominant colors, …` y la imagen se generó |
| 5 | Coordinador | ✅ Clasifica análisis/generación; el descriptor solo entra en peticiones de imagen |
| 6 | Nueva referencia sin borrar anteriores | ✅ La colección crece (verificado por conteo y por la UI: 3 tarjetas) |
| 7 | Eliminar una referencia (API y botón 🗑 de la UI) | ✅ Desaparece de la memoria y su archivo local |
| 8 | Generar sin referencias | ✅ Genera igual que antes, sin descriptor aprendido en el prompt |

Las referencias de prueba se eliminaron al terminar para dejar tu memoria visual limpia.

## Limitaciones reales

- El análisis describe estadísticas de píxeles (color, luz, textura, piel), **no semántica profunda** (no «reconoce» objetos con un modelo de visión): la categoría viene del contexto (nombre/texto) y de esas estadísticas.
- No hay modelo de visión conectado (Gemma no tiene proveedor): no se generan descripciones en lenguaje natural de la imagen.
- La influencia actual es por prompt, no por embeddings/IP-Adapter.
- Sin clave de proveedor de imagen, la generación depende del Space HF/Pollinations gratuito (con sus límites de cupo).
