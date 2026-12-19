import express from 'express';
import cors from 'cors';
import multer from 'multer';
import JSZip from 'jszip';
import fs from 'node:fs';
import path from 'node:path';
import { cfg, providers, store, nowISO, newId, SLUG, safeJoin, detectTools, modelInventory, PROJECTS_ROOT, ROOT, supabaseSync } from './lib.mjs';
import { buildMinecraftAddon, buildSkeleton, electricalCalc, arduinoSketch } from './generators.mjs';
import { spawn } from 'node:child_process';
import { llmCandidates, chatWithFallback, generateImage, generateVideo, generateThreeD, providerSummary, kokoroLocalInfo, imageCandidates, videoCandidates, threeDCandidates, modelStates, testModel, setModelEnabled, registerModelKey, generateModelKey, getKeyStatus, verifyModelKey } from './providers.mjs';
import crypto from 'node:crypto';
import { createRelay } from './relay.mjs';
let relay = null;

const app = express();
app.use(cors({ origin: true }));
app.use(express.json({ limit: '2mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));

const WELCOME_DEFAULT = '¡Oh, mi gran señor todopoderoso, creador de toda la programación de la Dark Web! Espero su mensaje, mi sabio señor';
const settings = () => ({ welcome: WELCOME_DEFAULT, voice: 'ef_dora', ...(store.settings() || {}) });

/* Repara mojibake UTF-8 típico (p. ej. 'caracterÃ­sticas' -> 'características') sin tocar texto ya correcto */
function fixUtf8(s) {
  const str = String(s ?? '');
  try { return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(str, 'latin1')); } catch { return str; }
}

function addTask(t) {
  const tasks = store.tasks();
  const task = { id: newId(), status: 'queued', attempts: 0, priority: 'P2', createdAt: nowISO(), ...t };
  tasks.unshift(task); store.saveTasks(tasks.slice(0, 500));
  return task;
}
function patchTask(id, patch) {
  const tasks = store.tasks(); const t = tasks.find((x) => x.id === id);
  if (t) { Object.assign(t, patch, { updatedAt: nowISO() }); store.saveTasks(tasks); }
  return t;
}
function planGameTasks(text, sessionKind) {
  const main = addTask({ type: 'plan-game', sessionKind, prompt: text, status: 'completed', priority: 'P1', agent: 'airi-coordinadora', result: 'Plan del coordinador' });
  const steps = [main];
  const push = (t) => steps.push(addTask({ ...t, parentId: main.id, sessionKind, prompt: text }));
  try {
    const gemma = modelStates().find((s) => s.id === 'gemma');
    if (gemma?.local) push({ type: 'coordinate', agent: 'gemma-4-coordinador', model: 'Gemma-4-E4B-it', priority: 'P1', status: 'needs-provider', result: 'Coordinación y razonamiento (requiere motor Gemma configurado: endpoint llama.cpp/transformers o proveedor)' });
  } catch { /* noop */ }
  push({ type: 'code', agent: 'agente-programacion', model: 'Qwen3-Coder-Next', priority: 'P1', status: llmCandidates().length ? 'queued' : 'needs-provider', result: 'Programación del juego' });
  if (/personaje|criatura|3d|drag[oó]n|monstruo|mascota/.test(text.toLowerCase())) push({ type: 'generate-3d', agent: 'agente-3d', model: 'TRELLIS.2', priority: 'P2', status: threeDCandidates().length ? 'queued' : 'needs-provider', result: 'Recursos 3D del personaje/criatura' });
  if (/imagen|textura|personaje|escenario|sprite|fondo/.test(text.toLowerCase())) push({ type: 'generate-image', agent: 'agente-visual', model: 'FLUX.1-schnell', priority: 'P2', status: imageCandidates().length ? 'queued' : 'needs-provider', result: 'Imágenes y texturas' });
  if (/\bvideo\b|\bvídeo\b|escena|tr[aá]iler|cinem[aá]tica/.test(text.toLowerCase())) push({ type: 'generate-video', agent: 'agente-visual', model: 'LTX-2.3', priority: 'P3', status: videoCandidates().length ? 'queued' : 'needs-provider', result: 'Vídeo/escenas' });
  return steps;
}
function replyLocal(text, sessionKind) {
  const low = text.toLowerCase();
  const has = (...w) => w.some((x) => low.includes(x));
  if (has('minecraft', 'bedrock', 'mcpack', 'mcaddon', 'addon')) return { source: 'airi-local', reply: sessionKind === 'minecraft' ? 'Mi señor, está en la sesión 🧊 Cuerpo Minecraft: dime nombre de la criatura/personaje, salud, daño y color, y te genero el .mcaddon (o el .mcpack de solo recursos). Si me adjuntas imágenes, las uso como referencia de color/estilo.' : 'Mi señor, para Minecraft Bedrock está la sesión 🧊 Cuerpo Minecraft: ahí genero el .mcaddon con nombre de criatura, salud, daño y color, listo para instalar. ¿Desea hostil o pacífica?', task: addTask({ type: 'plan-minecraft', sessionKind, prompt: text, status: 'completed', result: 'Guía Bedrock preparada' }) };
  if (has('plano', 'electr', 'circuito', 'voltaje', 'invento')) return { source: 'airi-local', reply: 'Mi señor, en la Sesión 3 genero el plano por piezas numeradas (01, 02… + completo), con lista de materiales y memoria técnica. Necesito que usted introduzca voltajes/corrientes reales: yo no invento valores eléctricos. Dígame título y componentes.', task: addTask({ type: 'plan-blueprint', sessionKind, prompt: text, status: 'completed', result: 'Guía de plano preparada' }) };
  if (has('arduino', 'esp32', 'firmware', 'inyectar', 'programar placa', 'codigo para')) return { source: 'airi-local', reply: 'Mi señor, en la Sesión 4 genero el sketch (Arduino/ESP32), detecto herramientas (PlatformIO/arduino-cli) y puertos COM. Antes de cargar nada, confirmamos modelo, voltaje y con su permiso. Dígame placa y qué debe hacer.', task: addTask({ type: 'plan-inject', sessionKind, prompt: text, status: 'completed', result: 'Guía de inyección preparada' }) };
  if (!has('juego', 'videojuego', 'game', 'unity') && has('imagen', 'foto', 'dibuj', 'video', 'vídeo', 'clip')) return { source: 'airi-local', reply: 'Mi señor, preparé su prompt visual estructurado (visible en tareas). La generación con FLUX.1-schnell / LTX-2.3 necesita el servidor de inferencia externo configurado en .env (IMAGE_API_URL / VIDEO_API_URL); en cuanto exista, se ejecuta y el resultado aparece en la Sesión 2. Prompt guardado: «' + text + '»', task: addTask({ type: has('video', 'vídeo', 'clip') ? 'generate-video' : 'generate-image', sessionKind, prompt: text, status: imageCandidates().length || videoCandidates().length ? 'queued' : 'needs-provider', result: 'Prompt visual estructurado por Airi' }) };
  if (has('juego', 'game', 'unity', 'videojuego')) {
    const steps = planGameTasks(text, sessionKind);
    const plan = steps.filter((s) => s.id !== steps[0].id).map((s) => `· ${s.agent} (${s.model}): ${s.status}`).join('\n');
    return { source: 'airi-local', reply: `Mi señor, coordiné el equipo para su videojuego (tareas en la cola, con prioridad):\n${plan}\nLos que digan needs-provider se ejecutarán al poner la clave de su proveedor en .env. Complete género/controles/jugadores en la Sesión 1 y le genero el esqueleto real.`, task: steps[0], steps };
  }
  if (has('hola', 'bienven', 'buenas', 'airi')) return { source: 'airi-local', reply: sessionKind === 'build' ? 'Hola, soy Airi. Pídeme un modelo 3D o adjunta imágenes y lo construimos en el Visor.' : settings().welcome };
  return { source: 'airi-local', reply: 'Mi señor, le escucho. Puedo crearle videojuegos y complementos Minecraft (Sesión 1), imágenes y vídeos (Sesión 2), planos eléctricos por piezas (Sesión 3) y código para Arduino/ESP32 (Sesión 4). Dígame qué construimos y coordino a los agentes. Nota: ningún modelo de IA externo está configurado todavía (.env), así que genero con mis herramientas locales reales y dejo la IA grande en cola hasta que conecte su servidor.', task: addTask({ type: 'chat-local', sessionKind, prompt: text, status: 'completed' }) };
}

function pubProviders() {
  const s = providerSummary();
  return { providers: { llm: Boolean(s.llm), image: Boolean(s.image), video: Boolean(s.video), threeD: Boolean(s.threeD), tts: Boolean(s.tts?.available), supabase: providers.supabase }, providersDetail: s, relay: relay ? { configured: relay.state.configured, connected: relay.state.connected } : { configured: false, connected: false } };
}
app.get('/api/health', (_req, res) => res.json({ ok: true, app: 'MY_IA', version: '0.1.0', supabaseConfigured: providers.supabase, ...pubProviders(), time: nowISO() }));
app.get('/api/config', (_req, res) => { const p = pubProviders(); res.json({ supabaseConfigured: providers.supabase, ...p, llmModel: p.providersDetail.llm?.model || cfg.llmModel, settings: settings(), supabase: providers.supabase ? { url: cfg.supabaseUrl, anonKey: cfg.supabaseAnon } : null }); });
app.get('/api/providers', (_req, res) => res.json(providerSummary()));
app.get('/api/models/states', (_req, res) => res.json(modelStates()));
app.post('/api/models/:id/test', async (req, res) => {
  try { const result = await testModel(req.params.id); res.json({ result, states: modelStates() }); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
app.post('/api/models/:id/enable', (req, res) => {
  try {
    const kindOf = (t) => t.type === 'generate-image' ? 'image' : t.type === 'generate-video' ? 'video' : t.type === 'generate-3d' ? 'threeD' : 'llm';
    const running = store.tasks().filter((t) => !['completed', 'failed', 'cancelled'].includes(t.status) && kindOf(t) === req.params.id).length;
    const state = setModelEnabled(req.params.id, req.body?.enabled !== false);
    try { relay?.broadcastState(); } catch { /* noop */ }
    res.json({ state, running });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
const KEYMAP = { openrouter: 'OPENROUTER_API_KEY', fal: 'FAL_KEY', deepinfra: 'DEEPINFRA_API_KEY', replicate: 'REPLICATE_API_TOKEN', runware: 'RUNWARE_API_KEY', together: 'TOGETHER_API_KEY' };
const ENV_FILE = path.join(ROOT, '.env');
function writeEnvVar(name, value) {
  let cur = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf8') : '';
  const re = new RegExp(`^${name}=.*$`, 'm');
  cur = re.test(cur) ? cur.replace(re, `${name}=${value}`) : cur + (cur && !cur.endsWith('\n') ? '\n' : '') + `${name}=${value}\n`;
  fs.writeFileSync(ENV_FILE, cur); process.env[name] = value;
}
function deleteEnvVar(name) {
  if (fs.existsSync(ENV_FILE)) { const cur = fs.readFileSync(ENV_FILE, 'utf8').replace(new RegExp(`^${name}=.*$`, 'm'), `${name}=`); fs.writeFileSync(ENV_FILE, cur); }
  delete process.env[name];
}
app.post('/api/providers/keys', (req, res) => {
  const envName = KEYMAP[String(req.body?.provider || '')];
  const key = String(req.body?.key || '').trim();
  if (!envName) return res.status(400).json({ error: 'Proveedor no reconocido' });
  if (key.length < 8 || /[\s'";]/.test(key)) return res.status(400).json({ error: 'Clave no válida (mínimo 8 caracteres, sin espacios ni comillas).' });
  writeEnvVar(envName, key); // solo en el .env local del servidor; jamás se devuelve por la API
  res.json({ ok: true, provider: req.body.provider, configured: true });
});
app.get('/api/models/:id/key', (req, res) => res.json(getKeyStatus(req.params.id)));
app.post('/api/models/:id/key', (req, res) => {
  try {
    const b = req.body || {};
    if (b.generate) { const plain = generateModelKey(req.params.id); return res.json({ ...getKeyStatus(req.params.id), generatedKey: plain, note: 'Clave generada: se muestra una sola vez en esta máquina; guárdala en tu gestor de contraseñas.' }); }
    if (b.keyHash) registerModelKey(req.params.id, { keyHash: String(b.keyHash) });
    else if (b.key) registerModelKey(req.params.id, { key: String(b.key) });
    else return res.status(400).json({ error: 'Falta key, keyHash o generate:true' });
    res.json(getKeyStatus(req.params.id));
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.delete('/api/providers/keys/:provider', (req, res) => {
  const envName = KEYMAP[req.params.provider];
  if (!envName) return res.status(400).json({ error: 'Proveedor no reconocido' });
  deleteEnvVar(envName);
  res.json({ ok: true, provider: req.params.provider, configured: false });
});
app.get('/api/settings', (_req, res) => res.json(settings()));
app.put('/api/settings', (req, res) => { const s = { ...settings(), ...(req.body || {}) }; if (typeof s.welcome === 'string') s.welcome = s.welcome.slice(0, 300); store.saveSettings(s); res.json(s); });

app.post('/api/chat', async (req, res) => {
  const { message = '', sessionKind = 'build', conversationId = '' } = req.body || {};
  const text = fixUtf8(String(message)).slice(0, 8000).trim();
  if (!text) return res.status(400).json({ error: 'Mensaje vacío' });
  const convs = store.conversations();
  let conv = convs.find((c) => c.id === conversationId);
  if (!conv) { conv = { id: newId(), sessionKind, title: text.slice(0, 60), messages: [], createdAt: nowISO() }; convs.unshift(conv); }
  conv.messages.push({ role: 'user', content: text, at: nowISO() });
  let out;
  if (sessionKind === 'build') {
    try { out = await build3dFromChat(text, String(req.body?.imagePath || ''), { imagePaths: Array.isArray(req.body?.imagePaths) ? req.body.imagePaths.slice(0, 4).map(String) : [], baseTaskId: String(req.body?.baseTaskId || ''), priority: req.body?.priority && typeof req.body.priority === 'object' ? req.body.priority : null }); } catch { out = null; }
  }
  if (!out && llmCandidates().length) {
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
  } else if (!out) out = replyLocal(text, sessionKind);
  conv.messages.push({ role: 'airi', content: out.reply, source: out.source, at: nowISO() });
  conv.updatedAt = nowISO(); store.saveConversations(convs.slice(0, 100));
  res.json({ conversationId: conv.id, ...out });
});
app.get('/api/conversations', (_req, res) => res.json(store.conversations().map(({ messages, ...c }) => ({ ...c, count: messages.length }))));
app.get('/api/conversations/:id', (req, res) => { const c = store.conversations().find((x) => x.id === req.params.id); c ? res.json(c) : res.status(404).json({ error: 'Conversación no encontrada' }); });
app.patch('/api/conversations/:id', (req, res) => {
  const convs = store.conversations();
  const c = convs.find((x) => x.id === req.params.id);
  if (!c) return res.status(404).json({ error: 'Conversación no encontrada' });
  const title = fixUtf8(String(req.body?.title || '')).trim().slice(0, 80);
  if (title) { c.title = title; c.updatedAt = nowISO(); store.saveConversations(convs); }
  const { messages, ...rest } = c;
  res.json({ ...rest, count: messages.length });
});
app.delete('/api/conversations/:id', (req, res) => {
  store.saveConversations(store.conversations().filter((x) => x.id !== req.params.id));
  res.json({ ok: true });
});

app.get('/api/tasks', (_req, res) => res.json(store.tasks().slice(0, 100)));
app.post('/api/tasks', (req, res) => {
  const { type = 'manual', prompt = '', sessionKind = 'build', params = {} } = req.body || {};
  const has = type === 'generate-image' ? imageCandidates().length : type === 'generate-video' ? videoCandidates().length : type === 'generate-3d' ? threeDCandidates().length : llmCandidates().length;
  res.status(201).json(addTask({ type, prompt: String(prompt).slice(0, 4000), sessionKind, params, status: has ? 'queued' : 'needs-provider' }));
});
app.post('/api/tasks/:id/cancel', (req, res) => {
  const t = store.tasks().find((x) => x.id === req.params.id);
  if (!t) return res.status(404).json({ error: 'Tarea no encontrada' });
  if (['completed', 'failed', 'cancelled'].includes(t.status)) return res.status(409).json({ task: t, error: `La tarea ya está ${t.status}` });
  res.json(patchTask(t.id, { status: 'cancelled', result: 'Cancelada por el usuario; el trabajo ya enviado al proveedor no se interrumpe.' }));
});
app.post('/api/tasks/:id/retry', (req, res) => {
  const t = store.tasks().find((x) => x.id === req.params.id);
  if (!t) return res.status(404).json({ error: 'Tarea no encontrada' });
  const has = t.type === 'generate-image' ? imageCandidates().length : t.type === 'generate-video' ? videoCandidates().length : t.type === 'generate-3d' ? threeDCandidates().length : llmCandidates().length;
  res.json(patchTask(t.id, { status: has ? 'queued' : 'needs-provider', attempts: (t.attempts || 0) + 1, error: null }));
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
  const asPack = b.format === 'mcpack';
  const zipName = `${SLUG(name)}${asPack ? '.mcpack' : '.mcaddon'}`;
  res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);
  res.setHeader('Content-Type', 'application/zip');
  res.send(asPack ? mcpack : mcaddon);
});
app.post('/api/generators/skeleton', async (req, res) => {
  const b = req.body || {};
  const { buffer } = await buildSkeleton({ projectName: String(b.projectName || 'Proyecto MY_IA').slice(0, 80), engine: b.engine === 'web' ? 'web' : b.engine === 'android' ? 'android' : 'unity', genre: String(b.genre || '2d'), controls: Array.isArray(b.controls) ? b.controls.slice(0, 8) : [], players: Math.min(4, Math.max(1, Number(b.players) || 1)) });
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
app.post('/api/projects/import-world', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Falta el archivo del mundo (.zip/.mcworld)' });
  try {
    const name = String(req.body?.name || 'mundo-importado').slice(0, 80);
    const zip = await JSZip.loadAsync(req.file.buffer);
    const dest = safeJoin(PROJECTS_ROOT, `${SLUG(name)}-mundo-${newId().slice(0, 8)}`);
    if (!dest) return res.status(400).json({ error: 'Ruta no válida' });
    fs.mkdirSync(dest, { recursive: true });
    let count = 0, total = 0;
    for (const entry of Object.values(zip.files)) {
      if (entry.dir || count >= 5000) continue;
      const data = await entry.async('nodebuffer');
      total += data.length;
      if (total > 1e9) return res.status(413).json({ error: 'Mundo demasiado grande al descomprimir (máx. 1 GB).' });
      const out = safeJoin(dest, entry.name);
      if (!out) continue;
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, data);
      count++;
    }
    const proj = { id: newId(), name: `${name} (mundo importado)`, kind: 'minecraft-world', sessionKind: 'build', engine: 'minecraft-bedrock', genre: 'mundo', controls: [], players: 1, status: 'draft', folder: path.basename(dest), createdAt: nowISO(), updatedAt: nowISO() };
    const allP = store.projects(); allP.unshift(proj); store.saveProjects(allP);
    res.status(201).json({ folder: path.basename(dest), files: count, bytes: total, project: proj, note: 'Copia de trabajo: tu mundo original no se ha tocado.' });
  } catch (e) { res.status(400).json({ error: `No se pudo importar el mundo: ${e.message}` }); }
});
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
app.post('/api/files/zip-folder', async (req, res) => {
  const dest = safeJoin(PROJECTS_ROOT, String(req.body?.folder || ''));
  if (!dest || !fs.existsSync(dest) || !fs.statSync(dest).isDirectory()) return res.status(404).json({ error: 'Carpeta no encontrada en Proyectos' });
  const zip = new JSZip(); let count = 0, total = 0;
  const walk = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (count >= 5000) return; const p = path.join(d, e.name); if (e.isDirectory()) walk(p, `${rel}${e.name}/`); else if (e.isFile()) { const data = fs.readFileSync(p); total += data.length; if (total > 1e9) return; zip.file(`${rel}${e.name}`, data); count++; } } };
  walk(dest, '');
  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  res.setHeader('Content-Disposition', `attachment; filename="${path.basename(dest)}.zip"`); res.send(buf);
});

// --- Media / 3D: proxy honesto a tu servidor de inferencia
app.post('/api/media/generate', async (req, res) => {
  const b = req.body || {};
  const kind = b.kind === 'video' ? 'video' : 'image';
  const presentedKey = String(req.headers['x-myia-api-key'] || '');
  if (presentedKey && !verifyModelKey(kind, presentedKey)) return res.status(401).json({ error: 'Clave API no válida para este modelo (X-MYIA-API-Key).' });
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
  const presentedKey3d = String(req.headers['x-myia-api-key'] || '');
  if (presentedKey3d && !verifyModelKey('threeD', presentedKey3d)) return res.status(401).json({ error: 'Clave API no válida para TRELLIS.2 (X-MYIA-API-Key).' });
  const candidates = threeDCandidates();
  const task = addTask({ type: 'generate-3d', sessionKind: 'build', prompt: String(b.prompt || ''), params: b.params || {}, status: candidates.length ? 'running' : 'needs-provider' });
  if (!candidates.length) {
    if (!findBlender()) return res.status(202).json({ task, error: 'needs-provider: TRELLIS.2 requiere FAL_KEY, RUNWARE_API_KEY o THREE_D_API_URL en .env (ver Docs/05), y Blender no está instalado para el motor local.' });
    try {
      const genRel = `_generados3d/${task.id}`;
      const genAbsDir = safeJoin(PROJECTS_ROOT, genRel);
      fs.mkdirSync(genAbsDir, { recursive: true });
      const imgAbs = b.imagePath ? (safeJoin(PROJECTS_ROOT, String(b.imagePath)) || '') : '';
      await runBlenderOnce({ mode: 'generate', genAbsDir, sourceAbs: '', imageAbs: imgAbs && fs.existsSync(imgAbs) ? imgAbs : '', prompt: String(b.prompt || '') });
      const hasF = (f) => fs.existsSync(path.join(genAbsDir, f));
      const result = { url: relDownload(`${genRel}/modelo.glb`), blendUrl: hasF('proyecto.blend') ? relDownload(`${genRel}/proyecto.blend`) : null, objUrl: hasF('modelo.obj') ? relDownload(`${genRel}/modelo.obj`) : null, fbxUrl: hasF('modelo.fbx') ? relDownload(`${genRel}/modelo.fbx`) : null, provider: 'blender-local', providerLabel: 'Blender local (geometría procedural)', engine: 'Blender local (geometría procedural)', name: String(b.prompt || '').slice(0, 60), mode: 'generate', abs: `${genRel}/modelo.glb` };
      patchTask(task.id, { status: 'completed', provider: 'blender-local', result });
      return res.json({ task: patchTask(task.id, {}), url: result.url, provider: 'blender-local' });
    } catch (e) { patchTask(task.id, { status: 'failed', error: String(e.message) }); return res.status(502).json({ task: patchTask(task.id, {}), error: e.message }); }
  }
  try {
    const out = await generateThreeD({ prompt: b.prompt || '', imageUrl: b.imageUrl || b.params?.imageUrl || '', params: b.params || {} });
    patchTask(task.id, { status: 'completed', provider: out.provider, result: { url: out.url, provider: out.providerLabel } });
    res.json({ task: patchTask(task.id, {}), url: out.url, provider: out.provider });
  } catch (e) { patchTask(task.id, { status: 'failed', error: String(e.message) }); res.status(502).json({ task: patchTask(task.id, {}), error: e.message }); }
});

/* ---------------- Cuerpo 3D: motor local Blender + coordinacion por chat (solo sesion build) ----------------
   Orden real, sin inventar: 1) TRELLIS.2 IA (fal/Runware/custom) si hay clave E imagen de referencia;
   2) Blender local (geometria real GLB/BLEND/OBJ/FBX, rig en humanoides) si esta instalado;
   3) error honesto needs-provider si no hay ninguna de las dos. */
const BLENDER_CANDIDATES = [String.raw`D:\Blender_INSTALADO\blender.exe`, String.raw`C:\Program Files\Blender Foundation\Blender 4.2\blender.exe`, String.raw`C:\Program Files\Blender Foundation\Blender 5.3\blender.exe`];
function findBlender() { return BLENDER_CANDIDATES.find((p) => fs.existsSync(p)) || null; }
function relDownload(rel) { return `/api/files/download?path=${encodeURIComponent(String(rel).replace(/\\/g, '/'))}`; }
function runBlenderOnce({ mode, genAbsDir, sourceAbs, imageAbs, prompt }) {
  return new Promise((resolve, reject) => {
    const exe = findBlender();
    if (!exe) return reject(new Error('Blender no encontrado en este equipo'));
    fs.mkdirSync(genAbsDir, { recursive: true });
    const script = [process.env.MYIA_GEN3D_SCRIPT, path.join(ROOT, 'scripts', 'gen3d_blender.py'), path.join(path.dirname(process.execPath), 'resources', 'gen3d_blender.py')].find((p) => p && fs.existsSync(p)) || path.join(ROOT, 'scripts', 'gen3d_blender.py');
    const args = ['-b', '--factory-startup', '--python', script, '--', mode,
      path.join(genAbsDir, 'modelo.glb'), path.join(genAbsDir, 'proyecto.blend'),
      path.join(genAbsDir, 'modelo.obj'), path.join(genAbsDir, 'modelo.fbx'),
      sourceAbs || '-', imageAbs || '-', String(prompt || '')];
    const child = spawn(exe, args, { windowsHide: true });
    let out = '';
    const timer = setTimeout(() => { try { child.kill(); } catch { /* noop */ } reject(new Error('Blender tardó más de 240 s')); }, 240000);
    child.stdout.on('data', (d) => { out += d; if (out.length > 200000) out = out.slice(-200000); });
    child.stderr.on('data', (d) => { out += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      const glb = path.join(genAbsDir, 'modelo.glb');
      if (code === 0 && fs.existsSync(glb) && fs.statSync(glb).size > 0 && out.includes('GEN3D_OK')) resolve({ out });
      else reject(new Error(`Blender terminó (código ${code}): ${out.split('\n').slice(-6).join(' ').slice(0, 400)}`));
    });
  });
}
function glbStats(abs) {
  try {
    const buf = fs.readFileSync(abs);
    if (buf.toString('ascii', 0, 4) !== 'glTF') return null;
    const clen = buf.readUInt32LE(12);
    const j = JSON.parse(buf.toString('utf8', 20, 20 + clen));
    const boneNames = [];
    for (const s of j.skins || []) for (const ji of (s.joints || []).slice(0, 16)) { const nm = j.nodes?.[ji]?.name; if (nm) boneNames.push(nm); }
    return { meshes: (j.meshes || []).length, materials: (j.materials || []).length, skins: (j.skins || []).length, joints: (j.skins || []).reduce((a, s) => a + (s.joints || []).length, 0), animations: (j.animations || []).length, animationNames: (j.animations || []).map((a) => a.name || 'Animación'), images: (j.images || []).length, meshNames: (j.meshes || []).slice(0, 14).map((m) => m.name || 'Malla'), materialNames: (j.materials || []).slice(0, 10).map((m) => m.name || 'Material'), boneNames };
  } catch { return null; }
}
function latestBuildModel(baseTaskId = '') {
  const pool = store.tasks().filter((x) => x.type === 'generate-3d' && x.sessionKind === 'build' && x.status === 'completed' && x.result?.abs);
  const t = baseTaskId ? (pool.find((x) => x.id === baseTaskId) || pool[0]) : pool[0];
  if (!t) return null;
  const abs = safeJoin(PROJECTS_ROOT, t.result.abs);
  return abs && fs.existsSync(abs) ? { task: t, abs, rel: t.result.abs } : null;
}
/* Hunyuan3D-2.1 remoto: Space oficial de Tencent en Hugging Face (ZeroGPU), endpoint /generation_all (fn_index 5 verificado con gradio_client).
   Sin clave: la cuota gratuita de ZeroGPU puede rechazar tareas largas; el error se propaga tal cual (fallback Blender solo si el coordinador lo decide). */
async function hunyuanRemoteGenerate({ imageAbs }) {
  const HOST = 'https://tencent-hunyuan3d-2-1.hf.space';
  if (!imageAbs || !fs.existsSync(imageAbs)) throw new Error('Hunyuan3D remoto necesita una imagen de referencia');
  const fd = new FormData();
  fd.append('files', new Blob([fs.readFileSync(imageAbs)]), path.basename(imageAbs));
  const up = await fetch(HOST + '/upload', { method: 'POST', body: fd });
  if (!up.ok) throw new Error(`Hunyuan Space upload HTTP ${up.status}`);
  const upJson = await up.json().catch(() => null);
  const uploaded = Array.isArray(upJson) ? upJson[0] : upJson?.[0]?.path || upJson?.path;
  if (!uploaded) throw new Error('Hunyuan Space: respuesta de subida inesperada');
  const session = 'myia' + Date.now();
  const fileData = { path: String(uploaded), meta: { _type: 'gradio.FileData' } };
  const join = await fetch(HOST + '/queue/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fn_index: 5, data: [fileData, null, null, null, null, 12, 5, 1234, 192, true, 4000, false], session_hash: session }) });
  if (!join.ok) throw new Error(`Hunyuan Space queue HTTP ${join.status}: ${(await join.text()).slice(0, 200)}`);
  const stream = await fetch(`${HOST}/queue/data?session_hash=${session}`, { headers: { Accept: 'text/event-stream' } });
  if (!stream.ok || !stream.body) throw new Error(`Hunyuan Space stream HTTP ${stream.status}`);
  const reader = stream.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const deadline = Date.now() + 12 * 60 * 1000;
  while (Date.now() < deadline) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, idx); buf = buf.slice(idx + 2);
      const line = block.split('\n').find((l) => l.startsWith('data: '));
      if (!line) continue;
      let msg; try { msg = JSON.parse(line.slice(6)); } catch { continue; }
      if (msg.msg === 'error') throw new Error('Hunyuan Space: ' + JSON.stringify(msg.output?.error || msg.message || 'error').slice(0, 300));
      if (msg.msg === 'completed' || msg.msg === 'process_completed') {
        const files = (msg.output?.data || []).filter((d) => d && typeof d === 'object' && (d.url || d.path));
        const glb = files.find((d) => String(d.path || d.url || '').toLowerCase().endsWith('.glb')) || files[0];
        if (!glb) throw new Error('Hunyuan Space no devolvió ningún archivo');
        const url = glb.url ? (String(glb.url).startsWith('http') ? glb.url : HOST + glb.url) : `${HOST}/file=${encodeURIComponent(glb.path)}`;
        const dl = await fetch(url);
        if (!dl.ok) throw new Error(`Descarga GLB Hunyuan HTTP ${dl.status}`);
        return Buffer.from(await dl.arrayBuffer());
      }
    }
  }
  throw new Error('Hunyuan Space: tiempo agotado esperando la cola');
}

async function build3dFromChat(text, imagePathRel, opts = {}) {
  const imagePathsIn = Array.isArray(opts.imagePaths) && opts.imagePaths.length ? opts.imagePaths.slice(0, 4).map(String) : (imagePathRel ? [String(imagePathRel)] : []);
  const low = text.toLowerCase();
  const has = (...ws) => ws.some((w) => low.includes(w));
  const subject = has('3d', 'tridimensional', 'modelo', 'personaje', 'gato', 'criatura', 'dragón', 'dragon', 'monstruo', 'mascota', 'humano', 'robot', 'guerrero', 'mago', 'héroe', 'heroe', 'animal', 'perro', 'caballo', 'estructura', 'edificio', 'castillo', 'torre', 'personajes', 'hombre', 'mujer', 'cuerpo', 'atletico', 'atlético', 'musculoso', 'figura humana', 'deportista');
  const createIntent = has('crea', 'crear', 'genera', 'generar', 'hazme', 'haz ', 'hazme', 'diseña', 'disena', 'convierte', 'modela', 'construye', 'prepara un modelo');
  const editIntent = has('cambia', 'modifica', 'agranda', 'achica', 'añade', 'agrega', 'quita', 'pinta', 'colorea', 'viste', 'postura', 'anima', 'agrandar', 'agranda los ojos', 'mueva', 'mueve', 'camina', 'camine', 'corre', 'levanta', 'saluda', 'animar');
  const latest = latestBuildModel(String(opts.baseTaskId || ''));
  let mode = null;
  if (editIntent && latest && !has('otro nuevo', 'desde cero', 'nuevo modelo')) mode = 'edit';
  else if ((createIntent && subject) || has('3d', 'tridimensional') || (imagePathRel && createIntent)) mode = 'generate';
  if (!mode) return null;
  const isFusion = imagePathsIn.length > 1;
  const planTask = addTask({ type: 'coordinate', sessionKind: 'build', prompt: text, status: 'running', agent: 'airi-coordinadora', result: isFusion ? `Plan de fusión: análisis de ${imagePathsIn.length} referencias → rasgos (rostro/pelo/ropa) → geometría (TRELLIS.2 si hay clave; si no Blender) → materiales/rig → exportación GLB/BLEND/OBJ/FBX` : 'Plan: interpretación en el chat → geometría (TRELLIS.2 si hay clave; si no Blender) → materiales/rig → exportación GLB/BLEND/OBJ/FBX' });
  const task = addTask({ type: 'generate-3d', sessionKind: 'build', prompt: text, status: 'running', params: { mode, imagePath: imagePathRel || '', imagePaths: imagePathsIn } });
  const stepAnalysis = addTask({ type: 'coordinate-step', sessionKind: 'build', prompt: text, status: 'running', agent: 'analisis-referencias', result: 'Análisis de las referencias y de la instrucción', parentId: task.id });
  const stepGeometry = addTask({ type: 'coordinate-step', sessionKind: 'build', prompt: text, status: 'queued', agent: 'geometria', result: 'Geometría 3D (TRELLIS.2 remoto si hay clave; si no Blender local)', parentId: task.id });
  const stepRig = addTask({ type: 'coordinate-step', sessionKind: 'build', prompt: text, status: 'queued', agent: 'materiales-rig-export', result: 'Materiales, rig/animación si aplica y exportación GLB/BLEND/OBJ/FBX', parentId: task.id });
  const name = text.slice(0, 60);
  try {
    const genRel = `_generados3d/${task.id}`;
    const genAbsDir = safeJoin(PROJECTS_ROOT, genRel);
    fs.mkdirSync(genAbsDir, { recursive: true });
    const imageAbsList = imagePathsIn.map((p) => safeJoin(PROJECTS_ROOT, p) || '').filter((p) => p && fs.existsSync(p));
    const imageAbs = imageAbsList[0] || '';
    const imageUsable = imageAbs;
    const imageJoined = imageAbsList.join(';');
    patchTask(stepAnalysis.id, { status: 'completed', result: `Referencias utilizables: ${imageAbsList.length} · modo: ${mode}${isFusion ? ' · fusión por rasgos' : ''}` });
    patchTask(stepGeometry.id, { status: 'running' });
    let engine = '';
    let providerName = 'blender-local';
    let usedProvider = null;
    const prefGeo = String(opts.priority?.geometry || 'auto');
    const prefTex = String(opts.priority?.texture || 'auto');
    const wantHunyuan = prefGeo === 'hunyuan3d' || low.includes('hunyuan');
    // 0) Hunyuan3D-2.1 remoto (Space oficial) si es la prioridad elegida o se pide en el mensaje
    if (mode === 'generate' && wantHunyuan && imageUsable && prefGeo !== 'blender' && prefTex !== 'blender') {
      try {
        const glbBuf = await hunyuanRemoteGenerate({ imageAbs: imageUsable });
        const srcGlb = path.join(genAbsDir, 'fuente.glb');
        fs.writeFileSync(srcGlb, glbBuf);
        engine = 'Hunyuan3D-2.1 (GPU remota ZeroGPU vía Space oficial)';
        providerName = 'hunyuan3d';
        usedProvider = 'hunyuan3d';
        if (findBlender()) await runBlenderOnce({ mode: 'edit', genAbsDir, sourceAbs: srcGlb, imageAbs: '', prompt: '' });
        else fs.copyFileSync(srcGlb, path.join(genAbsDir, 'modelo.glb'));
      } catch (e) { engine = ''; /* recuperación: sigue TRELLIS/Blender según prioridad */ }
    }
    // 1) TRELLIS.2 IA si hay candidato configurado E imagen de referencia utilizable
    if (mode === 'generate' && !engine && prefGeo !== 'blender' && prefTex !== 'blender' && threeDCandidates().length && imageUsable) {
      try {
        let trellisImageUrl = '';
        if (imageAbsList.length > 1 && imageCandidates().length) {
          try { const fi = await generateImage({ prompt: text, params: {} }); if (fi?.url && /^(https?:|data:)/.test(fi.url)) trellisImageUrl = fi.url; } catch { /* sin imagen fusionada externa: se usa la primera referencia */ }
        }
        if (!trellisImageUrl) {
          const ext = path.extname(imageUsable).toLowerCase();
          const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'image/png';
          const buf = fs.readFileSync(imageUsable);
          if (buf.length > 9 * 1024 * 1024) throw new Error('La imagen de referencia supera 9 MB para TRELLIS');
          trellisImageUrl = `data:${mime};base64,${buf.toString('base64')}`;
        }
        const out = await generateThreeD({ prompt: text, imageUrl: trellisImageUrl, params: {} });
        const dl = await fetch(out.url);
        if (!dl.ok) throw new Error(`Descarga del GLB de ${out.providerLabel}: HTTP ${dl.status}`);
        const srcGlb = path.join(genAbsDir, 'fuente.glb');
        fs.writeFileSync(srcGlb, Buffer.from(await dl.arrayBuffer()));
        engine = `TRELLIS.2 vía ${out.providerLabel}`;
        providerName = out.provider;
        usedProvider = out.provider;
        if (findBlender()) await runBlenderOnce({ mode: 'edit', genAbsDir, sourceAbs: srcGlb, imageAbs: '', prompt: '' });
        else fs.copyFileSync(srcGlb, path.join(genAbsDir, 'modelo.glb'));
      } catch (e) { engine = ''; /* cae al motor local Blender */ }
    }
    // 2) Motor local Blender (geometría real; procedural por palabras clave del prompt)
    if (!engine) {
      if (!findBlender()) throw new Error('TRELLIS.2 IA necesita FAL_KEY, RUNWARE_API_KEY o THREE_D_API_URL en .env (con imagen de referencia), y Blender no está instalado para el motor local');
      try { await runBlenderOnce({ mode, genAbsDir, sourceAbs: mode === 'edit' ? latest.abs : '', imageAbs: imageJoined, prompt: text }); }
      catch (e1) { await runBlenderOnce({ mode, genAbsDir, sourceAbs: mode === 'edit' ? latest.abs : '', imageAbs: imageJoined, prompt: text }); } // un reintento de recuperación sin perder el plan
      engine = mode === 'edit' ? 'Blender local (edición del modelo actual)' : 'Blender local (geometría procedural)';
      providerName = 'blender-local';
    }
    const hasFile = (f) => fs.existsSync(path.join(genAbsDir, f));
    const result = {
      url: relDownload(`${genRel}/modelo.glb`),
      blendUrl: hasFile('proyecto.blend') ? relDownload(`${genRel}/proyecto.blend`) : null,
      objUrl: hasFile('modelo.obj') ? relDownload(`${genRel}/modelo.obj`) : null,
      fbxUrl: hasFile('modelo.fbx') ? relDownload(`${genRel}/modelo.fbx`) : null,
      provider: providerName, providerLabel: engine, engine, name, mode,
      abs: `${genRel}/modelo.glb`, stats: glbStats(path.join(genAbsDir, 'modelo.glb')),
    };
    if (result.stats && result.stats.meshes === 0) throw new Error(`Verificación de calidad: el GLB generado no contiene mallas (${engine})`);
    patchTask(stepGeometry.id, { status: 'completed', result: `Geometría generada con ${engine}` });
    patchTask(stepRig.id, { status: 'completed', result: `Materiales/rig/exportación verificados (GLB ${hasFile('modelo.glb') ? 'sí' : 'no'}, BLEND ${hasFile('proyecto.blend') ? 'sí' : 'no'}, OBJ ${hasFile('modelo.obj') ? 'sí' : 'no'}, FBX ${hasFile('modelo.fbx') ? 'sí' : 'no'})` });
    patchTask(planTask.id, { status: 'completed' });
    patchTask(task.id, { status: 'completed', provider: providerName, result });
    const done = patchTask(task.id, {});
    const reply = mode === 'edit'
      ? `Listo, mi señor: modifiqué el modelo actual («${name}») con ${engine}. Ya está en el Visor Cuerpo 3D; puede seguir pidiéndome cambios (color del pelo/ropa, ojos, armadura…) sobre el mismo modelo.`
      : `Listo, mi señor: generé el modelo 3D «${name}» con ${engine} — geometría real (GLB/BLEND/OBJ/FBX), no una imagen. Ya está en el Visor: gírelo con Rotar/Mover/Zoom y pida cambios como «cambia el pelo a azul» para editar el mismo modelo.`;
    return { source: 'build3d', reply: reply + (mode === 'generate' && imageAbsList.length > 1 && !usedProvider ? ' Fusión local por paleta: piel de la 1ª referencia, pelo de la 2ª, ropa de la 3ª/última; con FLUX+TRELLIS configurados la fusión se haría con imagen generada + escultura IA.' : ''), task: done };
  } catch (e) {
    patchTask(stepGeometry.id, { status: 'failed', error: String(e.message) });
    patchTask(stepRig.id, { status: 'failed', error: 'No ejecutado: la geometría falló antes' });
    patchTask(planTask.id, { status: 'failed', error: String(e.message) });
    patchTask(task.id, { status: 'failed', error: String(e.message) });
    return { source: 'build3d', reply: `Mi señor, no pude generar el 3D: ${e.message}. Ponga FAL_KEY en .env para TRELLIS.2 IA (con imagen de referencia) o instale Blender para el motor local.`, task: patchTask(task.id, {}) };
  }
}
app.post('/api/three-d/zip', async (req, res) => {
  const t = store.tasks().find((x) => x.id === String(req.body?.taskId || '') && x.type === 'generate-3d' && x.status === 'completed' && x.result?.abs);
  if (!t) return res.status(404).json({ error: 'Modelo 3D no encontrado o aún no generado' });
  const dir = safeJoin(PROJECTS_ROOT, path.dirname(t.result.abs));
  if (!dir || !fs.existsSync(dir)) return res.status(404).json({ error: 'Archivos del modelo no encontrados' });
  const zip = new JSZip(); let n = 0;
  for (const f of ['modelo.glb', 'proyecto.blend', 'modelo.obj', 'modelo.mtl', 'modelo.fbx']) {
    const fp = path.join(dir, f);
    if (fs.existsSync(fp)) { zip.file(f, fs.readFileSync(fp)); n++; }
  }
  if (!n) return res.status(404).json({ error: 'El modelo no tiene archivos exportables' });
  zip.file('LEEME.txt', `MY_IA · Modelo 3D\nPrompt: ${t.prompt || ''}\nMotor: ${t.result.engine || t.result.providerLabel || t.provider || ''}\n\nmodelo.glb = modelo 3D con materiales/texturas (visor, Unity, Blender)\nproyecto.blend = proyecto editable de Blender (si se incluye)\nmodelo.obj + modelo.mtl = geometría y materiales\nmodelo.fbx = FBX (conservar rig/animaciones cuando el modelo las tenga)\n`);
  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  res.setHeader('Content-Disposition', 'attachment; filename="MYIA_modelo3d.zip"');
  res.setHeader('Content-Type', 'application/zip');
  res.send(buf);
});

/* Paquete Minecraft Bedrock desde el personaje actual: entidad/textura generadas con el color dominante real del GLB.
   Nota honesta: Bedrock no acepta la malla GLB tal cual; se genera su paquete .mcaddon con geometría Bedrock simplificada. */
app.post('/api/three-d/minecraft', async (req, res) => {
  const t = store.tasks().find((x) => x.id === String(req.body?.taskId || '') && x.type === 'generate-3d' && x.status === 'completed' && x.result?.abs);
  if (!t) return res.status(404).json({ error: 'Modelo 3D no encontrado' });
  const abs = safeJoin(PROJECTS_ROOT, t.result.abs);
  if (!abs || !fs.existsSync(abs)) return res.status(404).json({ error: 'Archivos del modelo no encontrados' });
  let hex = '#4080ff';
  try {
    const buf = fs.readFileSync(abs);
    const clen = buf.readUInt32LE(12);
    const j = JSON.parse(buf.toString('utf8', 20, 20 + clen));
    for (const m of j.materials || []) {
      const f = m.pbrMetallicRoughness?.baseColorFactor;
      if (f && (f[0] + f[1] + f[2]) > 0.35) { hex = '#' + f.slice(0, 3).map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join(''); break; }
    }
  } catch { /* color por defecto */ }
  const name = String(req.body?.name || t.result.name || 'Personaje MY_IA').slice(0, 60);
  const identifier = (SLUG(name) || 'personaje_myia').slice(0, 40);
  const { mcaddon, mcpack } = await buildMinecraftAddon({ name, creatureName: name, identifier, health: 40, damage: 5, color: hex, hostile: true });
  const asPack = req.body?.format === 'mcpack';
  res.setHeader('Content-Disposition', `attachment; filename="${identifier}${asPack ? '.mcpack' : '.mcaddon'}"`);
  res.setHeader('Content-Type', 'application/zip');
  res.send(asPack ? mcpack : mcaddon);
});

/* Sincronizar escena/modelo con Supabase (solo si hay URL + service_role en .env; sin tocar credenciales) */
app.post('/api/three-d/sync', async (req, res) => {
  const t = store.tasks().find((x) => x.id === String(req.body?.taskId || '') && x.type === 'generate-3d' && x.status === 'completed' && x.result?.abs);
  if (!t) return res.status(404).json({ synced: false, error: 'Modelo 3D no encontrado' });
  if (!cfg.supabaseUrl || !cfg.supabaseService) return res.json({ synced: false, reason: 'Supabase sin SUPABASE_SERVICE_ROLE_KEY en .env (modo local): la escena queda en Proyectos\\_generados3d y no se subió nada.' });
  const headers = { apikey: cfg.supabaseService, Authorization: `Bearer ${cfg.supabaseService}` };
  try {
    const rows = modelStates().map((s) => ({ model_id: s.id, display_name: s.name, category: s.fn || '', is_active: Boolean(s.enabled && s.configured), execution_mode: 'external_engine', has_api_key: Boolean(s.configured), status_text: s.status }));
    let r = await fetch(`${cfg.supabaseUrl}/rest/v1/my_ia_models`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows) });
    if (!r.ok) throw new Error(`my_ia_models HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
    let jobId = null;
    r = await fetch(`${cfg.supabaseUrl}/rest/v1/my_ia_inference_jobs`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify({ model_id: 'threeD', input_payload: { prompt: t.prompt || '', taskId: t.id, sessionKind: 'build' }, output_payload: { url: t.result.url, engine: t.result.engine || null, stats: t.result.stats || null }, status: 'completed' }) });
    if (r.ok) { const arr = await r.json().catch(() => []); jobId = arr?.[0]?.job_id || null; }
    let storage = null;
    try {
      const abs = safeJoin(PROJECTS_ROOT, t.result.abs);
      const objPath = `modelos3d/${t.id}.glb`;
      const ur = await fetch(`${cfg.supabaseUrl}/storage/v1/object/myia-files/${objPath}`, { method: 'POST', headers: { ...headers, 'Content-Type': 'model/gltf-binary', 'x-upsert': 'true' }, body: fs.readFileSync(abs) });
      storage = ur.ok ? { bucket: 'myia-files', path: objPath } : { error: `HTTP ${ur.status} (¿existe el bucket myia-files? aplica las migraciones 0001/0003)` };
    } catch (e) { storage = { error: String(e.message) }; }
    return res.json({ synced: true, models: rows.length, jobId, storage });
  } catch (e) { return res.status(502).json({ synced: false, error: String(e.message) }); }
});

/* Ejecutar un script bpy (Blender 5.3) sobre el modelo actual: placeholders __MODEL_GLB__ / __OUT_GLB__ / __OUT_BLEND__ */
app.post('/api/three-d/run-script', async (req, res) => {
  const code = String(req.body?.code || '').slice(0, 20000);
  if (!code.includes('import bpy')) return res.status(400).json({ error: 'El script debe contener import bpy' });
  const base = latestBuildModel(String(req.body?.taskId || ''));
  if (!base) return res.status(400).json({ error: 'Genera primero un modelo para aplicar el script' });
  const exe = findBlender();
  if (!exe) return res.status(503).json({ error: 'Blender no encontrado en este equipo (motor local para scripts bpy)' });
  const task = addTask({ type: 'generate-3d', sessionKind: 'build', prompt: 'Script bpy aplicado', status: 'running', params: { mode: 'script' } });
  const genRel = `_generados3d/${task.id}`;
  const genAbsDir = safeJoin(PROJECTS_ROOT, genRel);
  fs.mkdirSync(genAbsDir, { recursive: true });
  const scriptPath = path.join(genAbsDir, 'script_aplicado.py');
  const full = code.replaceAll('__MODEL_GLB__', base.abs.replace(/\\/g, '/')).replaceAll('__OUT_GLB__', path.join(genAbsDir, 'modelo.glb').replace(/\\/g, '/')).replaceAll('__OUT_BLEND__', path.join(genAbsDir, 'proyecto.blend').replace(/\\/g, '/'));
  fs.writeFileSync(scriptPath, full, 'utf8');
  try {
    await new Promise((resolve, reject) => {
      const child = spawn(exe, ['-b', '--python', scriptPath], { windowsHide: true });
      let out = '';
      const timer = setTimeout(() => { try { child.kill(); } catch { /* noop */ } reject(new Error('Blender/script tardó más de 180 s')); }, 180000);
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { out += d; });
      child.on('error', (e) => { clearTimeout(timer); reject(e); });
      child.on('close', (c) => { clearTimeout(timer); if (c === 0) resolve(out); else reject(new Error(`Blender salió con código ${c}: ${out.split('\n').slice(-6).join(' ').slice(0, 400)}`)); });
    });
    const glbAbs = path.join(genAbsDir, 'modelo.glb');
    if (!fs.existsSync(glbAbs)) throw new Error('El script no generó __OUT_GLB__ (modelo.glb): exporta con bpy.ops.export_scene.gltf(filepath="__OUT_GLB__")');
    try { await runBlenderOnce({ mode: 'edit', genAbsDir, sourceAbs: glbAbs, imageAbs: '', prompt: '' }); } catch { /* el GLB del script ya es válido */ }
    const hasF = (f) => fs.existsSync(path.join(genAbsDir, f));
    const result = { url: relDownload(`${genRel}/modelo.glb`), blendUrl: hasF('proyecto.blend') ? relDownload(`${genRel}/proyecto.blend`) : null, objUrl: hasF('modelo.obj') ? relDownload(`${genRel}/modelo.obj`) : null, fbxUrl: hasF('modelo.fbx') ? relDownload(`${genRel}/modelo.fbx`) : null, provider: 'blender-script', providerLabel: 'Blender local (script bpy)', engine: 'Blender local (script bpy)', name: 'Script bpy aplicado', mode: 'script', abs: `${genRel}/modelo.glb`, stats: glbStats(glbAbs) };
    patchTask(task.id, { status: 'completed', provider: 'blender-script', result });
    return res.json({ ok: true, task: patchTask(task.id, {}), url: result.url });
  } catch (e) {
    patchTask(task.id, { status: 'failed', error: String(e.message) });
    return res.status(502).json({ error: e.message, task: patchTask(task.id, {}) });
  }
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
  if (store.settings()?.models?.tts?.enabled === false) return res.status(503).json({ code: 'tts-disabled', fallback: 'speechSynthesis', error: 'Voz Kokoro desactivada desde el panel de modelos.' });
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
app.get('/api/tools/detect', async (req, res) => res.json(await detectTools(req.query.fresh === '1')));

// Webhook de GitHub (preparado: solo registra eventos; no ejecuta nada por sí solo).
// GitHub no puede alcanzar un localhost sin túnel público: requiere GITHUB_WEBHOOK_SECRET
// y una URL pública https cuando se despliegue el backend. Ver Docs/08_FINALIZACION.md.
app.post('/api/github/webhook', (req, res) => {
  const secret = process.env.GITHUB_WEBHOOK_SECRET || '';
  if (!secret) return res.status(503).json({ error: 'Webhook sin configurar: define GITHUB_WEBHOOK_SECRET en .env y el mismo secreto en GitHub → Settings → Webhooks.' });
  const sig = String(req.headers['x-hub-signature-256'] || '');
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(req.rawBody || '').digest('hex');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return res.status(401).json({ error: 'Firma no válida' });
  const event = String(req.headers['x-github-event'] || 'unknown');
  let payload = {}; try { payload = JSON.parse((req.rawBody || '').toString()); } catch { /* noop */ }
  addTask({ type: 'github-webhook', sessionKind: 'build', status: 'completed', priority: 'P3', agent: 'airi-coordinadora', result: `${event}: ${payload.action || payload.ref || ''}`.slice(0, 200) });
  res.status(202).json({ received: true, event });
});

// Web compilada (producción/Electron la sirve el propio backend si existe)
const webDist = process.env.MYIA_WEB_DIST || path.join(ROOT, 'apps', 'web', 'dist');
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get('*', (req, res, next) => { if (req.path.startsWith('/api/')) return next(); res.sendFile(path.join(webDist, 'index.html')); });
}

app.use((err, _req, res, _next) => { console.error('[MY_IA API]', err.message); res.status(err.status || 500).json({ error: err.message || 'Error interno' }); });
relay = createRelay({
  onCommand: ({ modelId, enabled, keyHash }) => {
    try {
      if (keyHash && modelId) registerModelKey(modelId, { keyHash: String(keyHash) });
      else if (modelId && typeof enabled === 'boolean') setModelEnabled(modelId, enabled);
    } catch { /* noop */ }
  },
  getState: () => modelStates(),
});
const apiLog = () => console.log(`[MY_IA API] interna del Setup (sin acceso web) · Supabase: ${providers.supabase ? 'configurado' : 'modo local'} · LLM: ${providerSummary().llm?.label || 'sin proveedor (Airi local)'} · Voz: ${providerSummary().tts.label} · Relay: ${relay.state.configured ? (relay.state.connected ? 'conectando…' : 'configurado') : 'sin configurar'}`);
if (process.env.MYIA_PIPE_PATH) {
  // Modo app de escritorio: transporte interno por tubo nombrado (sin puerto TCP visible para la interfaz).
  const pipeServer = app.listen(process.env.MYIA_PIPE_PATH, apiLog);
  pipeServer.on('error', (e) => console.error('[MY_IA API] tubo interno no disponible, usando loopback interno:', e.message));
  app.listen(cfg.port, '127.0.0.1').on('error', (e) => console.error('[MY_IA API] loopback secundario no disponible (sigue el tubo interno):', e.message)); // compatibilidad de desarrollo/pruebas en esta misma máquina
} else {
  app.listen(cfg.port, '127.0.0.1', apiLog);
}
