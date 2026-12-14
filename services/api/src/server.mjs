import express from 'express';
import cors from 'cors';
import multer from 'multer';
import JSZip from 'jszip';
import fs from 'node:fs';
import path from 'node:path';
import { cfg, providers, store, nowISO, newId, SLUG, safeJoin, detectTools, modelInventory, PROJECTS_ROOT, ROOT, supabaseSync } from './lib.mjs';
import { buildMinecraftAddon, buildSkeleton, electricalCalc, arduinoSketch } from './generators.mjs';
import { spawn } from 'node:child_process';
import { llmCandidates, chatWithFallback, generateImage, generateVideo, generateThreeD, providerSummary, kokoroLocalInfo, imageCandidates, videoCandidates, threeDCandidates } from './providers.mjs';

const app = express();
app.use(cors({ origin: true }));
app.use(express.json({ limit: '2mb' }));

const WELCOME_DEFAULT = '¡Oh, mi gran señor todopoderoso, creador de toda la programación de la Dark Web! Espero su mensaje, mi sabio señor';
const settings = () => ({ welcome: WELCOME_DEFAULT, voice: 'ef_dora', ...(store.settings() || {}) });

function addTask(t) {
  const tasks = store.tasks();
  const task = { id: newId(), status: 'queued', attempts: 0, createdAt: nowISO(), ...t };
  tasks.unshift(task); store.saveTasks(tasks.slice(0, 500));
  return task;
}
function patchTask(id, patch) {
  const tasks = store.tasks(); const t = tasks.find((x) => x.id === id);
  if (t) { Object.assign(t, patch, { updatedAt: nowISO() }); store.saveTasks(tasks); }
  return t;
}
function replyLocal(text, sessionKind) {
  const low = text.toLowerCase();
  const has = (...w) => w.some((x) => low.includes(x));
  if (has('minecraft', 'bedrock', 'mcpack', 'mcaddon', 'addon')) return { source: 'airi-local', reply: 'Mi señor, puedo generarle el complemento Bedrock ahora mismo: ve a la Sesión 1 → «Complemento Minecraft Bedrock», dime nombre de la criatura, salud y daño, y descargará el .mcaddon listo para instalar. ¿Desea hostil o pacífica?', task: addTask({ type: 'plan-minecraft', sessionKind, prompt: text, status: 'completed', result: 'Guía Bedrock preparada' }) };
  if (has('plano', 'electr', 'circuito', 'voltaje', 'invento')) return { source: 'airi-local', reply: 'Mi señor, en la Sesión 3 genero el plano por piezas numeradas (01, 02… + completo), con lista de materiales y memoria técnica. Necesito que usted introduzca voltajes/corrientes reales: yo no invento valores eléctricos. Dígame título y componentes.', task: addTask({ type: 'plan-blueprint', sessionKind, prompt: text, status: 'completed', result: 'Guía de plano preparada' }) };
  if (has('arduino', 'esp32', 'firmware', 'inyectar', 'programar placa', 'codigo para')) return { source: 'airi-local', reply: 'Mi señor, en la Sesión 4 genero el sketch (Arduino/ESP32), detecto herramientas (PlatformIO/arduino-cli) y puertos COM. Antes de cargar nada, confirmamos modelo, voltaje y con su permiso. Dígame placa y qué debe hacer.', task: addTask({ type: 'plan-inject', sessionKind, prompt: text, status: 'completed', result: 'Guía de inyección preparada' }) };
  if (has('imagen', 'foto', 'dibuj', 'video', 'vídeo', 'clip')) return { source: 'airi-local', reply: 'Mi señor, preparé su prompt visual estructurado (visible en tareas). La generación con FLUX.1-schnell / LTX-2.3 necesita el servidor de inferencia externo configurado en .env (IMAGE_API_URL / VIDEO_API_URL); en cuanto exista, se ejecuta y el resultado aparece en la Sesión 2. Prompt guardado: «' + text + '»', task: addTask({ type: has('video', 'vídeo', 'clip') ? 'generate-video' : 'generate-image', sessionKind, prompt: text, status: imageCandidates().length || videoCandidates().length ? 'queued' : 'needs-provider', result: 'Prompt visual estructurado por Airi' }) };
  if (has('juego', 'game', 'unity', 'videojuego')) return { source: 'airi-local', reply: 'Mi señor, construyo su videojuego: en la Sesión 1 elija género (2D/3D/RPG…), controles (teclado, ratón, mando…), jugadores y motor (Unity 6 o Web). Le genero el esqueleto real con scripts y el informe de requisitos. Si quiere un personaje 3D, TRELLIS.2 lo genera en el servidor 3D configurado.', task: addTask({ type: 'plan-game', sessionKind, prompt: text, status: 'completed', result: 'Plan de juego con controles y jugadores' }) };
  if (has('hola', 'bienven', 'buenas', 'airi')) return { source: 'airi-local', reply: settings().welcome };
  return { source: 'airi-local', reply: 'Mi señor, le escucho. Puedo crearle videojuegos y complementos Minecraft (Sesión 1), imágenes y vídeos (Sesión 2), planos eléctricos por piezas (Sesión 3) y código para Arduino/ESP32 (Sesión 4). Dígame qué construimos y coordino a los agentes. Nota: ningún modelo de IA externo está configurado todavía (.env), así que genero con mis herramientas locales reales y dejo la IA grande en cola hasta que conecte su servidor.', task: addTask({ type: 'chat-local', sessionKind, prompt: text, status: 'completed' }) };
}

function pubProviders() {
  const s = providerSummary();
  return { providers: { llm: Boolean(s.llm), image: Boolean(s.image), video: Boolean(s.video), threeD: Boolean(s.threeD), tts: Boolean(s.tts?.available), supabase: providers.supabase }, providersDetail: s };
}
app.get('/api/health', (_req, res) => res.json({ ok: true, app: 'MY_IA', version: '0.1.0', supabaseConfigured: providers.supabase, ...pubProviders(), time: nowISO() }));
app.get('/api/config', (_req, res) => { const p = pubProviders(); res.json({ supabaseConfigured: providers.supabase, ...p, llmModel: p.providersDetail.llm?.model || cfg.llmModel, settings: settings(), supabase: providers.supabase ? { url: cfg.supabaseUrl, anonKey: cfg.supabaseAnon } : null }); });
app.get('/api/providers', (_req, res) => res.json(providerSummary()));
app.get('/api/settings', (_req, res) => res.json(settings()));
app.put('/api/settings', (req, res) => { const s = { ...settings(), ...(req.body || {}) }; if (typeof s.welcome === 'string') s.welcome = s.welcome.slice(0, 300); store.saveSettings(s); res.json(s); });

app.post('/api/chat', async (req, res) => {
  const { message = '', sessionKind = 'build', conversationId = '' } = req.body || {};
  const text = String(message).slice(0, 8000).trim();
  if (!text) return res.status(400).json({ error: 'Mensaje vacío' });
  const convs = store.conversations();
  let conv = convs.find((c) => c.id === conversationId);
  if (!conv) { conv = { id: newId(), sessionKind, title: text.slice(0, 60), messages: [], createdAt: nowISO() }; convs.unshift(conv); }
  conv.messages.push({ role: 'user', content: text, at: nowISO() });
  let out;
  if (llmCandidates().length) {
    try {
      const messages = [
        { role: 'system', content: 'Eres Airi, asistente principal de MY_IA. Sirves a tu señor con respeto y precisión. Coordinas agentes de programación, 3D, visual y técnico. Nunca inventes valores eléctricos ni afirmes haber validado físicamente un diseño. Habla en español salvo petición contraria.' },
        ...conv.messages.slice(-12).map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content })),
      ];
      const r = await chatWithFallback(messages);
      out = { source: 'llm-provider', reply: r.reply, task: addTask({ type: 'chat-llm', sessionKind, prompt: text, status: 'completed', result: `${r.providerLabel} · ${r.model}`, provider: r.provider }) };
    } catch (e) {
      out = { source: 'airi-local', reply: `Mi señor, ningún proveedor LLM respondió (${e.message}). Sigo con mis herramientas locales: ${replyLocal(text, sessionKind).reply}`, task: addTask({ type: 'chat-llm-failed', sessionKind, prompt: text, status: 'failed', error: String(e.message) }) };
    }
  } else out = replyLocal(text, sessionKind);
  conv.messages.push({ role: 'airi', content: out.reply, source: out.source, at: nowISO() });
  conv.updatedAt = nowISO(); store.saveConversations(convs.slice(0, 100));
  res.json({ conversationId: conv.id, ...out });
});
app.get('/api/conversations', (_req, res) => res.json(store.conversations().map(({ messages, ...c }) => ({ ...c, count: messages.length }))));
app.get('/api/conversations/:id', (req, res) => { const c = store.conversations().find((x) => x.id === req.params.id); c ? res.json(c) : res.status(404).json({ error: 'Conversación no encontrada' }); });

app.get('/api/tasks', (_req, res) => res.json(store.tasks().slice(0, 100)));
app.post('/api/tasks', (req, res) => {
  const { type = 'manual', prompt = '', sessionKind = 'build', params = {} } = req.body || {};
  const has = type === 'generate-image' ? imageCandidates().length : type === 'generate-video' ? videoCandidates().length : type === 'generate-3d' ? threeDCandidates().length : llmCandidates().length;
  res.status(201).json(addTask({ type, prompt: String(prompt).slice(0, 4000), sessionKind, params, status: has ? 'queued' : 'needs-provider' }));
});

// --- Generadores reales
app.post('/api/generators/minecraft', async (req, res) => {
  const b = req.body || {};
  const identifier = String(b.identifier || 'criatura_myia').toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 40) || 'criatura_myia';
  const name = String(b.name || 'MY_IA Bedrock').slice(0, 60);
  const { mcaddon, mcpack } = await buildMinecraftAddon({
    name, creatureName: String(b.creatureName || 'Criatura MY_IA').slice(0, 60), identifier,
    health: Math.min(500, Math.max(1, Number(b.health) || 20)), damage: Math.min(100, Math.max(0, Number(b.damage) || 3)),
    color: String(b.color || '#4080ff'), hostile: b.hostile !== false,
  });
  const zipName = `${SLUG(name)}.mcaddon`;
  res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);
  res.setHeader('Content-Type', 'application/zip');
  res.send(mcaddon);
});
app.post('/api/generators/skeleton', async (req, res) => {
  const b = req.body || {};
  const { buffer } = await buildSkeleton({ projectName: String(b.projectName || 'Proyecto MY_IA').slice(0, 80), engine: b.engine === 'web' ? 'web' : 'unity', genre: String(b.genre || '2d'), controls: Array.isArray(b.controls) ? b.controls.slice(0, 8) : [], players: Math.min(4, Math.max(1, Number(b.players) || 1)) });
  res.setHeader('Content-Disposition', `attachment; filename="${SLUG(b.projectName || 'proyecto')}-esqueleto.zip"`);
  res.send(buffer);
});
app.post('/api/electrical/calc', (req, res) => {
  const out = electricalCalc(req.body || {});
  out.error ? res.status(400).json(out) : res.json(out);
});
app.post('/api/generators/arduino', (req, res) => {
  const b = req.body || {};
  const sk = arduinoSketch({ board: String(b.board || 'Arduino Uno'), title: String(b.title || 'Proyecto MY_IA').slice(0, 60), ledPin: b.ledPin, sensorPin: b.sensorPin, sensorType: String(b.sensorType || 'analógico'), baud: b.baud, intervalMs: b.intervalMs });
  res.json(sk);
});

// --- Proyectos (carpetas propias dentro de Proyectos\)
app.get('/api/projects', (_req, res) => res.json(store.projects()));
app.post('/api/projects', async (req, res) => {
  const b = req.body || {};
  const name = String(b.name || 'Proyecto sin título').trim().slice(0, 100);
  const proj = { id: newId(), name, kind: b.kind || 'game', sessionKind: b.sessionKind || 'build', engine: b.engine || 'unity', genre: b.genre || '2d', controls: Array.isArray(b.controls) ? b.controls : [], players: Number(b.players) || 1, status: 'draft', createdAt: nowISO(), updatedAt: nowISO() };
  const dirName = `${SLUG(name)}-${proj.id.slice(0, 8)}`;
  const dest = safeJoin(PROJECTS_ROOT, dirName);
  if (!dest) return res.status(400).json({ error: 'Ruta de proyecto no válida' });
  for (const sub of ['fuentes', 'modelos3d', 'texturas', 'imagenes', 'videos', 'scripts', 'docs', 'exports', 'versiones']) fs.mkdirSync(path.join(dest, sub), { recursive: true });
  fs.writeFileSync(path.join(dest, 'README.md'), `# ${name}\n\nCreado por MY_IA · ${proj.createdAt}\nMotor: ${proj.engine} · Género: ${proj.genre} · Jugadores: ${proj.players}\nControles: ${proj.controls.join(', ') || '—'}\n`);
  proj.folder = dirName;
  const all = store.projects(); all.unshift(proj); store.saveProjects(all);
  supabaseSync('projects', { name: proj.name, kind: proj.kind, session_kind: proj.sessionKind, engine: proj.engine, genre: proj.genre, players: proj.players, controls: proj.controls });
  res.status(201).json(proj);
});
app.get('/api/projects/:id', (req, res) => { const p = store.projects().find((x) => x.id === req.params.id); p ? res.json(p) : res.status(404).json({ error: 'Proyecto no encontrado' }); });
app.patch('/api/projects/:id', (req, res) => {
  const all = store.projects(); const p = all.find((x) => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: 'Proyecto no encontrado' });
  Object.assign(p, req.body || {}, { id: p.id, updatedAt: nowISO() }); store.saveProjects(all); res.json(p);
});
app.post('/api/projects/:id/duplicate', (req, res) => {
  const all = store.projects(); const p = all.find((x) => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: 'Proyecto no encontrado' });
  const copy = { ...p, id: newId(), name: `${p.name} (copia)`, status: 'draft', createdAt: nowISO(), updatedAt: nowISO(), folder: '' };
  const dest = safeJoin(PROJECTS_ROOT, `${SLUG(copy.name)}-${copy.id.slice(0, 8)}`);
  fs.mkdirSync(dest, { recursive: true });
  if (p.folder && fs.existsSync(path.join(PROJECTS_ROOT, p.folder))) fs.cpSync(path.join(PROJECTS_ROOT, p.folder), dest, { recursive: true });
  copy.folder = path.basename(dest); all.unshift(copy); store.saveProjects(all); res.status(201).json(copy);
});
app.delete('/api/projects/:id', (req, res) => {
  if (req.body?.confirm !== true) return res.status(400).json({ error: 'Se requiere {"confirm":true}. El proyecto irá a Proyectos/_papelera (no se borra nada de forma permanente desde la API).' });
  const all = store.projects(); const idx = all.findIndex((x) => x.id === req.params.id);
  if (idx < 0) return res.status(404).json({ error: 'Proyecto no encontrado' });
  const [p] = all.splice(idx, 1); store.saveProjects(all);
  if (p.folder) { const src = safeJoin(PROJECTS_ROOT, p.folder); const trash = path.join(PROJECTS_ROOT, '_papelera'); fs.mkdirSync(trash, { recursive: true }); if (src && fs.existsSync(src)) fs.renameSync(src, path.join(trash, `${p.folder}-${Date.now()}`)); }
  res.json({ ok: true, trashed: p.name });
});

// --- Archivos
const BLOCKED_EXT = /\.(exe|msi|bat|cmd|ps1|scr|com|dll|jar)$/i;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: cfg.maxUploadMB * 1024 * 1024 } });
app.post('/api/files/upload', upload.array('files', 20), (req, res) => {
  if (!req.files?.length) return res.status(400).json({ error: 'No llegó ningún archivo' });
  const projectId = String(req.body?.projectId || 'inbox');
  const saved = [];
  for (const f of req.files) {
    if (BLOCKED_EXT.test(f.originalname)) return res.status(400).json({ error: `Extensión no permitida por seguridad: ${f.originalname}` });
    const rel = path.join('_uploads', SLUG(projectId), `${Date.now()}-${SLUG(path.parse(f.originalname).name)}${path.parse(f.originalname).ext}`);
    const dest = safeJoin(PROJECTS_ROOT, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, f.buffer);
    saved.push({ name: f.originalname, size: f.size, mime: f.mimetype, stored: rel.replace(/\\/g, '/'), url: `/api/files/download?path=${encodeURIComponent(rel.replace(/\\/g, '/'))}` });
  }
  res.status(201).json({ files: saved });
});
app.get('/api/files/download', (req, res) => {
  const dest = safeJoin(PROJECTS_ROOT, String(req.query.path || ''));
  if (!dest || !fs.existsSync(dest) || !fs.statSync(dest).isFile()) return res.status(404).json({ error: 'Archivo no encontrado' });
  res.download(dest, path.basename(dest));
});
app.post('/api/files/zip', async (req, res) => {
  const files = Array.isArray(req.body?.files) ? req.body.files.slice(0, 100) : [];
  const zip = new JSZip();
  for (const rel of files) { const dest = safeJoin(PROJECTS_ROOT, String(rel)); if (dest && fs.existsSync(dest) && fs.statSync(dest).isFile()) zip.file(path.basename(dest), fs.readFileSync(dest)); }
  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  res.setHeader('Content-Disposition', 'attachment; filename="MY_IA_descarga.zip"'); res.send(buf);
});

// --- Media / 3D: proxy honesto a tu servidor de inferencia
app.post('/api/media/generate', async (req, res) => {
  const b = req.body || {};
  const kind = b.kind === 'video' ? 'video' : 'image';
  const candidates = kind === 'video' ? videoCandidates() : imageCandidates();
  const task = addTask({ type: `generate-${kind}`, sessionKind: 'media', prompt: String(b.prompt || '').slice(0, 2000), params: b.params || {}, status: candidates.length ? 'running' : 'needs-provider' });
  if (!candidates.length) return res.status(202).json({ task, error: 'needs-provider: MY_IA no tiene clave de proveedor para esto todavía. Añade FAL_KEY, DEEPINFRA_API_KEY, REPLICATE_API_TOKEN o IMAGE_API_URL/VIDEO_API_URL en .env (decisión en Docs/05; crear la cuenta/clave es tu paso, sin pagos hasta que generes). El prompt quedó guardado.' });
  try {
    const out = kind === 'video' ? await generateVideo({ prompt: b.prompt, params: b.params || {} }) : await generateImage({ prompt: b.prompt, params: b.params || {} });
    if (out.buffer) {
      const ext = kind === 'video' ? 'mp4' : (out.contentType || '').includes('png') ? 'png' : 'jpg';
      const rel = path.join('_media', `${task.id}.${ext}`); const dest = safeJoin(PROJECTS_ROOT, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, out.buffer);
      const fileUrl = `/api/files/download?path=${encodeURIComponent(rel.replace(/\\/g, '/'))}`;
      patchTask(task.id, { status: 'completed', provider: out.provider, result: { url: fileUrl, provider: out.providerLabel } });
      return res.json({ task: patchTask(task.id, {}), url: fileUrl, provider: out.provider });
    }
    patchTask(task.id, { status: 'completed', provider: out.provider, result: { url: out.url, provider: out.providerLabel } });
    res.json({ task: patchTask(task.id, {}), url: out.url, provider: out.provider });
  } catch (e) { patchTask(task.id, { status: 'failed', error: String(e.message) }); res.status(502).json({ task: patchTask(task.id, {}), error: e.message }); }
});
app.post('/api/three-d/generate', async (req, res) => {
  const b = req.body || {};
  const candidates = threeDCandidates();
  const task = addTask({ type: 'generate-3d', sessionKind: 'build', prompt: String(b.prompt || ''), params: b.params || {}, status: candidates.length ? 'running' : 'needs-provider' });
  if (!candidates.length) return res.status(202).json({ task, error: 'needs-provider: TRELLIS.2 requiere FAL_KEY, RUNWARE_API_KEY o THREE_D_API_URL en .env (ver Docs/05).' });
  try {
    const out = await generateThreeD({ prompt: b.prompt || '', imageUrl: b.imageUrl || b.params?.imageUrl || '', params: b.params || {} });
    patchTask(task.id, { status: 'completed', provider: out.provider, result: { url: out.url, provider: out.providerLabel } });
    res.json({ task: patchTask(task.id, {}), url: out.url, provider: out.provider });
  } catch (e) { patchTask(task.id, { status: 'failed', error: String(e.message) }); res.status(502).json({ task: patchTask(task.id, {}), error: e.message }); }
});

// --- Voz, modelos, herramientas
let kokoroChild = null;
async function kokoroHealthy(base) {
  try { const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(2000) }); return r.ok; } catch { return false; }
}
async function ensureKokoro() {
  const base = cfg.ttsUrl || 'http://127.0.0.1:8010';
  if (await kokoroHealthy(base)) return base;
  if (cfg.ttsUrl) return null; // URL externa explícita caída: no se inventa otra
  const local = kokoroLocalInfo();
  if (!local.available) return null;
  if (!kokoroChild) {
    kokoroChild = spawn(local.python, ['-m', 'uvicorn', 'app:app', '--host', '127.0.0.1', '--port', '8010'], { cwd: local.serviceDir, windowsHide: true, stdio: 'ignore' });
    kokoroChild.on('exit', () => { kokoroChild = null; });
  }
  for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 1000)); if (await kokoroHealthy(base)) return base; }
  return null;
}
app.post('/api/tts', async (req, res) => {
  const text = String(req.body?.text || '').slice(0, 1200);
  if (!text) return res.status(400).json({ error: 'Texto vacío' });
  const base = await ensureKokoro();
  if (!base) return res.status(503).json({ code: 'tts-unavailable', fallback: 'speechSynthesis', error: 'Kokoro local no disponible todavía (venv/modelos en services/tts-kokoro). En la web se usa la voz femenina del navegador.' });
  try {
    const r = await fetch(`${base}/tts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, voice: req.body?.voice || settings().voice, lang: req.body?.lang || 'es' }), signal: AbortSignal.timeout(180000) });
    if (!r.ok) throw new Error(`TTS HTTP ${r.status}`);
    res.setHeader('Content-Type', r.headers.get('content-type') || 'audio/wav');
    res.setHeader('X-MYIA-TTS', base.includes('8010') && !cfg.ttsUrl ? 'kokoro-local' : 'tts-externo');
    res.send(Buffer.from(await r.arrayBuffer()));
  } catch (e) { res.status(503).json({ code: 'tts-unavailable', fallback: 'speechSynthesis', error: e.message }); }
});
app.get('/api/models/inventory', (_req, res) => res.json(modelInventory()));
app.get('/api/tools/detect', async (_req, res) => res.json(await detectTools()));

// Web compilada (producción/Electron la sirve el propio backend si existe)
const webDist = process.env.MYIA_WEB_DIST || path.join(ROOT, 'apps', 'web', 'dist');
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get('*', (req, res, next) => { if (req.path.startsWith('/api/')) return next(); res.sendFile(path.join(webDist, 'index.html')); });
}

app.use((err, _req, res, _next) => { console.error('[MY_IA API]', err.message); res.status(err.status || 500).json({ error: err.message || 'Error interno' }); });
app.listen(cfg.port, '127.0.0.1', () => console.log(`[MY_IA API] http://127.0.0.1:${cfg.port} · Supabase: ${providers.supabase ? 'configurado' : 'modo local'} · LLM: ${providerSummary().llm?.label || 'sin proveedor (Airi local)'} · Voz: ${providerSummary().tts.label}`));
