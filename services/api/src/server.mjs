import express from 'express';
import cors from 'cors';
import multer from 'multer';
import JSZip from 'jszip';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cfg, providers, store, nowISO, newId, SLUG, safeJoin, detectTools, modelInventory, PROJECTS_ROOT, ROOT, supabaseSync } from './lib.mjs';
import { analyzeBuffer, kindOf, extOf, copyFileForWork } from './file-analyzer.mjs';
import { listKnowledge, getKnowledge, upsertKnowledge, deleteKnowledge, clearKnowledge, knowledgeContextForPrompt } from './knowledge.mjs';
import { createDocument } from './docgen.mjs';
import { buildMinecraftAddon, buildSkeleton, arduinoSketch } from './generators.mjs';
import { spawn, execFileSync } from 'node:child_process';
import { llmCandidates, chatWithFallback, generateImage, generateVideo, generateThreeD, providerSummary, kokoroLocalInfo, imageCandidates, videoCandidates, threeDCandidates, modelStates, testModel, setModelEnabled, registerModelKey, generateModelKey, getKeyStatus, verifyModelKey } from './providers.mjs';
import crypto from 'node:crypto';
import { createRelay } from './relay.mjs';
import { planCollaboration } from './orchestrator.mjs';
import { routeChatTask, routeManual } from './coordinator-route.mjs';
import { ingestVisualRef, listVisualRefs, deleteVisualRef, visualProfileSummary, selectRelevantRefs, visualStyleDescriptor } from './visual-refs.mjs';
import { isProceduralBuildGeneration, resolveBuild3DRoute } from './build3d-policy.mjs';
import { parseGlbStats } from './glb-stats.mjs';
import { createThreeDInferenceInput, imageMimeFromPath, MAX_THREE_D_REFERENCE_BYTES } from './build3d-request.mjs';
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
function describeCollaboration(plan) {
  const rows = [
    ...plan.specialists.map((s) => `· ${s.role}: ${s.model} — ${s.status === 'available' ? `disponible${s.provider ? ` (${s.provider})` : ''}` : s.status === 'disabled' ? 'desactivado' : 'requiere proveedor/runtime'}`),
    ...plan.localTools.map((t) => `· ${t.role} — ${t.status === 'available' ? 'herramienta local lista' : 'no disponible'}`),
  ];
  return rows.join('\n') || 'Airi local: sin modelos especialistas necesarios para esta petición.';
}
function replyLocal(text, sessionKind, collaboration) {
  const low = text.toLowerCase();
  const has = (...w) => w.some((x) => low.includes(x));
  if (has('minecraft', 'bedrock', 'mcpack', 'mcaddon', 'addon')) return { source: 'airi-local', reply: sessionKind === 'minecraft' ? 'Mi señor, está en la sesión 🧊 Cuerpo Minecraft: dime nombre de la criatura/personaje, salud, daño y color, y te genero el .mcaddon (o el .mcpack de solo recursos). Si me adjuntas imágenes, las uso como referencia de color/estilo.' : 'Mi señor, para Minecraft Bedrock está la sesión 🧊 Cuerpo Minecraft: ahí genero el .mcaddon con nombre de criatura, salud, daño y color, listo para instalar. ¿Desea hostil o pacífica?', task: addTask({ type: 'plan-minecraft', sessionKind, prompt: text, status: 'completed', result: 'Guía Bedrock preparada' }) };
  if (has('plano', 'electr', 'circuito', 'voltaje', 'invento')) return { source: 'airi-local', reply: 'Mi señor, en la Sesión 3 genero el plano por piezas numeradas (01, 02… + completo), con lista de materiales y memoria técnica. Necesito que usted introduzca voltajes/corrientes reales: yo no invento valores eléctricos. Dígame título y componentes.', task: addTask({ type: 'plan-blueprint', sessionKind, prompt: text, status: 'completed', result: 'Guía de plano preparada' }) };
  if (has('arduino', 'esp32', 'firmware', 'inyectar', 'programar placa', 'codigo para')) return { source: 'airi-local', reply: 'Mi señor, en la Sesión 4 genero el sketch (Arduino/ESP32), detecto herramientas (PlatformIO/arduino-cli) y puertos COM. Antes de cargar nada, confirmamos modelo, voltaje y con su permiso. Dígame placa y qué debe hacer.', task: addTask({ type: 'plan-inject', sessionKind, prompt: text, status: 'completed', result: 'Guía de inyección preparada' }) };
  if (!has('juego', 'videojuego', 'game', 'unity') && has('imagen', 'foto', 'dibuj', 'video', 'vídeo', 'clip')) return { source: 'airi-local', reply: 'Mi señor, preparé su prompt visual estructurado (visible en tareas). La generación con FLUX.1-schnell / LTX-2.3 necesita el servidor de inferencia externo configurado en .env (IMAGE_API_URL / VIDEO_API_URL); en cuanto exista, se ejecuta y el resultado aparece en la Sesión 2. Prompt guardado: «' + text + '»', task: addTask({ type: has('video', 'vídeo', 'clip') ? 'generate-video' : 'generate-image', sessionKind, prompt: text, status: imageCandidates().length || videoCandidates().length ? 'queued' : 'needs-provider', result: 'Prompt visual estructurado por Airi' }) };
  if (has('juego', 'game', 'unity', 'videojuego')) {
    const task = addTask({ type: 'plan-game', sessionKind, prompt: text, status: 'completed', priority: 'P1', agent: 'airi-coordinadora', result: describeCollaboration(collaboration) });
    return { source: 'airi-local', reply: `Mi señor, revisé qué especialistas y herramientas requiere el proyecto:\n${describeCollaboration(collaboration)}\nLas capacidades pendientes no se simularán; puede configurar sus proveedores en Modelos IA. Complete género/controles/jugadores en APP 3D para descargar el esqueleto real.`, task };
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
const KEYMAP = { openrouter: 'OPENROUTER_API_KEY', fal: 'FAL_KEY', deepinfra: 'DEEPINFRA_API_KEY', replicate: 'REPLICATE_API_TOKEN', runware: 'RUNWARE_API_KEY', together: 'TOGETHER_API_KEY', hf: 'HF_TOKEN', pollinations: 'POLLINATIONS_API_KEY' };
/* Puente navegador -> API: el frontend adjunta en cabecera x-myia-keys las claves que el
   usuario guardó en su navegador (myia.key.*). Se aceptan solo valores plausibles
   (8-512 chars, sin espacios/comillas) y se ignoran las claves autogeneradas myia_*.
   Nunca se registran en logs ni se devuelven en respuestas. */
function parseBrowserKeys(req) {
  try {
    const raw = req.headers['x-myia-keys'];
    if (!raw || String(raw).length > 4096) return {};
    const j = JSON.parse(String(raw));
    const out = {};
    for (const [k, v] of Object.entries(j || {})) {
      const s = String(v || '').trim();
      if (s.length >= 8 && s.length <= 512 && !/[\s'";]/.test(s) && !/^myia_[a-z0-9-]+_[0-9a-f]{48}$/i.test(s)) out[k] = s;
    }
    return out;
  } catch { return {}; }
}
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

/* Dimensiones reales de una imagen PNG/JPEG (sin librerías). */
function imageSizeOf(buf) {
  try {
    if (buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
    if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
      const chunk = buf.subarray(12, 16).toString('ascii');
      if (chunk === 'VP8X') return [1 + buf.readUIntLE(24, 3), 1 + buf.readUIntLE(27, 3)];
      if (chunk === 'VP8L') { const v = buf.readUInt32LE(21); return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1]; }
      if (chunk === 'VP8 ') return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
      return null;
    }
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let o = 2;
      while (o < buf.length - 9) {
        if (buf[o] !== 0xff) break;
        const marker = buf[o + 1];
        const len = buf.readUInt16BE(o + 2);
        if ([0xc0, 0xc1, 0xc2, 0xc3].includes(marker)) return [buf.readUInt16BE(o + 7), buf.readUInt16BE(o + 5)];
        o += 2 + len;
      }
    }
  } catch { /* noop */ }
  return null;
}

/* Ampliación a 8K (7680x4320 panorámico o equivalente proporcional) con Blender.
   El envío al proveedor se mantiene en su máximo aceptado; esto es upscale final (no recupera detalle nuevo). */
const UPSCALE_PY = String.raw`
import bpy, sys
import numpy as np
argv = sys.argv[sys.argv.index('--') + 1:]
src, dst = argv[0], argv[1]
img = bpy.data.images.load(src)
w0, h0 = img.size
print('ORIG', w0, h0)
px = np.empty(len(img.pixels), dtype=np.float32); img.pixels.foreach_get(px)
arr = px.reshape(h0, w0, 4)[::-1].copy()
# Sin recorte forzado: se conserva el aspecto generado (vertical 9:16 en personajes, panorámico si se pidió).
# Color intacto: con view_transform Raw al guardar, los valores del motor se conservan tal cual
# (Filmic/AgX era lo que apagaba la imagen; no se estira el histograma para no lavar el fondo).
def resize_axis(a, out_n, axis):
    in_n = a.shape[axis]
    scale = in_n / out_n
    centers = (np.arange(out_n) + 0.5) * scale - 0.5
    idx = np.floor(centers).astype(int)
    frac = centers - idx
    a = np.moveaxis(a, axis, 0)
    res = np.zeros((out_n,) + a.shape[1:], dtype=np.float32)
    for k in (-1, 0, 1, 2):
        t = np.abs(frac - k)
        w = np.zeros(out_n, dtype=np.float32)
        m1 = t <= 1; w[m1] = 1.5 * t[m1] ** 3 - 2.5 * t[m1] ** 2 + 1
        m2 = (t > 1) & (t < 2); w[m2] = -0.5 * t[m2] ** 3 + 2.5 * t[m2] ** 2 - 4 * t[m2] + 2
        res += a[np.clip(idx + k, 0, in_n - 1)] * w.reshape((out_n,) + tuple([1] * (a.ndim - 1)))
    return np.moveaxis(res, 0, axis)
def boxblur(a, r):
    def one_axis(x, axis):
        pad = [(0, 0)] * x.ndim; pad[axis] = (r, r)
        xp = np.pad(x, pad, mode='edge')
        c = np.concatenate([np.zeros_like(np.take(xp, [0], axis=axis)), np.cumsum(xp, axis=axis)], axis=axis)
        hi = np.arange(2 * r + 1, 2 * r + 1 + x.shape[axis]); lo = hi - (2 * r + 1)
        return ((np.take(c, hi, axis=axis) - np.take(c, lo, axis=axis)) / (2 * r + 1)).astype(np.float32)
    return one_axis(one_axis(a, 1), 0)
ah, aw = arr.shape[:2]
ar = aw / max(ah, 1)
if ar >= 1:
    out_h = 4320; out_w = max(2, int(4320 * ar))
else:
    out_w = 4320; out_h = max(2, int(4320 / ar))
big = resize_axis(resize_axis(arr, out_w, 1), out_h, 0)
big = np.clip(big, 0, 1)
blur = boxblur(boxblur(big[:, :, :3], 2), 2)
big[:, :, :3] = np.clip(big[:, :, :3] + 0.55 * (big[:, :, :3] - blur), 0, 1)
out = bpy.data.images.new('up', out_w, out_h, alpha=False)
out.pixels = big[::-1].ravel().astype(np.float32)
sc = bpy.context.scene
sc.view_settings.view_transform = 'Raw'
sc.view_settings.look = 'None'
out.filepath_raw = dst; out.file_format = 'PNG'; out.save()
print('UPSCALE_OK')
`;
async function upscaleTo4K(srcAbs, dstAbs) {
  const blender = findBlender();
  if (!blender) return false;
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'myia-up-'));
    const scriptPath = path.join(dir, 'up.py');
    fs.writeFileSync(scriptPath, UPSCALE_PY, 'utf8');
    await new Promise((resolve, reject) => {
      const p = spawn(blender, ['-b', '--factory-startup', '--python', scriptPath, '--', srcAbs, dstAbs], { windowsHide: true });
      let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
      const t = setTimeout(() => { try { p.kill(); } catch {} reject(new Error('upscale timeout')); }, 600000);
      p.on('error', reject);
      p.on('close', (code) => { clearTimeout(t); if (code === 0 && out.includes('UPSCALE_OK') && fs.existsSync(dstAbs)) resolve(); else reject(new Error('upscale Blender ' + code + ': ' + out.slice(-200))); });
    });
    return true;
  } catch (e) { console.warn('[MY_IA upscale4k] fallback a original:', e.message); return false; }
}

/* Traducción del prompt de imagen a inglés descriptivo antes de generar.
   Orden: Nemotron externo (si está configurado en .env) → LLM disponible → formateador interno por diccionario.
   Los generadores de imagen rinden mucho mejor con prompts en inglés; el texto del usuario no se altera en el chat. */
const ES_PROMPT_WORDS = {
  linda: 'beautiful', lindo: 'beautiful', bonita: 'pretty', chica: 'girl', muchacha: 'girl', mujer: 'woman', hombre: 'man', chico: 'boy',
  ropa: 'outfit', camisa: 'shirt', falda: 'skirt', plisada: 'pleated', cuadros: 'plaid', marino: 'navy', calcetines: 'socks',
  tenis: 'sneakers', zapatillas: 'sneakers', collares: 'necklaces', dorados: 'golden', dorado: 'golden', arremangada: 'rolled-up sleeves',
  cabello: 'hair', pelo: 'hair', largo: 'long', azul: 'blue', blanca: 'white', blanco: 'white', negro: 'black', negra: 'black',
  ciudad: 'city', futurista: 'futuristic', espectacular: 'spectacular', atardecer: 'sunset', amanecer: 'sunrise',
  edificios: 'buildings', arquitectura: 'architecture', avanzada: 'advanced', vehiculos: 'vehicles', voladores: 'flying',
  iluminacion: 'lighting', cinematografica: 'cinematic', reflejos: 'reflections', realistas: 'realistic', realista: 'realistic',
  montanas: 'mountains', fondo: 'background', detalles: 'details', gato: 'cat', gata: 'cat', perro: 'dog', perra: 'dog',
  dragon: 'dragon', caballo: 'horse', pajaro: 'bird', bosque: 'forest', playa: 'beach', mar: 'ocean', cielo: 'sky',
  ojos: 'eyes', sonrisa: 'smiling', rostro: 'face', cara: 'face', cuerpo: 'body', completo: 'full body', entero: 'full body',
  musculoso: 'muscular', atletico: 'athletic', oscuro: 'dark', estilo: 'style', imagen: 'image', foto: 'photo',
  ninja: 'ninja', guerrera: 'female warrior', guerrero: 'warrior', princesa: 'princess', robot: 'robot', arma: 'weapon',
};
function internalTranslatePrompt(text) {
  let t = ` ${String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')} `;
  t = t.replace(/\b(traje|ropa) ninja\b/g, 'complete traditional black shinobi ninja outfit, tactical ninja armor, pants and boots');
  t = t.replace(/\b(quiero que generes|quiero que|generame|genera|generar|creame|crea|crear|hazme|haz|dibuja|dibujar|imagina|imaginar|por favor|una|uno|un|de|del|la|el|los|las|en|con|y|a|al)\b/g, ' ');
  for (const [es, en] of Object.entries(ES_PROMPT_WORDS)) t = t.replace(new RegExp(`\\b${es}\\b`, 'g'), en);
  t = t.replace(/[^a-z0-9 ,.\-']/gi, ' ').replace(/\s+/g, ' ').replace(/^[\s,]+/, '').replace(/[\s,]+$/, '').trim();
  return t;
}
function ensurePromptQuality(s) {
  const t = String(s || '').replace(/\b4k\b/gi, '8k uhd').trim();
  return /8k uhd/i.test(t) ? t : `${t.replace(/[,.\s]+$/, '')}, 8k uhd, 8k resolution, ultra-detailed, razor sharp focus, intricate textures, masterpiece, detailed face, natural anatomy, studio lighting`;
}
async function nemotronTranslate(text) {
  const key = process.env.NEMOTRON_API_KEY || '';
  const base = (process.env.NEMOTRON_API_URL || '').replace(/\/$/, '');
  const model = process.env.NEMOTRON_MODEL || '';
  if (!key || !base || !model) return null;
  const routePath = process.env.NEMOTRON_ROUTE_PATH || '/chat/completions';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const r = await fetch(base + routePath, {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, temperature: 0, max_tokens: 160, messages: [
        { role: 'system', content: 'Rewrite the user image request as a descriptive English image-generation prompt. Remove request verbs like generate/create. Output only the prompt, in English.' },
        { role: 'user', content: text },
      ] }),
    });
    clearTimeout(timer);
    if (!r.ok) return null;
    const j = await r.json().catch(() => null);
    const out = String(j?.choices?.[0]?.message?.content || '').replace(/```[a-z]*|```/gi, '').trim().split('\n')[0].trim();
    return out.length >= 8 ? out : null;
  } catch { clearTimeout(timer); return null; }
}
/* Encuadre según la petición original: cuerpo completo por defecto para personas/personajes;
   solo se omite (close-up portrait) si pide rostro/cara/retrato/primer plano expresamente. */
function framingPhrase(text) {
  const t = String(text || '').toLowerCase();
  if (/\b(rostro|cara|retrato|primer plano|close-?up|portrait)\b/.test(t)) return 'close-up portrait';
  if (/\b(persona|personaje|chica|chico|mujer|hombre|muchacha|ninja|guerrera|guerrero|princesa|modelo)\b/.test(t)
    || /cuerpo completo|full body|whole body|head to toe|de pies a cabeza/.test(t)) {
    return 'full body shot from head to feet, standing straight on floor, complete outfit, detailed symmetrical face, clear eyes, natural hands and arms, centered composition with margin';
  }
  return '';
}

async function translatePromptToEnglish(text) {
  const t = String(text || '');
  const looksSpanish = /[áéíóúñ¿¡]|\b(generame|genera|crea|creame|linda|chica|mujer|hombre|ropa|quiero|dibuja|imagen|foto|ciudad|atardecer)\b/i.test(t);
  if (!looksSpanish) return t;
  const viaNemotron = await nemotronTranslate(t).catch(() => null);
  if (viaNemotron) { console.log('[MY_IA traductor] Nemotron externo:', viaNemotron.slice(0, 140)); return ensurePromptQuality(viaNemotron); }
  if (llmCandidates().length) {
    try {
      const r = await chatWithFallback([
        { role: 'system', content: 'Rewrite the user image request as a descriptive English image-generation prompt. Remove request verbs like generate/create. Output only the prompt, in English.' },
        { role: 'user', content: t },
      ]);
      const out = String(r.reply || '').replace(/```[a-z]*|```/gi, '').trim().split('\n')[0].trim();
      if (out.length >= 8) { console.log('[MY_IA traductor] LLM disponible:', out.slice(0, 140)); return ensurePromptQuality(out); }
    } catch { /* cae al formateador interno */ }
  }
  const internal = internalTranslatePrompt(t);
  console.log('[MY_IA traductor] interno (sin Nemotron/LLM configurado):', internal.slice(0, 140));
  return ensurePromptQuality(internal || t);
}

/* Esfuerzo de razonamiento: plan real y verificable (no "pensamientos" inventados). */
function buildReasoning({ effort = 'medium', routing, collaboration, hasImages = false, persistent = false } = {}) {
  const steps = [];
  const push = (title, detail, status = 'done') => steps.push({ n: steps.length + 1, title, detail, status });
  push('Coordinador', routing ? `${routing.routerName} clasifica la petición como «${routing.kind}».` : 'Sin ruta: Airi responde en local.');
  if (routing) push('Ruta elegida', `${routing.selectedName}${routing.available ? ' · disponible' : ` · ${routing.pendingReason}`}`, routing.available ? 'done' : 'blocked');
  if (effort !== 'fast') {
    push('Referencias', hasImages ? 'Imagen recibida; se usa como referencia del motor 3D.' : 'Sin imagen adjunta.', 'info');
    const specialists = (collaboration?.specialists || []).slice(0, effort === 'medium' ? 2 : 6);
    for (const s of specialists) push('Especialista', `${s.role}: ${s.model} — ${s.status === 'available' ? 'disponible' : s.status === 'disabled' ? 'desactivado' : 'requiere proveedor/runtime'}`, s.status === 'available' ? 'done' : 'blocked');
  }
  if (effort === 'high' || effort === 'max') {
    for (const t of (collaboration?.localTools || [])) push('Herramienta local', `${t.role} — ${t.status === 'available' ? 'disponible' : 'no disponible'}`, t.status === 'available' ? 'done' : 'blocked');
  }
  if (effort === 'max' && routing?.chain?.length) {
    for (const c of routing.chain) push('Alternativa', `${c.name}${c.status === 'available' ? ' · disponible' : ` · ${c.reason || c.status}`}`, c.status === 'available' ? 'done' : 'info');
  }
  if (persistent) push('Modo persistente', 'Se encadenarán herramientas hasta completar la tarea o bloquearse en un paso sin runtime.', 'info');
  return { effort, steps };
}

/* ∞ Modo persistente: encadena herramientas reales (2D → 3D → código) corrigiendo el plan
   cuando un paso falla. Se detiene al completar la cadena o al primer paso sin runtime/clave. */
async function runAgentChain({ text = '', imageAbs = '', hfToken = '', effort = 'medium', routing = null, kind = 'chat' } = {}) {
  const MAX = { fast: 1, medium: 2, high: 3, max: 4 }[effort] || 2;
  const low = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const wants = [];
  if (/(boceto|2d|imagen|dibujo|ilustracion|sketch)/.test(low)) wants.push('image');
  if (/(3d|malla|modelo|reconstru|personaje|figura)/.test(low)) wants.push('3d');
  if (/(codigo|script|bpy|python|javascript|html|programa)/.test(low)) wants.push('code');
  if (!wants.length) wants.push(routing?.kind === 'code' ? 'code' : 'chat');
  const steps = [];
  let lastImageUrl = '';
  let lastModelTask = null;
  for (const stage of wants) {
    if (steps.length >= MAX) { steps.push({ stage, status: 'skipped', detail: `límite de esfuerzo (${effort})` }); break; }
    if (stage === 'image') {
      try {
        const img = await generateImage({ prompt: text, params: {} });
        lastImageUrl = img.url;
        steps.push({ stage, status: 'done', detail: `imagen generada con ${img.providerLabel || img.provider}`, result: img.url });
      } catch (e) { steps.push({ stage, status: 'blocked', detail: String(e.message).slice(0, 180) }); break; }
    } else if (stage === '3d') {
      try {
        let imageFor3d = imageAbs;
        if (!imageFor3d && lastImageUrl) {
          const dl = await fetch(lastImageUrl);
          if (!dl.ok) throw new Error(`no pude descargar el boceto 2D (HTTP ${dl.status})`);
          const rel = `_uploads/chat-downloads/${Date.now()}-agente.png`;
          const abs = safeJoin(PROJECTS_ROOT, rel);
          fs.mkdirSync(path.dirname(abs), { recursive: true });
          fs.writeFileSync(abs, Buffer.from(await dl.arrayBuffer()));
          imageFor3d = abs;
        }
        if (!imageFor3d) throw new Error('requiere una imagen de referencia (adjunta una o genera el boceto 2D)');
        const glbBuf = await hunyuanRemoteGenerate({ imageAbs: imageFor3d, hfToken });
        const taskId = newId();
        const genRel = `_generados3d/${taskId}`;
        const dir = safeJoin(PROJECTS_ROOT, genRel);
        fs.mkdirSync(dir, { recursive: true });
        const srcGlb = path.join(dir, 'fuente.glb');
        fs.writeFileSync(srcGlb, glbBuf);
        if (findBlender()) await runBlenderOnce({ mode: 'edit', genAbsDir: dir, sourceAbs: srcGlb, imageAbs: '', prompt: 'limpia el plano base del suelo y autorig esqueleto humanoide' });
        else fs.copyFileSync(srcGlb, path.join(dir, 'modelo.glb'));
        const stats = glbStats(path.join(dir, 'modelo.glb'));
        const formats = ['GLB', 'BLEND', 'OBJ', 'FBX'].filter((f) => fs.existsSync(path.join(dir, { GLB: 'modelo.glb', BLEND: 'proyecto.blend', OBJ: 'modelo.obj', FBX: 'modelo.fbx' }[f])));
        lastModelTask = addTask({ type: 'generate-3d', sessionKind: kind, prompt: text, status: 'completed', provider: 'hunyuan3d', agent: 'nemotron-agente', result: { url: relDownload(`${genRel}/modelo.glb`), abs: `${genRel}/modelo.glb`, name: text.slice(0, 60), engine: 'Hunyuan3D-2.1 (ZeroGPU · agente persistente)', provider: 'hunyuan3d', projectId: taskId, formats, stats, mode: 'generate' } });
        steps.push({ stage, status: 'done', detail: 'GLB generado con Hunyuan3D-2.1 (ZeroGPU)', result: lastModelTask.result.url, taskId: lastModelTask.id });
      } catch (e) { steps.push({ stage, status: 'blocked', detail: String(e.message).slice(0, 180) }); break; }
    } else if (stage === 'code') {
      try {
        if (!llmCandidates().length) throw new Error('sin clave LLM (LLM_API_KEY/OPENROUTER_API_KEY en .env)');
        const r = await chatWithFallback([
          { role: 'system', content: 'Genera el script o código pedido, completo y comentado en español. Devuelve solo el código en un bloque.' },
          { role: 'user', content: text + (lastModelTask ? `\nContexto: se generó el modelo 3D ${lastModelTask.result?.url}` : '') },
        ]);
        steps.push({ stage, status: 'done', detail: `código generado con ${r.providerLabel}`, code: r.reply });
      } catch (e) { steps.push({ stage, status: 'blocked', detail: String(e.message).slice(0, 180) }); break; }
    } else {
      steps.push({ stage: 'chat', status: 'done', detail: 'respondido por el flujo normal del chat' });
    }
  }
  return steps;
}

app.post('/api/chat', async (req, res) => {
  const { message = '', sessionKind = 'build', conversationId = '' } = req.body || {};
  const text = fixUtf8(String(message)).slice(0, 8000).trim();
  if (!text) return res.status(400).json({ error: 'Mensaje vacío' });
  const kind = String(sessionKind || 'build').slice(0, 40);
  const imagePaths = Array.isArray(req.body?.imagePaths) ? req.body.imagePaths.slice(0, 4).map(String) : [];
  let imagePath = String(req.body?.imagePath || '');
  // Imagen 2D generada en el chat -> reconstrucción 3D: se descarga a _uploads para tratarla como referencia local.
  const imageUrlIn = String(req.body?.imageUrl || '');
  if (!imagePath && !imagePaths.length && /^https?:\/\//i.test(imageUrlIn)) {
    try {
      const dl = await fetch(imageUrlIn);
      if (dl.ok) {
        const ext = imageMimeFromPath(imageUrlIn) === 'image/jpeg' ? '.jpg' : '.png';
        const rel = `_uploads/chat-downloads/${Date.now()}-reconstruir${ext}`;
        const abs = safeJoin(PROJECTS_ROOT, rel);
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, Buffer.from(await dl.arrayBuffer()));
        imagePath = rel;
      }
    } catch { /* sin referencia: el flujo seguirá y lo dirá */ }
  }
  const statesNow = modelStates();
  const collaboration = planCollaboration({
    sessionKind: kind,
    prompt: text,
    hasImages: Boolean(imagePath || imagePaths.length),
    modelStates: statesNow,
    tools: { blender: Boolean(findBlender()) },
  });
  // Coordinador Nemotron: clasifica y reparte (API externa solo si está configurada
  // en .env; si no, reglas instantáneas). Nunca ejecuta modelos pendientes en local.
  const hasImagesNow = Boolean(imagePath || imagePaths.length);
  const manualModel = String(req.body?.manualModel || '').trim();
  const effort = ['fast', 'medium', 'high', 'max'].includes(String(req.body?.effort)) ? String(req.body.effort) : 'medium';
  const persistent = Boolean(req.body?.persistent);
  const preferredKind = ['image', 'video', '3d', 'code'].includes(String(req.body?.preferredKind)) ? String(req.body.preferredKind) : '';
  const mediaPaths = Array.isArray(req.body?.mediaPaths) ? req.body.mediaPaths.slice(0, 4).map(String) : [];
  // Manual: el selector del chat omite al coordinador y va directo al modelo elegido.
  const routing = (manualModel && routeManual(manualModel, statesNow))
    || await routeChatTask({ text, hasImage: hasImagesNow, states: statesNow, preferredKind }).catch(() => null);
  const reqPriority = req.body?.priority && typeof req.body.priority === 'object' ? req.body.priority : null;
  // Puente de claves del navegador: token HF (ZeroGPU/Hunyuan) o clave TRELLIS (fal/runware)
  // guardadas en el navegador por el usuario. Con imagen adjunta se fuerza la ruta 3D real:
  // clave TRELLIS del navegador -> trellis; si no, token HF -> Hunyuan ZeroGPU.
  const bkeys = parseBrowserKeys(req);
  const hfToken = bkeys.hfToken || [bkeys.zerogpu, bkeys.hunyuan3d, bkeys.threeD].find((v) => v && v.startsWith('hf_')) || process.env.HF_TOKEN || '';
  const browser3dKey = bkeys.threeD && !bkeys.threeD.startsWith('hf_') ? bkeys.threeD : '';
  if (routing && !routing.manual && (hfToken || browser3dKey)) { routing.label += ' · clave del navegador'; routing.browserKey = true; }
  const forcedGeometry = routing?.manual
    ? routing.geometryHint
    : hasImagesNow ? (browser3dKey ? 'trellis' : hfToken ? 'hunyuan3d' : routing?.geometryHint) : routing?.geometryHint;
  const effectivePriority = forcedGeometry && (routing?.manual || !reqPriority?.geometry || reqPriority.geometry === 'auto')
    ? { ...(reqPriority || {}), geometry: forcedGeometry }
    : reqPriority;
  // Memoria visual: si el usuario autoriza aprender de las imágenes adjuntas, se analizan
  // localmente (Blender, sin enviarlas fuera) y se guardan como referencias persistentes.
  const learnVisual = Boolean(req.body?.learnVisual);
  let savedRefs = [];
  if (learnVisual) {
    const rels = [...new Set([...imagePaths, imagePath].filter(Boolean))];
    for (const rel of rels) {
      const abs = safeJoin(PROJECTS_ROOT, rel);
      if (abs && fs.existsSync(abs)) {
        try { savedRefs.push(await ingestVisualRef({ absPath: abs, hint: `${path.basename(rel)} ${text}` })); }
        catch (e) { console.warn('[MY_IA visual] no se pudo analizar una imagen:', e.message); }
      }
    }
    if (savedRefs.length) console.log(`[MY_IA visual] ${savedRefs.length} referencia(s) aprendida(s): ${savedRefs.map((r) => r.category).join(', ')}`);
  }
  const relevantRefs = selectRelevantRefs(text);
  const styleDescriptor = relevantRefs.length ? visualStyleDescriptor(relevantRefs) : '';
  // Lectura fresca + respeto de tombstones: evita resucitar conversaciones eliminadas durante una generación larga.
  const convs = store.conversations();
  let conv = convs.find((c) => c.id === conversationId);
  let isNewConv = false;
  if (!conv) {
    if (conversationId && store.isConversationDeleted(conversationId)) {
      return res.status(410).json({ error: 'Esta conversación fue eliminada.' });
    }
    conv = { id: conversationId && !store.isConversationDeleted(conversationId) ? conversationId : newId(), sessionKind: kind, title: text.slice(0, 60), messages: [], createdAt: nowISO() };
    isNewConv = true;
  }
  conv.messages.push({ role: 'user', content: text, mediaPaths: mediaPaths.length ? mediaPaths : undefined, at: nowISO() });
  let out;
  const asksFor3d = /\b(3d|tridimensional|malla)\b/i.test(text) || (kind === 'build' && Boolean(imagePath || imagePaths.length));
  // Imagen desde el chat (auto por Nemotron/chip o manual): genera de verdad con el proveedor
  // disponible (fal/runware/custom o Space HF con tu HF_TOKEN), guarda el original y amplia a 4K.
  if (!out && (routing?.kind === 'image' || routing?.kind === 'image-anime') && (kind === 'chat' || routing?.manual)) {
    const tImg0 = Date.now();
    const pollKeyAvail = Boolean(bkeys.image?.startsWith('sk_') || process.env.POLLINATIONS_API_KEY);
    try {
      const promptEn = await translatePromptToEnglish(text);
      const framing = framingPhrase(text);
      const lowOrig = text.toLowerCase();
      const isPixel = /pixel|pixelart|pixelar|8-bit|8 bit|16-bit|16 bit/.test(lowOrig);
      const isAnime = /anime|manga|ilustraci[oó]n/.test(lowOrig);
      const isWallpaper = /fondo de pantalla|wallpaper|escritorio/.test(lowOrig);
      const isPhoto = /realista|fotorreal|photoreal|\bfoto\b/.test(lowOrig)
        || (/\b(persona|personaje|chica|chico|mujer|hombre)\b/.test(lowOrig) && !isPixel && !isAnime && !isWallpaper);
      const qi = promptEn.toLowerCase().indexOf(', 8k uhd');
      const subjectEn = qi > 0 ? promptEn.slice(0, qi) : promptEn;
      let finalPrompt;
      if (isPixel) finalPrompt = `crisp detailed pixel art of ${subjectEn}, modern 16-bit sprite masterwork, clean sharp pixel edges, vibrant palette, no blur, 8k uhd`;
      else if (isAnime) finalPrompt = `full body anime illustration of ${subjectEn}, modern high-detail anime art style, standing straight, clear detailed face and eyes, dynamic studio lighting, 8k uhd, masterpiece`;
      else if (isWallpaper) finalPrompt = `breathtaking 8k desktop wallpaper of ${subjectEn}, wide cinematic composition, dramatic lighting, razor sharp focus, rich textures, 8k uhd, masterpiece`;
      else if (isPhoto) finalPrompt = `raw candid DSLR photograph, ${framing.startsWith('full body') ? 'full body shot of ' : ''}${subjectEn}, standing straight, natural golden hour sunlight, realistic skin texture with natural pores, sharp focus on detailed eyes and face, shallow depth of field, 85mm lens, f/1.8, 8k uhd, photorealistic`;
      else finalPrompt = promptEn + (framing ? `, ${framing}` : '');
      if (routing.loraName && !isPixel) finalPrompt += `, style of ${routing.loraName}`;
      if (styleDescriptor) finalPrompt += `, ${styleDescriptor}`;
      const wantsHorizontal = /horizontal|panoramic|panorámico|16:9|fondo de pantalla|wallpaper|para pc|escritorio/i.test(text);
      const imgAspect = wantsHorizontal ? '16:9' : (framing.startsWith('full body') ? '9:16' : '16:9');
      const img = await generateImage({ prompt: finalPrompt, params: { aspect: imgAspect, pollinationsKey: bkeys.image?.startsWith('sk_') ? bkeys.image : undefined } });
      const stamp = String(Date.now());
      const dirRel = '_generados_img';
      const dirAbs = safeJoin(PROJECTS_ROOT, dirRel);
      fs.mkdirSync(dirAbs, { recursive: true });
      let finalRel = ''; let origSize = null; let finalSize = null; let resultRef = '';
      if (img.buffer) {
        const origExt = img.buffer.subarray(0, 4).toString('ascii') === 'RIFF' ? '.webp' : (img.buffer[0] === 0xff && img.buffer[1] === 0xd8 ? '.jpg' : '.png');
        const origAbs = path.join(dirAbs, `${stamp}-original${origExt}`);
        fs.writeFileSync(origAbs, img.buffer);
        origSize = imageSizeOf(img.buffer);
        const upAbs = path.join(dirAbs, `${stamp}-8k.png`);
        const up = await upscaleTo4K(origAbs, upAbs);
        finalSize = up ? (imageSizeOf(fs.readFileSync(upAbs)) || [7680, 4320]) : origSize;
        finalRel = up ? `${dirRel}/${path.basename(upAbs)}` : `${dirRel}/${path.basename(origAbs)}`;
        resultRef = finalRel;
      } else {
        // URL externa directa (fal/replicate): se entrega tal cual (resolución del proveedor).
        finalRel = img.url; resultRef = img.url;
        try { const dl = await fetch(img.url); if (dl.ok) origSize = imageSizeOf(Buffer.from(await dl.arrayBuffer())); } catch { /* noop */ }
      }
      const secs = Math.round((Date.now() - tImg0) / 1000);
      const sizeTxt = origSize ? ` · resolución del motor ${origSize[0]}×${origSize[1]}${finalSize && finalSize[0] ? ` → ampliada a ${finalSize[0]}×${finalSize[1]} (upscale; no recupera detalle nuevo)` : ''}` : '';
      const who = routing.manual ? `🎯 Manual → ${routing.selectedName}` : `🧭 ${routing.selectedName}`;
      const keyWarning = !pollKeyAvail
        ? (img.provider === 'pollinations'
          ? '\n⚠ Vista previa con el servidor gratuito de Pollinations (puede llevar marca). Falta POLLINATIONS_API_KEY para modo 8K HD sin deformaciones.'
          : '\n⚠ Falta POLLINATIONS_API_KEY para modo 8K HD sin deformaciones (se usó otro proveedor disponible).')
        : '';
      out = {
        source: 'image-provider', imageUrl: finalRel.startsWith('http') ? finalRel : relDownload(finalRel),
        reply: `${who}: imagen generada con ${img.providerLabel || img.provider} en ${secs}s${sizeTxt}. Archivo: ${img.buffer ? 'Proyectos/' + finalRel : finalRel}.${keyWarning}`,
        task: addTask({ type: 'generate-image', sessionKind: kind, prompt: text, status: 'completed', result: { url: finalRel.startsWith('http') ? finalRel : relDownload(finalRel), provider: img.provider, providerLabel: img.providerLabel, promptEn: finalPrompt, originalSize: origSize, finalSize, seconds: secs }, provider: img.provider }),
      };
    } catch (e) {
      const who = routing?.manual ? `🎯 Manual → ${routing.selectedName}` : `🧭 ${routing?.selectedName || 'Imagen'}`;
      out = { source: 'airi-local', reply: `${who}: no pude generar la imagen (${String(e.message).slice(0, 220)}). No se inventó una imagen de reemplazo; faltan claves de proveedor de imagen (FAL_KEY/RUNWARE_API_KEY/IMAGE_API_URL) o cupo ZeroGPU para el Space.${pollKeyAvail ? '' : ' Falta POLLINATIONS_API_KEY para modo 8K HD sin deformaciones.'}`, task: addTask({ type: 'generate-image', sessionKind: kind, prompt: text, status: 'failed', error: String(e.message).slice(0, 300) }) };
    }
  }
  // Minecraft: mod/criatura/arma/paquete de texturas -> empaquetado REAL .mcaddon/.mcpack (BP+RP, geo.json, manifest v4)
  const lowText = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (!out && kind === 'minecraft' && /(mod|criatura|mob|arma|espada|textura|paquete|addon|mcpack|mcaddon|entidad|guardian|villano|perro|gato|dragon|jefe|boss)/.test(lowText)) {
    try {
      const mcReq = parseMinecraftRequest(text);
      const mcTask = addTask({ type: 'generate-minecraft', sessionKind: kind, prompt: text, status: 'running', agent: 'minecraft-packer', result: `Empaquetando ${mcReq.creatureName} (BP+RP)…` });
      const addon = await buildMinecraftAddon(mcReq);
      const genRel = `_generados_mc/${mcTask.id}`;
      const dirAbs = safeJoin(PROJECTS_ROOT, genRel);
      fs.mkdirSync(dirAbs, { recursive: true });
      fs.writeFileSync(path.join(dirAbs, `${mcReq.identifier}.mcaddon`), addon.mcaddon);
      fs.writeFileSync(path.join(dirAbs, `${mcReq.identifier}_rp.mcpack`), addon.mcpack);
      fs.writeFileSync(path.join(dirAbs, 'project.json'), JSON.stringify({ ...mcReq, createdAt: nowISO() }, null, 2));
      const downloads = [
        { label: `⬇ ${mcReq.identifier}.mcaddon (BP+RP)`, url: relDownload(`${genRel}/${mcReq.identifier}.mcaddon`) },
        { label: `⬇ ${mcReq.identifier}_rp.mcpack (RP)`, url: relDownload(`${genRel}/${mcReq.identifier}_rp.mcpack`) },
      ];
      patchTask(mcTask.id, { status: 'completed', result: { downloads, identifier: mcReq.identifier, creatureName: mcReq.creatureName, textureSize: mcReq.textureSize } });
      const texNote = imagePaths.length
        ? ' La imagen de referencia quedó guardada, pero la textura es pixel-art procedural: los modelos de imagen IA aún no tienen motor configurado.'
        : '';
      out = {
        source: 'minecraft-generator', downloads,
        reply: `⛏ Empaqueté «${mcReq.creatureName}» para Minecraft Bedrock: .mcaddon (BP+RP) y .mcpack (RP), con manifests v2 de UUIDs v4 únicos, entidad, geometry .geo.json, textura pixel-art ${mcReq.textureSize}x${mcReq.textureSize} y animación. Impórtalo en Bedrock o súbelo a Aternos.${texNote}`,
        task: store.tasks().find((x) => x.id === mcTask.id),
      };
    } catch (e) {
      out = { source: 'error', reply: `No pude empaquetar el addon Minecraft: ${e.message}` };
    }
  }
  if (!out && (kind === 'build' || (asksFor3d && ['minecraft', 'micra', 'app3d'].includes(kind)))) {
    try { out = await build3dFromChat(text, imagePath, { sessionKind: kind, imagePaths, baseTaskId: String(req.body?.baseTaskId || ''), priority: effectivePriority, hfToken, browser3dKey, force3d: Boolean(routing?.manual && routing.kind === '3d') }); }
    catch (e) { console.error('[MY_IA coordinador 3D]', e); out = { source: 'error', reply: `No pude completar la tarea 3D: ${e.message}` }; }
  }
  if (!out && collaboration.coordinator.id !== 'airi-local' && llmCandidates().length) {
    try {
      const kctx = knowledgeContextForPrompt(text, { projectId: String(req.body?.projectId || 'general') });
      const knowledgeBlock = kctx.context ? `\n\n${kctx.context}` : '';
      const messages = [
        { role: 'system', content: `Eres Airi, asistente principal de MY_IA. Sirves a tu señor con respeto y precisión. Nunca inventes valores eléctricos ni afirmes haber validado físicamente un diseño. Habla en español salvo petición contraria.\nPlan de capacidades detectadas para esta solicitud:\n${describeCollaboration(collaboration)}\nRuta elegida por el coordinador Nemotron: ${routing?.label || 'sin ruta'}\nNo afirmes que un especialista ejecutó trabajo si su estado indica que requiere proveedor/runtime. La referencia visual se recibe, pero no afirmes haberla analizado si no hubo un proveedor de visión conectado.` },
        ...conv.messages.slice(-12).map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content })),
      ];
      const r = await chatWithFallback(messages);
      out = { source: 'llm-provider', reply: r.reply, task: addTask({ type: 'chat-llm', sessionKind: kind, prompt: text, status: 'completed', result: `${r.providerLabel} · ${r.model}`, provider: r.provider }) };
    } catch (e) {
      out = { source: 'airi-local', reply: `Mi señor, ningún proveedor LLM respondió (${e.message}). Sigo con mis herramientas locales: ${replyLocal(text, kind, collaboration).reply}`, task: addTask({ type: 'chat-llm-failed', sessionKind: kind, prompt: text, status: 'failed', error: String(e.message) }) };
    }
  } else if (!out) out = replyLocal(text, kind, collaboration);
  if (routing) out.routing = routing;
  // Esfuerzo de razonamiento: bloque plegable con el plan real (ruta, especialistas, herramientas, alternativas).
  out.reasoning = buildReasoning({ effort, routing, collaboration, hasImages: hasImagesNow, persistent });
  if (persistent) {
    const agentSteps = await runAgentChain({ text, imageAbs: imagePath ? safeJoin(PROJECTS_ROOT, imagePath) : '', hfToken, effort, routing, kind }).catch(() => []);
    out.agentSteps = agentSteps;
    const done = agentSteps.filter((s) => s.status === 'done').length;
    const blocked = agentSteps.find((s) => s.status === 'blocked');
    out.reply += `\n\n∞ Agente persistente: ${done} paso(s) completados${blocked ? ` · bloqueado en «${blocked.stage}»: ${blocked.detail}` : agentSteps.length ? ' · cadena completada' : ''}.`;
  }
  if (savedRefs.length) out.reply += `\n\n🧠 Memoria visual: guardé ${savedRefs.length} referencia(s) (${[...new Set(savedRefs.map((r) => r.category))].join(', ')}) en tu memoria visual local; las usaré en futuras generaciones parecidas.`;
  out.visualRefsSaved = savedRefs.map((r) => ({ id: r.id, category: r.category }));
  if (mediaPaths.length) out.reply += `\n\n📎 Guardé ${mediaPaths.length} archivo(s) de audio/vídeo en Proyectos. Su análisis o transformación necesita el proveedor multimodal correspondiente (Gemma/LTX), que aún no está conectado; no se simuló el análisis.`;
  conv.messages.push({ role: 'airi', content: out.reply, source: out.source, coordination: collaboration, routing: routing || undefined, imageUrl: out.imageUrl || undefined, downloads: out.downloads || undefined, reasoning: out.reasoning, agentSteps: out.agentSteps || undefined, visualRefs: out.visualRefsSaved || undefined, at: nowISO() });
  conv.updatedAt = nowISO();
  // Guardado seguro: re-lee la lista fresca para no resucitar conversaciones eliminadas durante la generación.
  if (!store.isConversationDeleted(conv.id)) {
    const fresh = store.conversations();
    const idx = fresh.findIndex((c) => c.id === conv.id);
    if (idx >= 0) fresh[idx] = conv; else fresh.unshift(conv);
    store.saveConversations(fresh.slice(0, 100));
  }
  res.json({ conversationId: conv.id, ...out, coordination: collaboration, routing });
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
  const id = String(req.params.id || '').trim();
  const existed = store.conversations().some((x) => x.id === id);
  store.deleteConversation(id);
  res.json({ ok: true, deleted: true, existed });
});

app.get('/api/tasks', (req, res) => {
  // Primero se invalidan los procedurales antiguos (tu política MICRA intacta) y luego se filtra:
  // así ?status=completed solo devuelve modelos IA/editados válidos, no invalidados renombrados.
  let list = store.tasks().map((task) => (
    isProceduralBuildGeneration(task)
      ? { ...task, status: 'failed', error: 'Resultado procedural antiguo invalidado: no es una reconstrucción IA.', result: null }
      : task
  ));
  if (req.query.type) list = list.filter((t) => t.type === req.query.type);
  if (req.query.sessionKind) list = list.filter((t) => t.sessionKind === req.query.sessionKind);
  if (req.query.status) list = list.filter((t) => t.status === req.query.status);
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
  res.json(list.slice(0, limit));
});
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
  if (t.type === 'generate-minecraft') return res.status(409).json({ error: 'El generador Minecraft no tiene reintento automático; vuelve a pulsar «Generar .mcaddon» en la sesión.' });
  const has = t.type === 'generate-image' ? imageCandidates().length : t.type === 'generate-video' ? videoCandidates().length : t.type === 'generate-3d' ? threeDCandidates().length : llmCandidates().length;
  res.json(patchTask(t.id, { status: has ? 'queued' : 'needs-provider', attempts: (t.attempts || 0) + 1, error: null }));
});

// --- Generadores reales
app.post('/api/generators/minecraft', async (req, res) => {
  const b = req.body || {};
  const identifier = String(b.identifier || 'criatura_myia').toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 40) || 'criatura_myia';
  const name = String(b.name || 'MY_IA Bedrock').slice(0, 60);
  const asPack = b.format === 'mcpack';
  const task = addTask({ type: 'generate-minecraft', sessionKind: 'minecraft', prompt: String(b.creatureName || 'Criatura MY_IA').slice(0, 60), status: 'running', result: 'Empaquetando Behavior Pack y Resource Pack Bedrock.' });
  let addon;
  try { addon = await buildMinecraftAddon({
    name, creatureName: String(b.creatureName || 'Criatura MY_IA').slice(0, 60), identifier,
    health: Math.min(500, Math.max(1, Number(b.health) || 20)), damage: Math.min(100, Math.max(0, Number(b.damage) || 3)),
    color: String(b.color || '#4080ff'), hostile: b.hostile !== false,
  }); }
  catch (e) {
    patchTask(task.id, { status: 'failed', error: String(e.message) });
    return res.status(500).json({ error: `No se pudo generar el paquete Minecraft: ${e.message}` });
  }
  patchTask(task.id, { status: 'completed', result: `Paquete ${asPack ? '.mcpack' : '.mcaddon'} generado con BP/RP.` });
  const zipName = `${SLUG(name)}${asPack ? '.mcpack' : '.mcaddon'}`;
  res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);
  res.setHeader('Content-Type', 'application/zip');
  res.send(asPack ? addon.mcpack : addon.mcaddon);
});
app.post('/api/generators/skeleton', async (req, res) => {
  const b = req.body || {};
  const { buffer } = await buildSkeleton({ projectName: String(b.projectName || 'Proyecto MY_IA').slice(0, 80), engine: b.engine === 'web' ? 'web' : b.engine === 'android' ? 'android' : 'unity', genre: String(b.genre || '2d'), controls: Array.isArray(b.controls) ? b.controls.slice(0, 8) : [], players: Math.min(4, Math.max(1, Number(b.players) || 1)) });
  res.setHeader('Content-Disposition', `attachment; filename="${SLUG(b.projectName || 'proyecto')}-esqueleto.zip"`);
  res.send(buffer);
});
/* ---- SETUP de Windows (Fase 7): compilar instalador y empaquetar ZIP descargable ---- */
const SETUP_DIR = path.join(ROOT, 'Setup');
const SETUP_DIST = path.join(PROJECTS_ROOT, '_setup-dist');
const SETUP_VERSION = '1.4.0';
let setupBuildState = { state: 'idle', startedAt: null, finishedAt: null, error: null, logTail: '' };
function setupExeInfo() {
  try {
    const files = fs.readdirSync(SETUP_DIR);
    const exe = files.find((f) => /\.exe$/i.test(f) && /setup/i.test(f)) || files.find((f) => /\.exe$/i.test(f));
    if (!exe) return null;
    const p = path.join(SETUP_DIR, exe); const st = fs.statSync(p);
    return { name: exe, bytes: st.size, builtAt: st.mtime.toISOString() };
  } catch { return null; }
}
async function packageSetupZip() {
  const exe = setupExeInfo();
  if (!exe) throw new Error('No existe instalador compilado en Setup/ (pulsa «Compilar instalador» primero).');
  fs.mkdirSync(SETUP_DIST, { recursive: true });
  const zipName = `MY_IA_SETUP_v${SETUP_VERSION}.zip`;
  const zip = new JSZip();
  zip.file(exe.name, fs.readFileSync(path.join(SETUP_DIR, exe.name)));
  zip.file('LEEME_INSTALACION.txt', `MY_IA v${SETUP_VERSION} — Instalador para Windows (x64)\n\n1) Ejecuta ${exe.name} y sigue el asistente NSIS.\n2) Este paquete NO incluye claves API ni archivos .env: configúralos tras instalar (panel de Modelos).\n3) Los modelos grandes (Modelos_AI) se ejecutan vía proveedores externos/ZeroGPU según el coordinador.\nArchivo: ${exe.name} · ${(exe.bytes / 1048576).toFixed(1)} MB · compilado ${exe.builtAt}\n`);
  zip.file('version.json', JSON.stringify({ version: SETUP_VERSION, exe: exe.name, bytes: exe.bytes, builtAt: exe.builtAt, packagedAt: new Date().toISOString() }, null, 2));
  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  fs.writeFileSync(path.join(SETUP_DIST, zipName), buf);
  return { zipName, bytes: buf.length, exe: exe.name, exeBytes: exe.bytes };
}
app.get('/api/setup/status', (_req, res) => {
  const exe = setupExeInfo();
  const zipPath = path.join(SETUP_DIST, `MY_IA_SETUP_v${SETUP_VERSION}.zip`);
  const zip = fs.existsSync(zipPath) ? { name: path.basename(zipPath), bytes: fs.statSync(zipPath).size } : null;
  res.json({ building: setupBuildState.state === 'running', state: setupBuildState.state, exe, zip, error: setupBuildState.error, logTail: setupBuildState.logTail.slice(-1500), canBuild: fs.existsSync(path.join(ROOT, 'apps', 'desktop', 'package.json')), version: SETUP_VERSION });
});
app.post('/api/setup/package', async (_req, res) => {
  try { const r = await packageSetupZip(); res.json({ ok: true, ...r, url: relDownload(`_setup-dist/${r.zipName}`) }); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
app.post('/api/setup/build', (_req, res) => {
  if (setupBuildState.state === 'running') return res.status(409).json({ error: 'Ya hay una compilación en curso' });
  const desktopDir = path.join(ROOT, 'apps', 'desktop');
  if (!fs.existsSync(path.join(desktopDir, 'package.json'))) return res.status(400).json({ error: 'La compilación solo está disponible en el entorno de desarrollo (apps/desktop no presente en esta instalación).' });
  setupBuildState = { state: 'running', startedAt: new Date().toISOString(), finishedAt: null, error: null, logTail: '' };
  const child = spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build:installer'], { cwd: desktopDir, windowsHide: true });
  const pushLog = (d) => { setupBuildState.logTail = (setupBuildState.logTail + String(d)).slice(-8000); };
  child.stdout.on('data', pushLog); child.stderr.on('data', pushLog);
  child.on('error', (e) => { setupBuildState.state = 'error'; setupBuildState.error = String(e.message); setupBuildState.finishedAt = new Date().toISOString(); });
  child.on('close', async (code) => {
    setupBuildState.finishedAt = new Date().toISOString();
    if (code !== 0) { setupBuildState.state = 'error'; setupBuildState.error = `electron-builder terminó con código ${code}`; return; }
    try { await packageSetupZip(); setupBuildState.state = 'done'; }
    catch (e) { setupBuildState.state = 'error'; setupBuildState.error = e.message; }
  });
  res.json({ ok: true, building: true });
});

/* ---- Memoria visual de Airi: referencias analizadas localmente (sin enviarlas fuera) ---- */
app.get('/api/visual/refs', (req, res) => res.json(listVisualRefs(String(req.query.category || ''))));
app.get('/api/visual/profile', (_req, res) => res.json(visualProfileSummary()));
app.post('/api/visual/analyze', async (req, res) => {
  const rel = String(req.body?.imagePath || '');
  const abs = safeJoin(PROJECTS_ROOT, rel);
  if (!abs || !fs.existsSync(abs)) return res.status(400).json({ error: 'Imagen no encontrada en Proyectos (súbela primero desde el chat o /api/files/upload).' });
  try {
    const ref = await ingestVisualRef({ absPath: abs, hint: String(req.body?.hint || path.basename(abs)) });
    res.json({ ok: true, ref });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.delete('/api/visual/refs/:id', (req, res) => {
  deleteVisualRef(req.params.id) ? res.json({ ok: true }) : res.status(404).json({ error: 'Referencia no encontrada' });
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

// --- Análisis de archivos + memoria de conocimiento (local/persistente)
app.post('/api/files/analyze', upload.single('file'), async (req, res) => {
  try {
    let name = String(req.body?.name || req.file?.originalname || '');
    let mime = String(req.body?.mime || req.file?.mimetype || '');
    let buf = null;
    if (req.file?.buffer) buf = req.file.buffer;
    else if (req.body?.path) {
      const dest = safeJoin(PROJECTS_ROOT, String(req.body.path));
      if (!dest || !fs.existsSync(dest)) return res.status(404).json({ error: 'Archivo no encontrado en Proyectos' });
      buf = fs.readFileSync(dest); name = name || path.basename(dest);
    } else if (req.body?.dataUrl) {
      const m = String(req.body.dataUrl).match(/^data:([^;]+);base64,(.+)$/);
      if (m) { mime = mime || m[1]; buf = Buffer.from(m[2], 'base64'); }
    }
    if (!buf) return res.status(400).json({ error: 'Falta archivo (file), path o dataUrl' });
    if (!name) name = 'archivo';
    if (BLOCKED_EXT.test(name)) return res.status(400).json({ error: `Extensión no permitida por seguridad: ${name}` });
    // Trabajo sobre copia: archivos tipo tesis (.tex) o cuando el cliente pide copy=true se analizan en una copia bajo _tmp; el original no se modifica.
    let copyPath = null;
    const isThesisLike = /(^|[\s\-_.])tesis(\b|_)/i.test(name) || extOf(name) === 'tex';
    if (req.body?.copy === true || isThesisLike) {
      const c = copyFileForWork(buf, name);
      buf = fs.readFileSync(c.abs);
      copyPath = c.copyPath;
    }
    const analysis = await analyzeBuffer(buf, name, mime);
    if (copyPath) analysis.copyPath = copyPath;
    // indexa en memoria de conocimiento si se pidió o por defecto para documentos/código
    const learn = req.body?.learn !== 'false' && req.body?.learn !== false;
    const projectId = String(req.body?.projectId || 'general');
    const conversationId = String(req.body?.conversationId || '');
    let knowledge = null;
    if (learn && (analysis.text || analysis.summary)) {
      knowledge = upsertKnowledge({
        kind: analysis.kind === 'image' ? 'image' : (analysis.kind === 'video' ? 'video' : (['text','word','excel','powerpoint','pdf','archive','file'].includes(analysis.kind) ? (extOf(name).match(/^(js|mjs|cjs|ts|tsx|jsx|py|php|html|css|json|xml|sql|c|cpp|h|java|kt|go|rs|rb|sh|ps1)$/) ? 'code' : 'document') : 'document')),
        projectId, conversationId, title: name, sourceName: name, sourcePath: req.body?.path ? String(req.body.path) : '', mime,
        summary: analysis.summary || '',
        text: analysis.text || '',
        meta: { ...analysis.meta, bytes: analysis.bytes, ext: analysis.ext, kind: analysis.kind },
        tags: [analysis.kind, analysis.ext, projectId].filter(Boolean),
      });
    }
    res.json({ ok: true, analysis: { ...analysis, text: String(analysis.text || '').slice(0, 12000) }, knowledge: knowledge ? { id: knowledge.id, title: knowledge.title, kind: knowledge.kind, projectId: knowledge.projectId } : null });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/knowledge', (req, res) => {
  res.json(listKnowledge({ projectId: req.query.projectId ? String(req.query.projectId) : undefined, kind: req.query.kind ? String(req.query.kind) : undefined, q: req.query.q ? String(req.query.q) : undefined, limit: Number(req.query.limit || 50) }));
});
app.get('/api/knowledge/:id', (req, res) => { const k = getKnowledge(req.params.id); k ? res.json(k) : res.status(404).json({ error: 'No encontrado' }); });
app.delete('/api/knowledge/:id', (req, res) => res.json(deleteKnowledge(req.params.id)));
app.post('/api/knowledge/clear', (req, res) => res.json(clearKnowledge({ projectId: req.body?.projectId ? String(req.body.projectId) : undefined })));

// Copia de trabajo (para editar sin tocar el original)
app.post('/api/files/copy', upload.single('file'), (req, res) => {
  try {
    let buf = null; let name = '';
    if (req.file?.buffer) { buf = req.file.buffer; name = req.file.originalname || 'archivo'; }
    else if (req.body?.path) {
      const dest = safeJoin(PROJECTS_ROOT, String(req.body.path));
      if (!dest || !fs.existsSync(dest) || !fs.statSync(dest).isFile()) return res.status(404).json({ error: 'Archivo no encontrado en Proyectos' });
      buf = fs.readFileSync(dest); name = path.basename(dest);
    } else if (req.body?.dataUrl) {
      const m = String(req.body.dataUrl).match(/^data:([^;]+);base64,(.+)$/);
      if (!m) return res.status(400).json({ error: 'dataUrl inválido' });
      buf = Buffer.from(m[2], 'base64'); name = String(req.body.name || 'archivo');
    } else return res.status(400).json({ error: 'Falta archivo (file) o path' });
    if (BLOCKED_EXT.test(name)) return res.status(400).json({ error: `Extensión no permitida por seguridad: ${name}` });
    const c = copyFileForWork(buf, name);
    res.json({ ok: true, copyPath: c.copyPath, note: 'Copia de trabajo creada en _tmp; el original no se modifica.' });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Creación de documentos (md/txt/csv/html/xlsx vía Node; docx/pptx vía python-docx/python-pptx)
app.post('/api/documents/create', async (req, res) => {
  try {
    const b = req.body || {};
    const kind = String(b.kind || '').toLowerCase();
    if (!['md', 'txt', 'csv', 'html', 'docx', 'pptx', 'xlsx'].includes(kind)) return res.status(400).json({ error: 'kind soportado: md, txt, csv, html, docx, pptx, xlsx' });
    const dir = safeJoin(PROJECTS_ROOT, String(b.projectId || 'general'));
    if (!dir) return res.status(400).json({ error: 'projectId inválido' });
    const result = await createDocument({ ...(b.spec || {}), kind, name: b.name || undefined, dir });
    res.json({ ok: true, file: { name: result.name, path: result.path, kind: result.kind, url: `/api/files/download?path=${encodeURIComponent(result.path)}` } });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Exportación a PDF solo si hay libreoffice/soffice en PATH; si no, estado honesto bloqueado
app.post('/api/documents/export', (req, res) => {
  try {
    const b = req.body || {};
    const inRel = String(b.path || '');
    if (!inRel) return res.status(400).json({ error: 'Falta path del archivo' });
    const dest = safeJoin(PROJECTS_ROOT, String(b.outDir || '_exports'));
    if (!dest) return res.status(400).json({ error: 'ruta inválida' });
    const input = safeJoin(PROJECTS_ROOT, inRel);
    if (!input || !fs.existsSync(input) || !fs.statSync(input).isFile()) return res.status(404).json({ error: 'Archivo no encontrado' });
    fs.mkdirSync(dest, { recursive: true });
    let out = null;
    for (const tool of ['libreoffice', 'soffice']) {
      try {
        const outPath = String(execFileSync(tool, ['--headless', '--convert-to', 'pdf', '--outdir', dest, input], { encoding: 'utf8', timeout: 120000, windowsHide: true }).trim() || '').trim();
        if (outPath) { out = path.join(dest, path.basename(outPath)); break; }
      } catch { /* siguiente herramienta */ }
    }
    if (!out) return res.json({ ok: false, blocked: true, error: 'Exportación a PDF no disponible: no se encontró libreoffice/soffice en PATH. Instálalo para exportar a PDF.' });
    res.json({ ok: true, path: path.relative(PROJECTS_ROOT, out).split(path.sep).join('/'), note: 'PDF generado.' });
  } catch (e) { res.status(500).json({ error: e.message }); }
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
  const imagePaths = Array.isArray(b.imagePaths) ? b.imagePaths.slice(0, 4).map(String) : [];
  const imagePath = String(b.imagePath || '');
  const prompt = String(b.prompt || '').trim();
  const priority = b.priority && typeof b.priority === 'object'
    ? b.priority
    : { geometry: String(b.provider || b.params?.provider || 'auto') };
  const result = await build3dFromChat(prompt, imagePath, {
    sessionKind: 'build',
    imagePaths,
    baseTaskId: String(b.baseTaskId || ''),
    priority,
  });
  if (!result?.task) return res.status(400).json({ error: 'Usa una instrucción de creación/edición 3D y adjunta la imagen desde el chat de Cuerpo 3D.' });
  const status = result.task.status === 'completed' ? 200 : result.task.status === 'failed' ? 502 : 202;
  res.status(status).json({ task: result.task, reply: result.reply, url: result.task.result?.url || null, provider: result.task.provider || null });
});

/* ---------------- Cuerpo 3D: inferencia seleccionada + edición/exportación local ----------------
   Blender procesa mallas existentes, pero nunca sustituye a un motor de generación IA. */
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
  try { return parseGlbStats(fs.readFileSync(abs)); } catch { return null; }
}
function latestBuildModel(baseTaskId = '', sessionKind = 'build') {
  const pool = store.tasks().filter((x) => x.type === 'generate-3d' && x.sessionKind === sessionKind && x.status === 'completed' && x.result?.abs && !isProceduralBuildGeneration(x));
  const t = baseTaskId ? pool.find((x) => x.id === baseTaskId) : pool[0];
  if (!t) return null;
  const abs = safeJoin(PROJECTS_ROOT, t.result.abs);
  return abs && fs.existsSync(abs) ? { task: t, abs, rel: t.result.abs } : null;
}
/* Hunyuan3D-2.1 remoto: Space oficial de Tencent en Hugging Face (ZeroGPU), endpoint /generation_all (fn_index 5 verificado con gradio_client).
   Solo se invoca tras la selección explícita de Hunyuan en el coordinador; la imagen se envía al servicio remoto.
   El cliente Gradio se carga con createRequire desde una copia transportable (dev: services/api/node_modules; paquete: recurso extra), sin code-splitting en el bundle CJS. */
let gradioClientMod = null;
async function loadGradioClient() {
  if (gradioClientMod) return gradioClientMod;
  const { createRequire } = await import('node:module');
  const req = createRequire(path.join(ROOT, 'services', 'api', 'src', 'server.mjs'));
  const candidates = [process.env.MYIA_GRADIO_CLIENT, path.join(ROOT, 'services', 'api', 'node_modules', '@gradio', 'client', 'dist', 'index.cjs')].filter(Boolean);
  for (const c of candidates) { if (fs.existsSync(c)) { gradioClientMod = req(c); return gradioClientMod; } }
  gradioClientMod = req('@gradio/client');
  return gradioClientMod;
}
const PREP_PY = String.raw`
import bpy, sys
from collections import deque
import numpy as np
argv = sys.argv[sys.argv.index('--') + 1:]
src, dst = argv[0], argv[1]
img = bpy.data.images.load(src)
w0, h0 = img.size
px = np.empty(len(img.pixels), dtype=np.float32); img.pixels.foreach_get(px)
arr = px.reshape(h0, w0, 4)[::-1].copy()
scale = min(1.0, 640 / max(w0, h0))
if scale < 1.0:
    nw, nh = max(8, int(w0 * scale)), max(8, int(h0 * scale))
    ys = (np.arange(nh) / scale).astype(int); xs = (np.arange(nw) / scale).astype(int)
    arr = arr[np.ix_(ys, xs)]
    h0, w0 = nh, nw
rgb = arr[:, :, :3]
mask = np.zeros((h0, w0), dtype=bool)
q = deque()
for x in range(w0):
    for y in (0, h0 - 1):
        if not mask[y, x]: mask[y, x] = True; q.append((y, x))
for y in range(h0):
    for x in (0, w0 - 1):
        if not mask[y, x]: mask[y, x] = True; q.append((y, x))
tol = 0.10
while q:
    y, x = q.popleft()
    c = rgb[y, x]
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        ny, nx = y + dy, x + dx
        if 0 <= ny < h0 and 0 <= nx < w0 and not mask[ny, nx] and float(np.abs(rgb[ny, nx] - c).max()) <= tol:
            mask[ny, nx] = True; q.append((ny, nx))
fg = ~mask
ratio = float(fg.mean())
if ratio > 0.65 or int(fg.sum()) < 50:
    print('PREP_FALLBACK', round(ratio, 3))
    sys.exit(0)
ys, xs = np.nonzero(fg)
y0, y1, x0, x1 = int(ys.min()), int(ys.max()), int(xs.min()), int(xs.max())
pad = max(4, int(0.06 * max(y1 - y0, x1 - x0)))
y0 = max(0, y0 - pad); y1 = min(h0 - 1, y1 + pad); x0 = max(0, x0 - pad); x1 = min(w0 - 1, x1 + pad)
crop = arr[y0:y1 + 1, x0:x1 + 1]
ch, cw = crop.shape[:2]
S = max(ch, cw)
canvas = np.ones((S, S, 4), dtype=np.float32)
oy = (S - ch) // 2; ox = (S - cw) // 2
canvas[oy:oy + ch, ox:ox + cw] = crop
cmask = mask[y0:y1 + 1, x0:x1 + 1]
sub = canvas[oy:oy + ch, ox:ox + cw]
sub[cmask] = (1.0, 1.0, 1.0, 1.0)
canvas[oy:oy + ch, ox:ox + cw] = sub
out = bpy.data.images.new('prep', S, S, alpha=False)
out.pixels = canvas[::-1].ravel().astype(np.float32)
out.filepath_raw = dst; out.file_format = 'PNG'; out.save()
print('PREP_OK', S)
`;

/* Recorte de fondo obligatorio antes de Hunyuan: región creciente desde los bordes
   (tolera degradados) -> personaje centrado en lienzo cuadrado 1:1 blanco. Con Blender
   headless (sin dependencias nuevas). Si falla, se usa la imagen original. */
async function prepareHunyuanImage(imageAbs) {
  const blender = findBlender();
  if (!blender) { console.warn('[MY_IA prep imagen] Blender no disponible; imagen original'); return imageAbs; }
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'myia-prep-'));
    const outPng = path.join(dir, 'prep.png');
    const scriptPath = path.join(dir, 'prep.py');
    fs.writeFileSync(scriptPath, PREP_PY, 'utf8');
    let blenderOut = '';
    await new Promise((resolve, reject) => {
      const p = spawn(blender, ['-b', '--factory-startup', '--python', scriptPath, '--', imageAbs, outPng], { windowsHide: true });
      p.stdout.on('data', (d) => { blenderOut += d; }); p.stderr.on('data', (d) => { blenderOut += d; });
      const t = setTimeout(() => { try { p.kill(); } catch {} reject(new Error('prep timeout')); }, 120000);
      p.on('error', reject);
      p.on('close', (code) => { clearTimeout(t); if (code === 0) resolve(); else reject(new Error('prep Blender ' + code + ': ' + blenderOut.slice(-300))); });
    });
    // Recorte no fiable (fondo sin separar): mejor la imagen original que un lienzo mal enmascarado.
    if (blenderOut.includes('PREP_FALLBACK')) { console.warn('[MY_IA prep imagen] recorte no fiable; imagen original'); return imageAbs; }
    if (!fs.existsSync(outPng)) throw new Error('prep sin salida');
    return outPng;
  } catch (e) { console.warn('[MY_IA prep imagen] fallback a original:', e.message); return imageAbs; }
}

function glbHasTexture(buf) {
  try {
    const jlen = buf.readUInt32LE(12);
    const j = JSON.parse(buf.subarray(20, 20 + jlen).toString('utf8'));
    return (j.textures?.length || 0) > 0 || (j.materials?.length || 0) > 0;
  } catch { return false; }
}

async function hunyuanRemoteGenerate({ imageAbs, hfToken = '' }) {
  const HOST = 'https://tencent-hunyuan3d-2-1.hf.space';
  if (!imageAbs || !fs.existsSync(imageAbs)) throw new Error('Hunyuan3D remoto necesita una imagen de referencia');
  if (fs.statSync(imageAbs).size > MAX_THREE_D_REFERENCE_BYTES) throw new Error('La imagen de referencia supera 9 MB para Hunyuan3D');
  const prepared = await prepareHunyuanImage(imageAbs);
  const { Client } = await loadGradioClient();
  const blob = new Blob([fs.readFileSync(prepared)], { type: 'image/png' });
  const base = { image: blob, mv_image_front: null, mv_image_back: null, mv_image_left: null, mv_image_right: null, guidance_scale: 5, seed: 1234, randomize_seed: false };
  const attempt = async (token, lightAll) => {
    const client = await Client.connect(HOST, token ? { token } : undefined);
    let result; let kind = 'all'; let genAllError = '';
    try {
      result = await client.predict('/generation_all', lightAll
        ? { ...base, steps: 5, octree_resolution: 128, check_box_rembg: true, num_chunks: 1000 }
        : { ...base, steps: 12, octree_resolution: 192, check_box_rembg: true, num_chunks: 4000 });
    } catch (e) {
      // Cupo ZeroGPU: solo forma, PERO con rembg activo para no reconstruir el fondo
      kind = 'shape';
      genAllError = String(e.message || e).slice(0, 160);
      result = await client.predict('/shape_generation', { ...base, steps: 5, octree_resolution: 128, check_box_rembg: true, num_chunks: 1000 });
    }
    const items = (result.data || []).map((d) => (d && typeof d === 'object' && d.value && typeof d.value === 'object') ? d.value : d);
    const files = items.filter((d) => d && typeof d === 'object' && (d.url || d.path));
    const glb = files.find((d) => String(d.path || d.url || '').toLowerCase().endsWith('.glb')) || files[0];
    if (!glb) throw new Error('Hunyuan Space no devolvió un archivo descargable');
    const url = glb.url ? (String(glb.url).startsWith('http') ? glb.url : HOST + glb.url) : HOST + '/file=' + encodeURIComponent(glb.path);
    const dl = await fetch(url);
    if (!dl.ok) throw new Error('Descarga GLB Hunyuan HTTP ' + dl.status);
    return { buf: Buffer.from(await dl.arrayBuffer()), kind, genAllError };
  };
  const run = async (token) => {
    let r = await attempt(token, false);
    if (!glbHasTexture(r.buf) && r.kind !== 'all') {
      // Salió white-mesh sin materiales: reintentar la salida completa texturizada (ligera)
      let retryError = '';
      try { const r2 = await attempt(token, true); if (glbHasTexture(r2.buf)) r = r2; else retryError = r2.genAllError || 'salida sin texturas'; } catch (e) { retryError = String(e.message || e).slice(0, 160); }
      if (!glbHasTexture(r.buf)) r.buf.hunyuanNote = `solo malla blanca sin textura (generation_all rechazado: ${(retryError || r.genAllError || 'cupo ZeroGPU').slice(0, 140)})`;
    }
    return r.buf;
  };
  const token = String(hfToken || process.env.HF_TOKEN || '');
  try {
    return await run(token || undefined);
  } catch (firstError) {
    // Un token no válido no debe bloquear la ruta anónima gratuita del Space público.
    if (!token) throw firstError;
    try { return await run(undefined); } catch { throw firstError; }
  }
}
/* Petición de chat Minecraft -> parámetros del empaquetador Bedrock (nombre, id, colores, tamaño de textura). */
function parseMinecraftRequest(text) {
  const t = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const quoted = text.match(/["“”'«»]([^"“”'«»]{2,40})["“”'«»]/);
  const called = text.match(/(?:llamad[oa]|nombre|se llama)\s+([A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9 _-]{2,40})/i);
  const rawName = (quoted?.[1] || called?.[1] || 'Criatura MY_IA').trim();
  // Corta la frase al primer conector: "Sombra Neon con textura 32x32" -> "Sombra Neon"
  const creatureName = (rawName.split(/\s+(?:con|que|de|y|para|en|del)\s+/i)[0].trim().split(/\s+/).slice(0, 4).join(' ') || 'Criatura MY_IA');
  const identifier = creatureName.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'criatura_myia';
  const hex = text.match(/#([0-9a-f]{6})/i)?.[0];
  const colorWords = { rojo: '#ef4444', azul: '#3b82f6', verde: '#22c55e', morado: '#a855f7', purpura: '#a855f7', violeta: '#8b5cf6', dorado: '#eab308', amarillo: '#facc15', blanco: '#e5e7eb', negro: '#111827', rosa: '#ec4899', naranja: '#f97316', cian: '#06b6d4', turquesa: '#14b8a6' };
  let color = hex || '';
  if (!color) for (const [w, c] of Object.entries(colorWords)) if (t.includes(w)) { color = c; break; }
  color = color || '#4080ff';
  const color2 = t.includes('morado') || t.includes('violeta') ? '#22c55e' : '#a855f7';
  const hostile = !/(mascota|amigo|pacific|pasiv|oveja|vaca|aldeano)/.test(t);
  const sizeM = t.match(/\b(16|32|64)\s*x\s*(16|32|64)\b/) || t.match(/(?:textura|texturas|pixel art)[^0-9]{0,12}(16|32|64)/);
  const textureSize = Math.max(16, Math.min(64, Number(sizeM?.[1]) || 64));
  const health = Number(text.match(/(\d{1,3})\s*(?:hp|de vida|salud)/i)?.[1] || (hostile ? 40 : 20));
  const damage = Number(text.match(/(?:dano|daño|ataque)\D{0,6}(\d{1,2})/i)?.[1] || 5);
  return { name: `${creatureName} MY_IA`, creatureName, identifier, health: Math.max(1, Math.min(500, health)), damage: Math.max(0, Math.min(100, damage)), color, color2, hostile, textureSize };
}

async function build3dFromChat(text, imagePathRel, opts = {}) {
  const sessionKind = String(opts.sessionKind || 'build');
  const imagePathsIn = Array.isArray(opts.imagePaths) && opts.imagePaths.length ? opts.imagePaths.slice(0, 4).map(String) : (imagePathRel ? [String(imagePathRel)] : []);
  const low = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const has = (...ws) => ws.some((w) => low.includes(w));
  const subject = has('3d', 'tridimensional', 'modelo', 'personaje', 'gato', 'criatura', 'dragón', 'dragon', 'monstruo', 'mascota', 'humano', 'robot', 'guerrero', 'mago', 'héroe', 'heroe', 'animal', 'perro', 'caballo', 'estructura', 'edificio', 'castillo', 'torre', 'personajes', 'hombre', 'mujer', 'cuerpo', 'atletico', 'atlético', 'musculoso', 'figura humana', 'deportista', 'villano', 'cyberpunk', 'alquimista', 'gabardina', 'frasco');
  const createIntent = has('crea', 'crear', 'genera', 'generar', 'inventa', 'inventar', 'imagina', 'imaginar', 'hazme', 'haz ', 'diseña', 'disena', 'convierte', 'modela', 'construye', 'prepara un modelo');
  const editIntent = has('cambia', 'modifica', 'mejora', 'completa', 'agranda', 'achica', 'anade', 'agrega', 'anadele', 'agregale', 'quita', 'pinta', 'colorea', 'viste', 'postura', 'anima', 'agrandar', 'agranda los ojos', 'mueva', 'mueve', 'camina', 'camine', 'corre', 'levanta', 'saluda', 'animar');
  const latest = latestBuildModel(String(opts.baseTaskId || ''), sessionKind);
  let mode = null;
  const explicitNewModel = has('otro nuevo', 'desde cero', 'nuevo modelo');
  // «Haz que camine/salude» es una EDICIÓN de animación, no una creación: gana a «haz » de createIntent.
  const animatedEdit = /(camin|muev|salud|levant|anim|corr)/.test(low);
  const editRequest = editIntent && !explicitNewModel && (!createIntent || animatedEdit);
  const imageOnlyAnalysis = has('solo analiza', 'solo describe', 'analiza sin generar', 'describe la imagen', 'que ves en esta imagen', 'no generes', 'sin generar');
  if (editRequest && !latest) return { source: 'build3d', reply: 'No hay un modelo base disponible para editar en esta sesión. Genera un personaje primero o selecciona una versión válida; no he creado ni sustituido ningún modelo.' };
  if (editRequest) mode = 'edit';
  else if ((createIntent && subject) || has('3d', 'tridimensional') || (imagePathsIn.length > 0 && !imageOnlyAnalysis)) mode = 'generate';
  if (!mode && opts.force3d) mode = 'generate'; // selección manual de un motor 3D en el chat
  if (!mode) return null;
  const isFusion = imagePathsIn.length > 1;
  const inheritedImagePaths = mode === 'edit'
    ? (Array.isArray(latest.task.params?.imagePaths) ? latest.task.params.imagePaths : latest.task.params?.imagePath ? [latest.task.params.imagePath] : [])
    : [];
  const projectImagePaths = [...new Set([...imagePathsIn, ...inheritedImagePaths])].slice(0, 4);
  const projectId = mode === 'edit' ? (latest.task.params?.projectId || latest.task.id) : newId();
  const planTask = addTask({ type: 'coordinate', sessionKind, prompt: text, status: 'running', agent: 'airi-coordinadora', result: sessionKind === 'build'
    ? (isFusion ? `Plan: validar ${imagePathsIn.length} referencias; el runtime propio puede recibirlas todas; los motores externos usan una referencia → verificar geometría y exportaciones` : 'Plan: validar instrucción y referencias → seleccionar un runtime 3D disponible → verificar geometría y exportaciones (sin sustitución procedural)')
    : (isFusion ? `Plan: validar ${imagePathsIn.length} referencias; usar la primera como entrada de generación y conservar las demás en el proyecto → geometría → exportaciones verificadas` : 'Plan: validar instrucción y referencias → geometría (TRELLIS.2 si hay proveedor; si no Blender) → materiales/rig → exportaciones verificadas') });
  const task = addTask({ type: 'generate-3d', sessionKind, prompt: text, status: 'running', params: { mode, imagePath: projectImagePaths[0] || '', imagePaths: projectImagePaths, projectId, baseTaskId: mode === 'edit' ? latest.task.id : null } });
  const stepAnalysis = addTask({ type: 'coordinate-step', sessionKind, prompt: text, status: 'running', agent: 'validacion-referencias', result: 'Comprobación de archivos y rutas; no es análisis semántico de imagen', parentId: task.id });
  const stepGeometry = addTask({ type: 'coordinate-step', sessionKind, prompt: text, status: 'queued', agent: 'geometria', result: sessionKind === 'build' ? 'Seleccionar runtime 3D compatible; Blender no se usa como generador' : 'Geometría 3D (TRELLIS.2 remoto si hay clave; si no Blender local)', parentId: task.id });
  const stepRig = addTask({ type: 'coordinate-step', sessionKind, prompt: text, status: 'queued', agent: 'materiales-rig-export', result: sessionKind === 'build' ? 'Verificar y reportar solo materiales, rig y animaciones que existan en la malla exportada' : 'Materiales, rig/animación si aplica y exportación de los formatos que el motor pueda producir', parentId: task.id });
  const name = text.slice(0, 60);
  try {
    const genRel = `_generados3d/${task.id}`;
    const genAbsDir = safeJoin(PROJECTS_ROOT, genRel);
    fs.mkdirSync(genAbsDir, { recursive: true });
    const imageAbsList = imagePathsIn.map((p) => safeJoin(PROJECTS_ROOT, p) || '').filter((p) => p && fs.existsSync(p) && fs.statSync(p).isFile() && fs.statSync(p).size > 0);
    if (imageAbsList.length !== imagePathsIn.length) throw new Error('No se pudo localizar una o más imágenes de referencia subidas; no se generó un modelo sin esas referencias.');
    const imageAbs = imageAbsList[0] || '';
    const imageUsable = imageAbs;
    const imageJoined = imageAbsList.join(';');
    patchTask(stepAnalysis.id, { status: 'completed', result: `Archivos de referencia verificados: ${imageAbsList.length} · modo: ${mode}${isFusion ? ' · múltiples referencias' : ''}; esto no equivale a análisis semántico local` });
    patchTask(stepGeometry.id, { status: 'running' });
    const prefGeo = String(opts.priority?.geometry || 'auto');
    let engine = '';
    let providerName = 'blender-local';
    let fallbackReasons = [];
    let recoveryNote = '';
    if (sessionKind !== 'build') {
      const prefTex = String(opts.priority?.texture || 'auto');
      const wantHunyuan = prefGeo === 'hunyuan3d';
      if (mode === 'generate' && wantHunyuan && imageUsable && prefGeo !== 'blender' && prefTex !== 'blender') {
        try {
          const glbBuf = await hunyuanRemoteGenerate({ imageAbs: imageUsable, hfToken: String(opts.hfToken || process.env.HF_TOKEN || '') });
          const srcGlb = path.join(genAbsDir, 'fuente.glb');
          fs.writeFileSync(srcGlb, glbBuf);
          engine = 'Hunyuan3D-2.1 (GPU remota ZeroGPU vía Space oficial)';
          providerName = 'hunyuan3d';
          if (findBlender()) await runBlenderOnce({ mode: 'edit', genAbsDir, sourceAbs: srcGlb, imageAbs: '', prompt: 'limpia el plano base del suelo y autorig esqueleto humanoide' });
          else fs.copyFileSync(srcGlb, path.join(genAbsDir, 'modelo.glb'));
        } catch (e) { fallbackReasons.push(`Hunyuan3D no respondió: ${e.message}`); engine = ''; }
      }
      if (mode === 'generate' && !engine && prefGeo !== 'blender' && prefTex !== 'blender' && threeDCandidates().length && imageUsable) {
        try {
          const ext = path.extname(imageUsable).toLowerCase();
          const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'image/png';
          const buf = fs.readFileSync(imageUsable);
          if (buf.length > 9 * 1024 * 1024) throw new Error('La imagen de referencia supera 9 MB para TRELLIS');
          const trellisImageUrl = `data:${mime};base64,${buf.toString('base64')}`;
          const out = await generateThreeD({ prompt: text, imageUrl: trellisImageUrl, params: {} });
          const dl = await fetch(out.url);
          if (!dl.ok) throw new Error(`Descarga del GLB de ${out.providerLabel}: HTTP ${dl.status}`);
          const srcGlb = path.join(genAbsDir, 'fuente.glb');
          fs.writeFileSync(srcGlb, Buffer.from(await dl.arrayBuffer()));
          engine = `TRELLIS.2 vía ${out.providerLabel}`;
          providerName = out.provider;
          if (findBlender()) await runBlenderOnce({ mode: 'edit', genAbsDir, sourceAbs: srcGlb, imageAbs: '', prompt: 'limpia el plano base del suelo y autorig esqueleto humanoide' });
          else fs.copyFileSync(srcGlb, path.join(genAbsDir, 'modelo.glb'));
        } catch (e) { fallbackReasons.push(`TRELLIS.2 no respondió: ${e.message}`); engine = ''; }
      }
      if (!engine) {
        if (!findBlender()) throw new Error('TRELLIS.2 IA necesita FAL_KEY, RUNWARE_API_KEY o THREE_D_API_URL en .env (con imagen de referencia), y Blender no está instalado para el motor local');
        try { await runBlenderOnce({ mode, genAbsDir, sourceAbs: mode === 'edit' ? latest.abs : '', imageAbs: imageJoined, prompt: text }); }
        catch (e1) {
          if (mode === 'edit' && /La instrucción no coincide|No añadí|No se añadieron piernas/.test(e1.message)) throw e1;
          fallbackReasons.push(`Primer intento Blender: ${e1.message}`);
          await runBlenderOnce({ mode, genAbsDir, sourceAbs: mode === 'edit' ? latest.abs : '', imageAbs: imageJoined, prompt: text });
        }
        engine = mode === 'edit' ? 'Blender local (edición del modelo actual)' : 'Blender local (geometría procedural)';
        providerName = 'blender-local';
      }
      recoveryNote = fallbackReasons.length ? ` Aviso: se usó recuperación tras estos fallos: ${fallbackReasons.join(' | ')}.` : '';
    } else {
      const configuredProviders = threeDCandidates();
      const route = resolveBuild3DRoute({
        mode,
        geometry: prefGeo,
        hasImage: Boolean(imageUsable),
        selfHostedRuntimeAvailable: configuredProviders.some((candidate) => candidate.name === 'custom'),
        trellisProviderAvailable: configuredProviders.length > 0 || Boolean(opts.browser3dKey),
        blenderAvailable: Boolean(findBlender()),
      });
      if (route.kind === 'unavailable') throw new Error(route.reason);
      if (route.kind === 'hunyuan-remote') {
        if (!modelStates().some((model) => model.id === 'hunyuan3d' && model.enabled)) {
          throw new Error('Hunyuan3D está desactivado en el coordinador de modelos.');
        }
        const glbBuf = await hunyuanRemoteGenerate({ imageAbs: imageUsable, hfToken: String(opts.hfToken || process.env.HF_TOKEN || '') });
        if (glbBuf.toString('ascii', 0, 4) !== 'glTF') throw new Error('Hunyuan3D remoto no devolvió un GLB válido.');
        const srcGlb = path.join(genAbsDir, 'fuente.glb');
        fs.writeFileSync(srcGlb, glbBuf);
        engine = 'Hunyuan3D-2.1 (Space externo de Tencent; imagen enviada al servicio)' + (glbBuf.hunyuanNote ? ` · ${glbBuf.hunyuanNote}` : '');
        providerName = 'hunyuan3d';
        if (findBlender()) await runBlenderOnce({ mode: 'edit', genAbsDir, sourceAbs: srcGlb, imageAbs: '', prompt: 'limpia el plano base del suelo y autorig esqueleto humanoide' });
        else fs.copyFileSync(srcGlb, path.join(genAbsDir, 'modelo.glb'));
      } else if (route.kind === 'trellis-remote' || route.kind === 'self-hosted') {
        const references = (route.kind === 'self-hosted' ? imageAbsList : imageAbsList.slice(0, 1)).map((abs) => {
          if (fs.statSync(abs).size > MAX_THREE_D_REFERENCE_BYTES) throw new Error('Cada imagen de referencia debe pesar 9 MB o menos.');
          return { name: path.basename(abs), mimeType: imageMimeFromPath(abs), buffer: fs.readFileSync(abs) };
        });
        const inferenceInput = createThreeDInferenceInput({ prompt: text, references });
        let providerList;
        if (route.kind === 'self-hosted') providerList = [configuredProviders.find((candidate) => candidate.name === 'custom')].filter(Boolean);
        else if (configuredProviders[0]) providerList = [configuredProviders[0]];
        else if (opts.browser3dKey) providerList = [
          { name: 'fal', label: 'fal.ai · TRELLIS.2 (clave del navegador)', key: String(opts.browser3dKey) },
          { name: 'runware', label: 'Runware · TRELLIS.2 (clave del navegador)', key: String(opts.browser3dKey) },
        ];
        if (!providerList?.length) throw new Error('No hay proveedor 3D disponible para la selección solicitada.');
        try {
          const out = await generateThreeD(inferenceInput, providerList);
          let glbBuf;
          if (out.buffer) glbBuf = out.buffer;
          else {
            const dl = await fetch(out.url);
            if (!dl.ok) throw new Error(`Descarga del GLB de ${out.providerLabel}: HTTP ${dl.status}`);
            glbBuf = Buffer.from(await dl.arrayBuffer());
          }
          if (glbBuf.toString('ascii', 0, 4) !== 'glTF') throw new Error(`${out.providerLabel} no devolvió un GLB válido.`);
          const srcGlb = path.join(genAbsDir, 'fuente.glb');
          fs.writeFileSync(srcGlb, glbBuf);
          engine = `${route.kind === 'self-hosted' ? 'Motor 3D propio' : 'TRELLIS.2'} vía ${out.providerLabel}`;
          providerName = out.provider;
          if (findBlender()) await runBlenderOnce({ mode: 'edit', genAbsDir, sourceAbs: srcGlb, imageAbs: '', prompt: 'limpia el plano base del suelo y autorig esqueleto humanoide' });
          else fs.copyFileSync(srcGlb, path.join(genAbsDir, 'modelo.glb'));
        } catch (trellisError) {
          // Caída honesta: con token HF del navegador y la imagen, se intenta Hunyuan ZeroGPU.
          const hfTok = String(opts.hfToken || process.env.HF_TOKEN || '');
          if (!(hfTok && imageUsable)) throw trellisError;
          const glbBuf = await hunyuanRemoteGenerate({ imageAbs: imageUsable, hfToken: hfTok });
          if (glbBuf.toString('ascii', 0, 4) !== 'glTF') throw trellisError;
          const srcGlb = path.join(genAbsDir, 'fuente.glb');
          fs.writeFileSync(srcGlb, glbBuf);
          engine = `Hunyuan3D-2.1 (ZeroGPU vía Space oficial con token HF del navegador; TRELLIS no respondió: ${trellisError.message})`;
          providerName = 'hunyuan3d';
          if (findBlender()) await runBlenderOnce({ mode: 'edit', genAbsDir, sourceAbs: srcGlb, imageAbs: '', prompt: 'limpia el plano base del suelo y autorig esqueleto humanoide' });
          else fs.copyFileSync(srcGlb, path.join(genAbsDir, 'modelo.glb'));
        }
      } else {
        await runBlenderOnce({ mode: 'edit', genAbsDir, sourceAbs: latest.abs, imageAbs: imageJoined, prompt: text });
        engine = 'Blender local (edición estructural/exportación; sin generación IA)';
        providerName = 'blender-local';
      }
    }
    const hasFile = (f) => fs.existsSync(path.join(genAbsDir, f));
    const stats = glbStats(path.join(genAbsDir, 'modelo.glb'));
    if (!stats) throw new Error(`Verificación fallida: Blender o el proveedor no produjo un GLB legible (${engine})`);
    if (stats.meshes === 0 || (sessionKind === 'build' && (stats.vertices === 0 || stats.triangles === 0))) {
      throw new Error(`Verificación de calidad: el GLB no contiene geometría triangular con vértices (${engine})`);
    }
    const formats = ['GLB', 'BLEND', 'OBJ', 'FBX'].filter((format) => {
      const file = { GLB: 'modelo.glb', BLEND: 'proyecto.blend', OBJ: 'modelo.obj', FBX: 'modelo.fbx' }[format];
      const filePath = path.join(genAbsDir, file);
      return fs.existsSync(filePath) && fs.statSync(filePath).isFile() && fs.statSync(filePath).size > 0;
    });
    if (!formats.includes('GLB')) throw new Error('Verificación fallida: falta el archivo GLB no vacío.');
    const requestMode = mode === 'edit' ? 'mesh-edit' : imageAbsList.length ? 'image-to-3d' : 'text-to-3d';
    const projectInfo = {
      projectId,
      taskId: task.id,
      parentTaskId: mode === 'edit' ? latest.task.id : null,
      prompt: text,
      requestMode,
      referenceCount: imageAbsList.length,
      engine,
      formats,
      referencePaths: projectImagePaths,
      createdAt: task.createdAt,
    };
    fs.writeFileSync(path.join(genAbsDir, 'project.json'), JSON.stringify(projectInfo, null, 2), 'utf8');
    fs.writeFileSync(path.join(genAbsDir, 'instrucciones.txt'), `${text}\r\n`, 'utf8');
    const result = {
      url: relDownload(`${genRel}/modelo.glb`),
      blendUrl: hasFile('proyecto.blend') ? relDownload(`${genRel}/proyecto.blend`) : null,
      objUrl: hasFile('modelo.obj') ? relDownload(`${genRel}/modelo.obj`) : null,
      fbxUrl: hasFile('modelo.fbx') ? relDownload(`${genRel}/modelo.fbx`) : null,
      provider: providerName, providerLabel: engine, engine, name, mode, formats, projectId,
      requestMode,
      verification: { glb: 'valid', geometry: 'valid', visualSimilarity: 'not-automatically-verified' },
      abs: `${genRel}/modelo.glb`, stats,
    };
    patchTask(stepGeometry.id, { status: 'completed', result: sessionKind === 'build'
      ? `Geometría verificada con ${engine} · ${stats.vertices} vértices · ${stats.triangles} triángulos`
      : `Geometría generada con ${engine}${fallbackReasons.length ? ` · recuperaciones: ${fallbackReasons.join(' | ')}` : ''}` });
    patchTask(stepRig.id, { status: 'completed', result: sessionKind === 'build'
      ? `Exportaciones no vacías: ${formats.map((f) => `.${f.toLowerCase()}`).join(', ')} · ${stats.materials} materiales · ${stats.textures} texturas · ${stats.skins ? `${stats.joints} huesos` : 'sin rig'} · ${stats.animations} animaciones`
      : `Exportaciones no vacías: ${formats.map((f) => `.${f.toLowerCase()}`).join(', ')} · ${stats.skins ? `${stats.joints} huesos` : 'sin rig'} · ${stats.animations} animaciones` });
    patchTask(planTask.id, { status: 'completed' });
    patchTask(task.id, { status: 'completed', provider: providerName, result });
    const done = patchTask(task.id, {});
    const formatLabel = formats.map((f) => `.${f.toLowerCase()}`).join(', ');
    const localImageNote = providerName === 'blender-local' && imageAbsList.length
      ? ' La referencia solo aportó colores dominantes; Blender local no reconstruye anatomía ni apariencia desde la foto.'
      : '';
    const multipleImageNote = mode === 'generate' && imageAbsList.length > 1
      ? providerName === 'custom'
        ? ' El runtime propio recibió todas las referencias; la forma de fusionarlas depende de su implementación.'
        : ' Este motor solo procesó la primera referencia; las demás se conservan en el ZIP y no se fusionaron visualmente.'
      : '';
    const reply = mode === 'edit'
      ? `Listo: guardé una nueva versión de «${name}» en el mismo proyecto lógico, basada en la versión ${latest.task.id}. El modelo anterior se conserva. Exportaciones verificadas: ${formatLabel}.`
      : `Tu modelo 3D está listo en el visor: «${name}» se generó desde ${requestMode === 'image-to-3d' ? 'la referencia visual' : 'texto'} con ${engine}. El GLB y la geometría pasaron validación técnica; MY_IA no certifica automáticamente la semejanza visual. Exportaciones verificadas: ${formatLabel}.`;
    return { source: 'build3d', reply: reply + localImageNote + multipleImageNote + recoveryNote, task: done };
  } catch (e) {
    const errorMessage = String(e.message);
    const sentenceEnd = /[.!?]$/.test(errorMessage) ? '' : '.';
    patchTask(stepGeometry.id, { status: 'failed', error: errorMessage });
    patchTask(stepRig.id, { status: 'failed', error: 'No ejecutado: la geometría falló antes' });
    patchTask(planTask.id, { status: 'failed', error: errorMessage });
    patchTask(task.id, { status: 'failed', error: errorMessage });
    const runtimeHint = !findBlender() && !threeDCandidates().length
      ? ' No hay un proveedor TRELLIS configurado ni una instalación de Blender disponible.'
      : ' La versión anterior sigue intacta; no se publicó un modelo de reemplazo.';
    const reply = sessionKind === 'build'
      ? `No pude completar la tarea 3D: ${errorMessage}${sentenceEnd} La versión anterior sigue intacta; no se publicó un modelo de reemplazo.`
      : `No pude completar la tarea 3D: ${errorMessage}.${runtimeHint}`;
    return { source: 'build3d', reply, task: patchTask(task.id, {}) };
  }
}
app.post('/api/three-d/zip', async (req, res) => {
  const t = store.tasks().find((x) => x.id === String(req.body?.taskId || '') && x.type === 'generate-3d' && x.status === 'completed' && x.result?.abs && !isProceduralBuildGeneration(x));
  if (!t) return res.status(404).json({ error: 'Modelo 3D no encontrado, aún no generado o no válido como reconstrucción IA' });
  const dir = safeJoin(PROJECTS_ROOT, path.dirname(t.result.abs));
  if (!dir || !fs.existsSync(dir)) return res.status(404).json({ error: 'Archivos del modelo no encontrados' });
  const zip = new JSZip(); let n = 0;
  for (const f of ['modelo.glb', 'proyecto.blend', 'modelo.obj', 'modelo.mtl', 'modelo.fbx', 'project.json', 'instrucciones.txt']) {
    const fp = path.join(dir, f);
    if (fs.existsSync(fp) && fs.statSync(fp).isFile() && fs.statSync(fp).size > 0) { zip.file(f, fs.readFileSync(fp)); n++; }
  }
  const referencePaths = Array.isArray(t.params?.imagePaths) ? t.params.imagePaths : t.params?.imagePath ? [t.params.imagePath] : [];
  referencePaths.slice(0, 4).forEach((rel, i) => {
    const abs = safeJoin(PROJECTS_ROOT, String(rel));
    if (abs && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      zip.file(`referencias/referencia-${i + 1}${path.extname(abs).toLowerCase()}`, fs.readFileSync(abs));
      n++;
    }
  });
  if (!n) return res.status(404).json({ error: 'El modelo no tiene archivos exportables' });
  zip.file('LEEME.txt', `MY_IA · Modelo 3D\nPrompt: ${t.prompt || ''}\nMotor: ${t.result.engine || t.result.providerLabel || t.provider || ''}\nFormatos exportados: ${(t.result.formats || []).map((f) => `.${String(f).toLowerCase()}`).join(', ') || 'GLB'}\n\nproject.json registra la versión y su relación con versiones anteriores.\ninstrucciones.txt contiene la instrucción usada para esta versión.\nmodelo.glb = geometría 3D (visor, Unity, Blender)\nproyecto.blend, modelo.obj y modelo.fbx solo se incluyen si la exportación correspondiente terminó correctamente.\nreferencias/ = imágenes originales adjuntas, si están disponibles\n`);
  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  res.setHeader('Content-Disposition', 'attachment; filename="MYIA_modelo3d.zip"');
  res.setHeader('Content-Type', 'application/zip');
  res.send(buf);
});

/* Paquete Minecraft Bedrock desde el personaje actual: entidad/textura generadas con el color dominante real del GLB.
   Nota honesta: Bedrock no acepta la malla GLB tal cual; se genera su paquete .mcaddon con geometría Bedrock simplificada. */
app.post('/api/three-d/minecraft', async (req, res) => {
  const t = store.tasks().find((x) => x.id === String(req.body?.taskId || '') && x.type === 'generate-3d' && x.status === 'completed' && x.result?.abs && !isProceduralBuildGeneration(x));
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
  const t = store.tasks().find((x) => x.id === String(req.body?.taskId || '') && x.type === 'generate-3d' && x.status === 'completed' && x.result?.abs && !isProceduralBuildGeneration(x));
  if (!t) return res.status(404).json({ synced: false, error: 'Modelo 3D no encontrado' });
  if (!cfg.supabaseUrl || !cfg.supabaseService) return res.json({ synced: false, reason: 'Supabase sin SUPABASE_SERVICE_ROLE_KEY en .env (modo local): la escena queda en Proyectos\\_generados3d y no se subió nada.' });
  const headers = { apikey: cfg.supabaseService, Authorization: `Bearer ${cfg.supabaseService}` };
  try {
    const rows = modelStates().map((s) => ({ model_id: s.id, display_name: s.name, category: s.fn || '', is_active: Boolean(s.enabled && s.configured), execution_mode: 'external_engine', has_api_key: Boolean(s.configured), status_text: s.status }));
    let r = await fetch(`${cfg.supabaseUrl}/rest/v1/my_ia_models`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows) });
    if (!r.ok) throw new Error(`my_ia_models HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
    let jobId = null;
    r = await fetch(`${cfg.supabaseUrl}/rest/v1/my_ia_inference_jobs`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify({ model_id: 'threeD', input_payload: { prompt: t.prompt || '', taskId: t.id, sessionKind: t.sessionKind || 'build' }, output_payload: { url: t.result.url, engine: t.result.engine || null, stats: t.result.stats || null }, status: 'completed' }) });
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
  const base = latestBuildModel(String(req.body?.taskId || ''), 'build');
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
