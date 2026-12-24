# MY_IA · Capacidades multimodales (Airi): importación de archivos, análisis local, memoria de conocimiento, creación de documentos y eliminación permanente de conversaciones

Airi (sesión Chat) admite importar archivos reales (imágenes, vídeo, audio, PDF, Word, Excel, PowerPoint, texto, código, ZIP) y trabajan de forma local sobre tus archivos: el análisis no envía nada a servicios externos (salvo los modelos de generación que tú configuras). Además hay memoria de conocimiento persistente (indexación por palabras clave, sin embeddings ni reentrenamiento) y eliminación permanente de conversaciones.

## Arquitectura implementada

### Importación en el Chat (UI)
- El compositor acepta arrastrar y soltar archivos y el selector «Adjuntar archivos»; acepta imágenes (PNG/JPG/WEBP/BMP/TIFF/GIF), vídeo (MP4/MOV/AVI/MKV/WEBM), audio, PDF, RTF, DOC/DOCX, XLS/XLSX/CSV, PPT/PPTX, MD/TXT, JSON/XML/YAML/INI/LOG, ZIP/RAR/7Z/APK y código (PY/JS/TS/PHP/HTML/CSS/SQL/C/C++/Java/Kotlin/Swift/Go/Rust/RB/SH/PS1).
- Archivos de “documento” (no imagen/vídeo/audio) van a `pendingFiles` y se muestran como chips con estado (pendiente → analizando → listo/error); se pueden quitar antes de enviar.
- Al enviar: los archivos se suben con `POST /api/files/upload` y se analizan con `POST /api/files/analyze` (por `path` del archivo guardado). El análisis (resumen + vista previa de texto extraído) se adjunta al mensaje y se guarda en la memoria de conocimiento (índice por proyecto/conversación). Las imágenes/vídeo/audio siguen el flujo previo (subida + referencias visuales).
- Hay un botón «🧠 Memoria conocimiento» que abre un panel para ver, actualizar, borrar ítem o borrar todo.

### Endpoints nuevos
- `POST /api/files/analyze` — body `{ path | dataUrl | file }`, opcional `{ copy: true, projectId, conversationId, learn }`. Devuelve `{ ok, analysis, knowledge?, copyPath? }`. Por defecto indexa en conocimiento (`learn !== false`).
- `POST /api/files/copy` — `{ path }` o multipart `file`: crea una copia de trabajo en `Proyectos/_tmp/`; el original no se modifica.
- `GET /api/knowledge`, `GET /api/knowledge/:id`, `DELETE /api/knowledge/:id`, `POST /api/knowledge/clear` (con filtro `projectId`/`kind`/`q`).
- `POST /api/documents/create` — crea documentos reales: `kind` ∈ md, txt, csv, html, docx, pptx, xlsx. Specs: md `{title?, headings?, paragraphs?}`; txt `{text}`; csv `{rows}` o `{sheets}`; html `{title?, paragraphs}`; xlsx `{sheets:[{name, rows}]}`; docx `{headings?, paragraphs?, tables:[{rows}]}`; pptx `{slides:[{title?, texts}]}`. md/csv/html/xlsx se generan en Node (xlsx mínimo válido OPC); docx con python-docx; pptx con python-pptx (verifica disponibilidad y responde error honesto si falta la librería).
- `POST /api/documents/export` — solo exporta a PDF si hay libreoffice/soffice en PATH; si no, responde `{ ok:false, blocked:true }` con mensaje honesto (nunca afirma exportación sin herramienta).
- El chat inyecta en el system prompt del LLM el contexto de conocimiento recuperado por palabras clave (`knowledgeContextForPrompt`) y el análisis de archivos adjuntos se agrega al texto del mensaje.

### Análisis local de archivos (`services/api/src/file-analyzer.mjs`)
- Imagen: dimensiones/formato/mode vía python PIL.
- Vídeo: solo registro (tamaño); metadatos (duración/códec/resolución) requieren ffprobe (no disponible en PATH — estado honesto).
- Word (.docx): python-docx (párrafos, tablas, estilos) con fallback XML.
- PowerPoint (.pptx): python-pptx (diapositivas, textos) con fallback XML (corregido el bug de iteración de slides).
- Excel (.xlsx): JSZip; hojas, celdas y shared strings (parsing corregido para celdas con `t="s"`).
- PDF: extracción best-effort (strings literales/hex) sin parser dedicado; `meta.note` lo indica.
- TXT/MD/RTF/código/JSON/XML/YAML/CSV: texto.
- ZIP/APK: listado + previews de archivos de texto/código internos.
- .doc (antiguo), .rar/.7z: no soportados (sin herramientas) — se reporta como no soportado, no como analizado.

### Trabajo sobre copia (tesis)
- `POST /api/files/copy` crea una copia en `Proyectos/_tmp/`.
- `POST /api/files/analyze` con nombre que contiene `tesis` o extensión `.tex`, o con `copy: true`, analiza una copia (`copyPath` en la respuesta) y **no modifica el original**. Los archivos tipo tesis se detectan automáticamente.

### Memoria de conocimiento (`services/api/src/knowledge.mjs`)
- Persistente en `services/api/data/knowledge.json`; entradas con kind (code/document/image/video), projectId, conversationId, título, resumen, texto, etiquetas, meta.
- Búsqueda por palabras clave (`retrieveKnowledge`) y `knowledgeContextForPrompt` para inyectar en el prompt del chat.

### Eliminación permanente de conversaciones
- `services/api/src/lib.mjs` guarda tombstones (`data/conversation_tombstones.json`); `store.deleteConversation`, `store.isConversationDeleted`; el chat no re-guarda conversaciones borradas y responderá 410 si se envía a una conversación tombstoneada. No se borra nada sin acción del usuario.

## Pruebas reales ejecutadas (2026-12-24)

Verificadas con `node --check`, `tsc --noEmit` (apps/web) y pruebas HTTP contra la API local (`http://127.0.0.1:8000`).

| # | Prueba | Resultado |
|---|--------|-----------|
| 1 | `node --check` en server.mjs, lib.mjs, file-analyzer.mjs, knowledge.mjs, docgen.mjs | OK (sin errores de sintaxis) |
| 2 | `tsc --noEmit` en apps/web | OK (sin errores) |
| 3 | `POST /api/documents/create` kind=md (título, headings, paragraphs) | 200; archivo `general/http_docgen_test.md`; re-análisis: kind=text, 6 líneas, texto `# Objetivo\n\nPárrafo uno\n\nPárrafo dos` |
| 4 | `POST /api/documents/create` kind=xlsx (1 hoja, 2 filas) | 200; re-análisis: kind=excel, 1 hoja (Datos), celdas resueltas (Nombre/Edad, Ana/30, Luis/25) |
| 5 | `POST /api/documents/create` kind=docx (título, párrafo, tabla 2x2) | 200; re-análisis: kind=word, 2 párrafos, 1 tabla, tablePreview `[[["A","B"],["1","2"]]` |
| 6 | `POST /api/documents/create` kind=pptx (2 diapositivas) | 200; re-análisis: kind=powerpoint, 2 diapositivas, textos por slide |
| 7 | `POST /api/files/copy` con path | 200; `copyPath: _tmp/<uuid>_http_docgen_test.md`; original intacto |
| 8 | `POST /api/files/analyze` con path `general/tesis_demo.md` (nombre con "tesis") | 200; respuesta incluye `copyPath: _tmp/<uuid>_tesis_demo.md`; análisis sobre la copia; el original sigue en `general/` |
| 9 | Memoria de conocimiento: indexar archivo tipo tesis, listar, buscar por `q`, borrar por id | Indexado correcto (title=`tesis_demo.md`); `GET /api/knowledge?q=tesis` recupera; `DELETE /api/knowledge/:id` elimina |
| 10 | `POST /api/documents/export` | 200 con `{ ok:false, blocked:true, error: 'Exportación a PDF no disponible: no se encontró libreoffice/soffice en PATH...' }` (honesto: no hay herramienta en este entorno) |
| 11 | store de conversaciones: crear → borrar → `isConversationDeleted` | true; intento de “resucitar” con lista vieja sigue borrada (no reaparece) |
| 12 | Análisis de .md/.csv/.xlsx/.docx/.pptx creados | Ver tabla #3–#6 (kinds y contenidos correctos) |

## Estado honesto / bloqueado (sin afirmaciones inventadas)

- **Vídeo**: no hay ffmpeg/ffprobe ni motor de vídeo configurado; un archivo .mp4 se registra como archivo (tamaño) con nota de que los metadatos requieren ffprobe. No se afirma 8K ni vídeo largo sin verificar el archivo.
- **PDF (lectura)**: sin parser PDF (pypdf/PyPDF2 no instalados); extracción best-effort de strings; `meta.note` lo indica.
- **.doc (Word 97), .rar, .7z**: sin herramientas en PATH; reportados como no soportados, no como analizados.
- **Export a PDF (docx/pptx/xlsx→pdf)**: requiere LibreOffice; si no está, el endpoint responde bloqueado honesto.
- **Imágenes 8K**: generación por modelos externos (solo si configuras proveedores); dimensiones verificadas por archivo descargado.
- **Control/firmware de dispositivos**: no implementado; solo asistencia segura (sin acciones destructivas sin autorización).
- **Pornografía/hentai**: no generada ni soportada.

## Cómo usarlo

1. En la sesión Chat, pulsa «Adjuntar archivos» o arrastra archivos sobre el compositor.
2. Los archivos de documento aparecen como chips; pulsa ➤ (o escribe y pulsa Enter) para enviarlos: se suben, se analizan y se agrega el resumen al mensaje; se guardan en «🧠 Memoria conocimiento».
3. Para trabajar sobre una tesis o documento que vas a modificar, usa `POST /api/files/copy` (o el análisis automático para nombres con "tesis"/`.tex`): la copia queda en `Proyectos/_tmp/` y el original no cambia.
4. Para crear documentos desde el chat/CLI, usa `POST /api/documents/create` con el `kind` y la spec correspondiente.
