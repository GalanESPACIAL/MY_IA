// MY_IA · Registro automático de proveedores de inferencia (decisión 2026-12-14).
// El usuario NO elige por sesión: MY_IA prueba en orden los proveedores con clave
// presente en .env y pasa al siguiente si uno falla. Sin ninguna clave -> needs-provider.
// Claves SOLO del servidor (.env), nunca al navegador. Ver Docs/05_MODELOS_E_INFERENCIA.md.
import fs from 'node:fs';
import path from 'node:path';
import { cfg, ROOT, store, modelInventory } from './lib.mjs';

export function modelPrefs() { return store.settings()?.models || {}; }
export function modelEnabled(id) {
  if (id === 'gemma') return modelPrefs()?.[id]?.enabled === true; // sin descargar: desactivado por defecto
  return modelPrefs()?.[id]?.enabled !== false;
}
function saveModelPref(id, patch) {
  const s = store.settings() || {};
  s.models = { ...(s.models || {}), [id]: { ...(s.models?.[id] || {}), ...patch } };
  store.saveSettings(s);
}

const K = {
  openrouter: () => process.env.OPENROUTER_API_KEY || '',
  deepinfra: () => process.env.DEEPINFRA_API_KEY || '',
  together: () => process.env.TOGETHER_API_KEY || '',
  fireworks: () => process.env.FIREWORKS_API_KEY || '',
  fal: () => process.env.FAL_KEY || '',
  replicate: () => process.env.REPLICATE_API_TOKEN || '',
  runware: () => process.env.RUNWARE_API_KEY || '',
  hf: () => process.env.HF_TOKEN || '',
  pollinations: () => process.env.POLLINATIONS_API_KEY || '',
};
function reorder(list, envName) {
  const want = (process.env[envName] || 'auto').toLowerCase();
  if (want === 'auto') return list;
  const i = list.findIndex((c) => c.name === want);
  return i > 0 ? [list[i], ...list.slice(0, i), ...list.slice(i + 1)] : list;
}
async function fetchJson(url, init, timeoutMs) {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { ...init, signal: ctrl.signal });
    const text = await r.text();
    let j = {}; try { j = JSON.parse(text); } catch { /* binario */ }
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${String(j?.error?.message || j?.detail || text).slice(0, 220)}`);
    return { j, text, headers: r.headers };
  } finally { clearTimeout(t); }
}

/* ---------------- LLM (OpenAI-compatible) ---------------- */
export function llmCandidates(includeDisabled = false) {
  const list = [];
  if (cfg.llmBase) list.push({ name: 'custom', label: 'Tu servidor (tus GGUF)', base: cfg.llmBase, key: cfg.llmKey, model: cfg.llmModel });
  if (K.openrouter()) list.push({ name: 'openrouter', label: 'OpenRouter · Parasail', base: 'https://openrouter.ai/api/v1', key: K.openrouter(), model: process.env.OPENROUTER_LLM_MODEL || 'qwen/qwen3-coder-next' });
  if (K.deepinfra()) list.push({ name: 'deepinfra', label: 'DeepInfra', base: 'https://api.deepinfra.com/v1/openai', key: K.deepinfra(), model: process.env.DEEPINFRA_LLM_MODEL || 'Qwen/Qwen3-Coder-Next' });
  if (K.together()) list.push({ name: 'together', label: 'Together AI (FP8, en desuso)', base: 'https://api.together.xyz/v1', key: K.together(), model: process.env.TOGETHER_LLM_MODEL || 'Qwen/Qwen3-Coder-Next-FP8' });
  if (K.fireworks() && process.env.FIREWORKS_LLM_MODEL) list.push({ name: 'fireworks', label: 'Fireworks AI', base: 'https://api.fireworks.ai/inference/v1', key: K.fireworks(), model: process.env.FIREWORKS_LLM_MODEL });
  const ordered = reorder(list, 'LLM_PROVIDER');
  const pref = store.settings()?.llmProvider; // selector del Chat My_IA (Ajustes del servidor)
  let out = ordered;
  if (pref) { const i = ordered.findIndex((c) => c.name === pref); if (i > 0) out = [ordered[i], ...ordered.slice(0, i), ...ordered.slice(i + 1)]; }
  return (modelEnabled('llm') || includeDisabled) ? out : [];
}
export async function chatWithFallback(messages) {
  const errors = [];
  for (const c of llmCandidates()) {
    try {
      const { j } = await fetchJson(`${c.base}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(c.key ? { Authorization: `Bearer ${c.key}` } : {}), ...(c.name === 'openrouter' ? { 'X-Title': 'MY_IA' } : {}) },
        body: JSON.stringify({ model: c.model, messages }),
      }, 120000);
      const reply = j?.choices?.[0]?.message?.content;
      if (!reply) throw new Error('Respuesta sin contenido');
      return { reply: String(reply), provider: c.name, providerLabel: c.label, model: c.model };
    } catch (e) { errors.push(`${c.label}: ${e.message}`); }
  }
  const err = new Error(errors.join(' | ') || 'Sin proveedor LLM configurado'); err.attempts = errors; throw err;
}

/* ---------------- adaptadores media ---------------- */
async function customMedia(url, payload, timeoutMs) {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { method: 'POST', signal: ctrl.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const ct = r.headers.get('content-type') || '';
    if (ct.includes('application/json')) { const j = await r.json(); if (!j.url) throw new Error('El proveedor no devolvió {url}'); return { url: j.url }; }
    return { buffer: Buffer.from(await r.arrayBuffer()), contentType: ct };
  } finally { clearTimeout(t); }
}
async function falRun(model, key, input, timeoutMs) {
  const { j } = await fetchJson(`https://fal.run/${model}`, {
    method: 'POST', headers: { Authorization: `Key ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  }, timeoutMs);
  return j;
}
async function replicateRun(model, token, input, timeoutMs) {
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  let { j } = await fetchJson(`https://api.replicate.com/v1/models/${model}/predictions`, { method: 'POST', headers: { ...headers, Prefer: 'wait' }, body: JSON.stringify({ input }) }, Math.min(timeoutMs, 240000));
  const deadline = Date.now() + timeoutMs;
  while (j && !['succeeded', 'failed', 'canceled'].includes(j.status) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 3000));
    ({ j } = await fetchJson(`https://api.replicate.com/v1/predictions/${j.id}`, { headers }, 30000));
  }
  if (j?.status !== 'succeeded') throw new Error(`Replicate ${j?.status || 'sin estado'}: ${String(j?.error || '').slice(0, 160)}`);
  const out = Array.isArray(j.output) ? j.output[0] : j.output;
  return typeof out === 'string' ? out : out?.url;
}
const clampDuration = (s) => { const n = Number(s) || 6; return n <= 6 ? '6' : n <= 8 ? '8' : '10'; };
const falSize = (aspect) => ({ '16:9': 'landscape_16_9', '9:16': 'portrait_16_9', '4:3': 'landscape_4_3', '1:1': 'square_hd' }[aspect] || 'landscape_16_9');

export function imageCandidates(includeDisabled = false) {
  const list = [];
  if (cfg.imageUrl) list.push({ name: 'custom', label: 'Tu servidor de imagen' });
  if (K.fal()) list.push({ name: 'fal', label: 'fal.ai · FLUX.1 schnell' });
  if (K.deepinfra()) list.push({ name: 'deepinfra', label: 'DeepInfra · FLUX-1-schnell (el más barato)' });
  if (K.replicate()) list.push({ name: 'replicate', label: 'Replicate · flux-schnell' });
  if (K.hf()) list.push({ name: 'hf-flux', label: 'FLUX.1-schnell (Space HF · ZeroGPU)' });
  list.push({ name: 'pollinations', label: K.pollinations() ? 'Pollinations · FLUX (oficial, con clave)' : 'Pollinations · FLUX (gratuito, sin clave)' });
  return (modelEnabled('image') || includeDisabled) ? reorder(list, 'IMAGE_PROVIDER') : [];
}
async function imageVia(c, prompt, params) {
  if (c.name === 'custom') return customMedia(cfg.imageUrl, { prompt, params }, 300000);
  if (c.name === 'fal') { const j = await falRun(process.env.FAL_IMAGE_MODEL || 'fal-ai/flux/schnell', K.fal(), { prompt, image_size: falSize(params?.aspect), num_images: 1 }, 300000); const u = j?.images?.[0]?.url; if (!u) throw new Error('fal no devolvió imagen'); return { url: u }; }
  if (c.name === 'deepinfra') {
    const { j } = await fetchJson('https://api.deepinfra.com/v1/inference/black-forest-labs/FLUX-1-schnell', { method: 'POST', headers: { Authorization: `Bearer ${K.deepinfra()}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt }) }, 300000);
    const first = j?.images?.[0]; if (!first) throw new Error('DeepInfra no devolvió imagen');
    return String(first).startsWith('data:') ? { buffer: Buffer.from(String(first).split(',')[1] || '', 'base64'), contentType: 'image/png' } : { url: String(first) };
  }
  if (c.name === 'hf-flux') {
    // Space oficial black-forest-labs/FLUX.1-schnell vía ZeroGPU con el token HF del usuario (.env o puente del navegador por petición no aplica aquí: solo servidor).
    const { createRequire } = await import('node:module');
    const req = createRequire(path.join(ROOT, 'services', 'api', 'src', 'providers.mjs'));
    let Client;
    try { ({ Client } = req('@gradio/client')); } catch { ({ Client } = req(path.join(ROOT, 'node_modules', '@gradio', 'client', 'dist', 'index.cjs'))); }
    const client = await Client.connect('black-forest-labs/FLUX.1-schnell', K.hf() ? { token: K.hf() } : undefined);
    const aspect = params?.aspect || '16:9';
    const [w, h] = aspect === '9:16' ? [576, 1024] : aspect === '1:1' ? [1024, 1024] : [1280, 720];
    const result = await client.predict('/infer', { prompt, seed: 42, randomize_seed: false, width: w, height: h, num_inference_steps: 4 });
    const items = (result.data || []).map((d) => (d && typeof d === 'object' && d.value && typeof d.value === 'object') ? d.value : d);
    const f = items.find((d) => d && typeof d === 'object' && (d.url || d.path));
    if (!f) throw new Error('Space FLUX.1-schnell no devolvió imagen');
    const HOST = 'https://black-forest-labs-flux-1-schnell.hf.space';
    const url = f.url ? (String(f.url).startsWith('http') ? f.url : HOST + f.url) : HOST + '/file=' + encodeURIComponent(f.path);
    const dl = await fetch(url);
    if (!dl.ok) throw new Error('Descarga imagen HF HTTP ' + dl.status);
    return { buffer: Buffer.from(await dl.arrayBuffer()), contentType: 'image/png' };
  }
  if (c.name === 'pollinations') {
    // Pollinations: con clave sk_... se usa el endpoint oficial gen.pollinations.ai (sin marca);
    // sin clave, el gratuito image.pollinations.ai (puede añadir marca según su servicio).
    // Solo llega aquí si los proveedores con clave/Space fallaron (errores visibles en consola).
    const aspect = params?.aspect || '16:9';
    const rawPrompt = String(prompt || '');
    const model = /realist|fotorreal|photoreal/i.test(rawPrompt) ? 'flux-realism' : 'flux';
    const wrapped = rawPrompt.includes('masterpiece') ? rawPrompt : `${rawPrompt}, 8k uhd, 8k resolution, ultra-detailed, razor sharp focus, intricate textures, masterpiece, sharp focus, high detail, clean anatomy, natural hands and proportions, high resolution, studio lighting`;
    const apiKey = String(params?.pollinationsKey || K.pollinations() || '');
    const seed = Math.floor(Math.random() * 1000000);
    let url; const headers = { 'User-Agent': 'MY_IA/1.4' };
    if (apiKey) {
      const [w, h] = aspect === '9:16' ? [864, 1536] : aspect === '1:1' ? [1024, 1024] : [1344, 768];
      url = `https://gen.pollinations.ai/image/${encodeURIComponent(wrapped)}?model=${model}&width=${w}&height=${h}&nologo=true&enhance=false&seed=${seed}`;
      headers.Authorization = `Bearer ${apiKey}`;
    } else {
      const [w, h] = aspect === '9:16' ? [576, 1024] : aspect === '1:1' ? [768, 768] : [768, 432];
      url = `https://image.pollinations.ai/prompt/${encodeURIComponent(wrapped)}?model=${model}&width=${w}&height=${h}&nologo=true&enhance=false&seed=${Date.now() % 2147483647}`;
    }
    // Límite gratuito: 1 imagen cada ~45 s por red (HTTP 402 con Retry-after): esperar y reintentar.
    let dl = null; let lastErr = '';
    for (let intento = 0; intento < 4; intento++) {
      dl = await fetch(url, { headers });
      if (dl.ok) break;
      lastErr = 'HTTP ' + dl.status;
      console.warn(`[MY_IA imagen] Pollinations intento ${intento + 1}: ${lastErr}`);
      if (dl.status !== 402 && dl.status !== 429 && dl.status !== 503) break;
      const body = await dl.text().catch(() => '');
      const retryAfter = Number(dl.headers.get('retry-after')) || Number(body.match(/Retry after (\d+)s/)?.[1]) || (dl.status === 503 ? 25 : 45);
      await new Promise((r) => setTimeout(r, Math.min(70000, Math.max(dl.status === 503 ? 25000 : 47000, retryAfter * 1000 + 4000))));
    }
    if (!dl || !dl.ok) throw new Error('Pollinations ' + (lastErr || 'sin respuesta'));
    const buf = Buffer.from(await dl.arrayBuffer());
    if (buf.length < 5000) throw new Error('Pollinations devolvió una imagen vacía');
    return { buffer: buf, contentType: dl.headers.get('content-type') || 'image/jpeg' };
  }
  const u = await replicateRun('black-forest-labs/flux-schnell', K.replicate(), { prompt, output_format: 'png' }, 300000);
  if (!u) throw new Error('Replicate no devolvió imagen'); return { url: u };
}

export function videoCandidates(includeDisabled = false) {
  const list = [];
  if (cfg.videoUrl) list.push({ name: 'custom', label: 'Tu servidor de vídeo' });
  if (K.fal()) list.push({ name: 'fal', label: 'fal.ai · LTX-2.3' });
  if (K.replicate()) list.push({ name: 'replicate', label: 'Replicate · LTX-2 Fast' });
  return (modelEnabled('video') || includeDisabled) ? reorder(list, 'VIDEO_PROVIDER') : [];
}
async function videoVia(c, prompt, params) {
  if (c.name === 'custom') return customMedia(cfg.videoUrl, { prompt, params }, 900000);
  if (c.name === 'fal') {
    const j = await falRun(process.env.FAL_VIDEO_MODEL || 'fal-ai/ltx-2.3/text-to-video', K.fal(), {
      prompt, duration: clampDuration(params?.durationSeconds), resolution: '1080p',
      aspect_ratio: params?.aspect === '9:16' ? '9:16' : '16:9', generate_audio: true,
    }, 900000);
    const u = j?.video?.url; if (!u) throw new Error('fal no devolvió vídeo'); return { url: u };
  }
  const u = await replicateRun('lightricks/ltx-2-fast', K.replicate(), { prompt, duration: Number(clampDuration(params?.durationSeconds)), resolution: '1080p', generate_audio: true }, 900000);
  if (!u) throw new Error('Replicate no devolvió vídeo'); return { url: u };
}

export function threeDCandidates(includeDisabled = false) {
  const list = [];
  if (cfg.threeDUrl) list.push({ name: 'custom', label: 'Tu servidor 3D (TRELLIS propio)' });
  if (K.fal()) list.push({ name: 'fal', label: 'fal.ai · TRELLIS.2 ($0.30/1024)' });
  if (K.runware()) list.push({ name: 'runware', label: 'Runware · TRELLIS.2 (~$0.02-0.05)' });
  return (modelEnabled('threeD') || includeDisabled) ? reorder(list, 'THREE_D_PROVIDER') : [];
}
async function threeDVia(c, { prompt, imageUrl, referenceImages, params }) {
  if (c.name === 'custom') return customMedia(cfg.threeDUrl, { prompt, imageUrl, referenceImages, params }, 600000);
  if (!imageUrl) throw new Error('TRELLIS.2 es imagen→3D: falta imageUrl (URL pública de una imagen, p. ej. una generada en la Sesión 2)');
  if (c.name === 'fal') {
    const j = await falRun('fal-ai/trellis-2', c.key || K.fal(), { image_url: imageUrl, resolution: String(params?.resolution || '1024'), remesh: true }, 600000);
    const u = j?.model_glb?.url; if (!u) throw new Error('fal no devolvió GLB'); return { url: u };
  }
  const taskUUID = globalThis.crypto.randomUUID();
  const { j } = await fetchJson('https://api.runware.ai/v1', {
    method: 'POST', headers: { Authorization: `Bearer ${c.key || K.runware()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([{ taskType: '3dInference', taskUUID, model: 'microsoft:trellis-2@4b', settings: { resolution: Number(params?.resolution || 1024), textureSize: 2048, remesh: true }, inputs: { image: imageUrl }, outputType: 'URL', outputFormat: 'GLB' }]),
  }, 600000);
  const u = j?.data?.[0]?.outputs?.files?.[0]?.url || j?.[0]?.outputs?.files?.[0]?.url;
  if (!u) throw new Error('Runware no devolvió GLB');
  return { url: u };
}

async function tryChain(candidates, fn, label) {
  const errors = [];
  for (const c of candidates) {
    try { const out = await fn(c); return { ...out, provider: c.name, providerLabel: c.label }; }
    catch (e) { console.warn(`[MY_IA ${label}] ${c.label} falló: ${String(e.message).slice(0, 200)} (probando siguiente proveedor)`); errors.push(`${c.label}: ${e.message}`); }
  }
  const err = new Error(errors.join(' | ') || `Sin proveedor para ${label}`); err.attempts = errors; throw err;
}
export const generateImage = ({ prompt, params }) => {
  const cands = imageCandidates();
  if (params?.pollinationsKey && !cands.some((c) => c.name === 'pollinations')) cands.push({ name: 'pollinations', label: 'Pollinations · FLUX (oficial, con clave)' });
  return tryChain(cands, (c) => imageVia(c, prompt, params || {}), 'imagen');
};
export const generateVideo = ({ prompt, params }) => tryChain(videoCandidates(), (c) => videoVia(c, prompt, params || {}), 'vídeo');
export const generateThreeD = (input, candidates = threeDCandidates()) => tryChain(candidates, (c) => threeDVia(c, input), '3D');

/* ---------------- Kokoro local: disponibilidad ---------------- */
export function kokoroLocalInfo() {
  // En el Setup instalado ROOT es la carpeta de datos del usuario: Kokoro vive en el repo (D:\My_AI) -> probar ambas raíces.
  for (const root of [ROOT, String.raw`D:\My_AI`]) {
    const svc = path.join(root, 'services', 'tts-kokoro');
    const py = path.join(svc, '.venv', 'Scripts', 'python.exe');
    const modelsDir = path.join(svc, 'models');
    const onnx = fs.existsSync(modelsDir) ? fs.readdirSync(modelsDir).find((f) => f.endsWith('.onnx')) : null;
    if (fs.existsSync(py) && onnx) return { available: true, python: py, model: onnx, serviceDir: svc };
  }
  const svc = path.join(ROOT, 'services', 'tts-kokoro');
  return { available: false, python: '', model: '', serviceDir: svc };
}
export function ttsInfo() {
  if (cfg.ttsUrl) return { provider: 'custom', label: `TTS externo (${cfg.ttsUrl})`, available: true };
  const local = kokoroLocalInfo();
  if (local.available) return { provider: 'kokoro-local', label: 'Kokoro-82M local (auto-arranque)', available: true, ...local };
  return { provider: null, label: 'Sin Kokoro: fallback voz del navegador', available: false };
}

/* ---------------- Panel de modelos: estados reales, prueba y activación ---------------- */
export const MODEL_DEFS = [
  { id: 'gemma', name: 'Gemma-4-E4B-it', icon: '💬', fn: 'Texto & Visión Multimodal (chat y razonamiento)', folderMatch: 'GEMMA', execution_mode: 'external_engine' },
  { id: 'llm', name: 'Qwen3-Coder-Next', icon: '🧠', fn: 'Programación, razonamiento y desarrollo', folderMatch: 'QwenQwen3-Coder', execution_mode: 'external_engine' },
  { id: 'image', name: 'FLUX.1-schnell', icon: '🎨', fn: 'Generación y edición de imágenes', folderMatch: 'FLUX', execution_mode: 'external_engine' },
  { id: 'video', name: 'LTX-2.3', icon: '🎬', fn: 'Generación de vídeo', folderMatch: 'LTX', execution_mode: 'external_engine' },
  { id: 'threeD', name: 'TRELLIS.2-4B', icon: '⬡', fn: 'Generación y procesamiento de recursos 3D', folderMatch: 'TRELLIS', execution_mode: 'external_engine' },
  { id: 'hunyuan3d', name: 'Hunyuan3D-2.1', icon: '🧊', fn: 'Generación 3D imagen/texto→malla con pintado PBR (especializado)', folderMatch: 'Hunyuan3D-2.1', execution_mode: 'external_engine' },
  /* Carpetas presentes en Modelos_AI y verificadas en disco (safetensors parseados), sin motor SDXL local todavía */
  { id: 'anime-illustrious', name: 'Anime Desire Illustrious v3', icon: '🌸', fn: 'Checkpoint anime SDXL/Illustrious (imágenes)', folderMatch: 'anime-desire-illustrious', execution_mode: 'local_checkpoint' },
  { id: 'tifa-lora', name: 'Tifa Lockhart XL (LoRA Pony)', icon: '🥊', fn: 'LoRA de personaje SDXL/Pony para imágenes', folderMatch: 'tifa-lockhart-pony', execution_mode: 'lora_addon' },
  { id: 'dva-lora', name: 'D.Va SDXL (LoRA Overwatch)', icon: '🤖', fn: 'LoRA de personaje SDXL para imágenes', folderMatch: 'dva-from-overwatch-sdxl', execution_mode: 'lora_addon' },
  { id: 'chunli-lora', name: 'Chun-Li SDXL (LoRA)', icon: '👊', fn: 'LoRA de personaje SDXL para imágenes', folderMatch: 'chun-li-lora-for-sdxl', execution_mode: 'lora_addon' },
  /* Coordinador del Chat My_IA: enruta vía API externa (NEMOTRON_API_* en .env) o por reglas; nunca corre en local */
  { id: 'nemotron', name: 'NVIDIA Nemotron 3.5 Decision 8B (NVFP4)', icon: '🧭', fn: 'Coordinador/enrutador automático del Chat My_IA (externo; respaldo por reglas)', folderMatch: 'Nemotron', execution_mode: 'external_engine' },
  /* Motores 3D/2D añadidos (detectados en Modelos_AI); ejecución remota ZeroGPU/Space solo si hay proveedor real conectado */
  { id: 'triposg', name: 'TripoSG', icon: '⬡', fn: 'Generación 3D imagen→forma (VAST-AI/TripoSG)', folderMatch: 'TripoSG', execution_mode: 'external_engine' },
  { id: 'step1x3d', name: 'Step1X-3D', icon: '⬡', fn: 'Reconstrucción 3D imagen→malla con textura (stepfun-ai/Step1X-3D)', folderMatch: 'Step1X-3D', execution_mode: 'external_engine' },
  { id: 'flux3-klein', name: 'FLUX.3 Klein', icon: '🎨', fn: 'Generación de imágenes FLUX.3 Klein', folderMatch: 'flux-3-image-klein', execution_mode: 'external_engine' },
  { id: 'qwen-image', name: 'Qwen-Image-2.1', icon: '🎨', fn: 'Generación/edición de imágenes RGBA y pixel art (Qwen-Image-2.1)', folderMatch: 'Qwen-Image', execution_mode: 'external_engine' },
];
function candidatesFor(id, includeDisabled = false) {
  if (id === 'gemma' || ['anime-illustrious', 'tifa-lora', 'dva-lora', 'chunli-lora', 'hunyuan3d', 'nemotron', 'triposg', 'step1x3d', 'flux3-klein', 'qwen-image'].includes(id)) return []; // sin proveedor/motor asignado: honestamente pendiente (detectados en disco, verificados); Nemotron solo enruta si hay API externa configurada
  return id === 'llm' ? llmCandidates(includeDisabled) : id === 'image' ? imageCandidates(includeDisabled) : id === 'video' ? videoCandidates(includeDisabled) : threeDCandidates(includeDisabled);
}
export function modelStates() {
  const inv = (() => { try { return modelInventory(); } catch { return []; } })();
  return MODEL_DEFS.map((d) => {
    const all = candidatesFor(d.id, true);
    const first = all[0] || null;
    const enabled = modelEnabled(d.id);
    const lastTest = modelPrefs()?.[d.id]?.lastTest || null;
    const status = !first ? 'config-pending' : !enabled ? 'disabled' : lastTest ? (lastTest.ok ? 'available' : 'error') : 'ready';
    const local = inv.find((i) => i.folder.toUpperCase().includes(d.folderMatch.toUpperCase())) || null;
    return { ...d, enabled, configured: Boolean(first), provider: first?.name || null, providerLabel: first?.label || null, model: first?.model || null, status, lastTest, local: local ? { folder: local.folder, gb: local.gb, files: local.files, license: local.license } : null };
  });
}
async function probe(url, headers = {}) {
  const t0 = Date.now();
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
  return { ok: r.ok, status: r.status, latencyMs: Date.now() - t0 };
}
export async function testModel(id) {
  const def = MODEL_DEFS.find((d) => d.id === id);
  if (!def) throw new Error('Modelo desconocido');
  const c = candidatesFor(id, true)[0];
  let result;
  if (!c) result = id === 'hunyuan3d'
    ? { ok: false, status: 'config-pending', error: 'Detectado en disco (Modelos_AI/Hunyuan3D-2.1: DiT fp16 + Paint PBR verificados), pero sin entorno de inferencia (torch/diffusers + GPU CUDA) ni proveedor remoto configurado en .env; registrado sin simular.', latencyMs: null }
    : ['anime-illustrious', 'tifa-lora', 'dva-lora', 'chunli-lora'].includes(id)
    ? { ok: false, status: 'config-pending', error: 'Detectado en disco (Modelos_AI, safetensors verificado), pero MY_IA no tiene motor SDXL local (ComfyUI/diffusers) para ejecutarlo todavía; registrado sin simular.', latencyMs: null }
    : { ok: false, status: 'config-pending', error: 'Sin clave/proveedor configurado en .env (ver panel: formulario seguro de claves).', latencyMs: null };
  else if (!modelEnabled(id)) result = { ok: false, status: 'disabled', error: 'Modelo desactivado: actívalo para probar la conexión.', latencyMs: null };
  else {
    try {
      let p;
      if (id === 'llm') p = await probe(`${c.base}/models`, c.key ? { Authorization: `Bearer ${c.key}` } : {});
      else if (c.name === 'fal') {
        const mid = id === 'image' ? (process.env.FAL_IMAGE_MODEL || 'fal-ai/flux/schnell') : id === 'video' ? (process.env.FAL_VIDEO_MODEL || 'fal-ai/ltx-2.3/text-to-video') : 'fal-ai/trellis-2';
        p = await probe(`https://api.fal.ai/v1/models/${mid}`, { Authorization: `Key ${K.fal()}` });
      } else if (c.name === 'replicate') {
        const mid = id === 'image' ? 'black-forest-labs/flux-schnell' : 'lightricks/ltx-2-fast';
        p = await probe(`https://api.replicate.com/v1/models/${mid}`, { Authorization: `Bearer ${K.replicate()}` });
      } else if (c.name === 'deepinfra') p = await probe('https://api.deepinfra.com/v1/openai/models', { Authorization: `Bearer ${K.deepinfra()}` });
      else if (c.name === 'runware') { result = { ok: false, status: 'ready', error: 'Runware no tiene ping sin coste: la conexión se probará en la primera generación 3D.', latencyMs: null }; }
      else { const u = id === 'image' ? cfg.imageUrl : id === 'video' ? cfg.videoUrl : cfg.threeDUrl; p = await probe(u); if (p.status >= 500) throw new Error(`HTTP ${p.status}`); p.ok = true; }
      if (!result) result = p.ok ? { ok: true, status: 'available', error: null, latencyMs: p.latencyMs } : { ok: false, status: 'error', error: `El proveedor respondió HTTP ${p.status} (credenciales o modelo no válidos).`, latencyMs: p.latencyMs };
    } catch (e) { result = { ok: false, status: 'error', error: String(e.message).slice(0, 220), latencyMs: null }; }
  }
  saveModelPref(id, { lastTest: { at: new Date().toISOString(), ok: result.ok, status: result.status, error: result.error, latencyMs: result.latencyMs } });
  return { id, ...result, provider: c?.name || null, providerLabel: c?.label || null };
}
export function setModelEnabled(id, enabled) {
  if (!MODEL_DEFS.some((d) => d.id === id) && id !== 'tts') throw new Error('Modelo desconocido');
  saveModelPref(id, { enabled: Boolean(enabled) });
  return modelStates().find((s) => s.id === id);
}

/* ---------------- Claves API por modelo (huellas SHA-256, nunca texto plano en disco) ---------------- */
import crypto from 'node:crypto';
import { randomBytes } from 'node:crypto';
export function hashApiKey(k) { return crypto.createHash('sha256').update(String(k)).digest('hex'); }
export function getKeyStatus(id) {
  const rec = (store.load('keys.json', {}) || {})[id];
  return { modelId: id, configured: Boolean(rec?.hash), prefix: rec?.prefix || null, updatedAt: rec?.updatedAt || null };
}
export function registerModelKey(id, { key = null, keyHash = null } = {}) {
  if (!MODEL_DEFS.some((d) => d.id === id) && id !== 'tts') throw new Error('Modelo desconocido');
  const plain = key ? String(key) : null;
  const hash = keyHash || (plain ? hashApiKey(plain) : null);
  if (!hash) throw new Error('Falta la clave');
  const all = store.load('keys.json', {}) || {};
  all[id] = { hash, prefix: plain ? `${plain.slice(0, 12)}…${plain.slice(-4)}` : 'registrada desde la web (huella)', updatedAt: new Date().toISOString() };
  store.save('keys.json', all);
  return { ...getKeyStatus(id), generatedKey: plain };
}
export function generateModelKey(id) {
  if (!MODEL_DEFS.some((d) => d.id === id) && id !== 'tts') throw new Error('Modelo desconocido');
  const plain = `myia_${id}_${randomBytes(24).toString('hex')}`;
  registerModelKey(id, { key: plain });
  return plain;
}
export function verifyModelKey(id, presented) {
  const rec = (store.load('keys.json', {}) || {})[id];
  if (!rec?.hash) return true; // sin clave registrada: app local abierta (sin cambios de comportamiento)
  if (!presented) return false;
  const a = Buffer.from(hashApiKey(presented)); const b = Buffer.from(rec.hash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function providerSummary() {
  const llm = llmCandidates()[0] || null;
  const img = imageCandidates()[0] || null;
  const vid = videoCandidates()[0] || null;
  const th = threeDCandidates()[0] || null;
  return {
    llm: llm ? { provider: llm.name, label: llm.label, model: llm.model } : null,
    llmCandidates: llmCandidates().map((c) => ({ name: c.name, label: c.label, model: c.model })),
    image: img ? { provider: img.name, label: img.label } : null,
    video: vid ? { provider: vid.name, label: vid.label } : null,
    threeD: th ? { provider: th.name, label: th.label } : null,
    tts: ttsInfo(),
  };
}
