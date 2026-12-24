// MY_IA · Coordinador Nemotron del Chat My_IA (Airi).
// Enrutador principal: NVIDIA Nemotron 3.5 Decision 8B (NVFP4) SOLO vía API externa
// cuando el usuario configura en .env NEMOTRON_API_KEY + NEMOTRON_API_URL + NEMOTRON_MODEL
// (endpoint compatible OpenAI; ruta en NEMOTRON_ROUTE_PATH, defecto /chat/completions).
// Sin clave/modelo configurados: clasificador instantáneo por reglas (este módulo),
// para que el chat nunca se detenga. Nunca se ejecuta en local ningún modelo marcado
// "sin motor viable / sin motor local compatible / pendiente de motor": las cadenas
// solo seleccionan proveedores externos configurados; Kokoro (TTS) es el único local
// y su ruta de voz no pasa por este enrutador de chat.

const normalize = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const DEFAULT_NAMES = {
  gemma: 'Gemma-4-E4B-it', llm: 'Qwen3-Coder-Next-GGUF', image: 'FLUX.1-schnell',
  video: 'LTX-2.3 Video', threeD: 'TRELLIS.2-4B', hunyuan3d: 'Hunyuan3D-2.1',
  'anime-illustrious': 'Anime Desire Illustrious v3', 'tifa-lora': 'Tifa Lockhart XL (LoRA Pony)',
  'dva-lora': 'D.Va SDXL (LoRA Overwatch)', 'chunli-lora': 'Chun-Li SDXL (LoRA)',
  nemotron: 'NVIDIA Nemotron 3.5 Decision 8B (NVFP4)',
  triposg: 'TripoSG', step1x3d: 'Step1X-3D', 'flux3-klein': 'FLUX.3 Klein', 'qwen-image': 'Qwen-Image-2.1',
};

const PENDING_REASON = {
  gemma: 'sin motor viable en esta GPU/RAM (externo sin proveedor conectado)',
  llm: 'sin clave LLM (LLM_API_KEY/OPENROUTER_API_KEY en .env)',
  image: 'sin clave de imagen (FAL_KEY/RUNWARE_API_KEY/IMAGE_API_URL en .env)',
  video: 'sin clave de vídeo (FAL_KEY/RUNWARE_API_KEY/VIDEO_API_URL en .env)',
  threeD: 'sin clave 3D (THREE_D_API_URL/FAL_KEY/RUNWARE_API_KEY en .env; requiere imagen)',
  hunyuan3d: 'requiere imagen de referencia (ruta remota ZeroGPU); texto→3D sin runtime IA local',
  'anime-illustrious': 'pendiente de motor SDXL local (ComfyUI/diffusers)',
  'tifa-lora': 'pendiente de motor SDXL/Pony (checkpoint + motor)',
  'dva-lora': 'pendiente de motor SDXL local (ComfyUI/diffusers)',
  'chunli-lora': 'pendiente de motor SDXL local (ComfyUI/diffusers)',
  triposg: 'requiere runtime/proveedor conectado (Space ZeroGPU con tu HF_TOKEN)',
  step1x3d: 'requiere runtime/proveedor conectado (Space ZeroGPU con tu HF_TOKEN)',
  'flux3-klein': 'sin clave de imagen (FAL_KEY/RUNWARE_API_KEY/IMAGE_API_URL en .env)',
  'qwen-image': 'sin clave de imagen (FAL_KEY/RUNWARE_API_KEY/IMAGE_API_URL en .env)',
};

/* Selección MANUAL desde el chat: omite al coordinador y va directa a ese modelo. */
const MANUAL_KIND = {
  threeD: '3d', hunyuan3d: '3d', triposg: '3d', step1x3d: '3d',
  image: 'image', 'flux3-klein': 'image', 'qwen-image': 'image', 'anime-illustrious': 'image',
  'tifa-lora': 'image', 'dva-lora': 'image', 'chunli-lora': 'image',
  video: 'video', llm: 'code', gemma: 'chat', nemotron: 'chat', tts: 'tts',
};
const MANUAL_GEOMETRY = { threeD: 'trellis', hunyuan3d: 'hunyuan3d', triposg: 'triposg', step1x3d: 'step1x3d' };

export function routeManual(modelId, states = []) {
  const st = (states || []).find((s) => s.id === modelId);
  if (!st) return null;
  const kind = MANUAL_KIND[modelId] || 'chat';
  const enabled = st.enabled !== false;
  const available = enabled && Boolean(st.configured);
  const reason = !enabled ? 'desactivado en el panel (no ACTIVADO)' : available ? 'proveedor externo configurado' : (PENDING_REASON[modelId] || 'sin proveedor configurado');
  return {
    kind, manual: true, via: 'manual', routerName: 'Manual',
    chain: [{ id: modelId, name: st.name, status: available ? 'available' : !enabled ? 'disabled' : 'pending', reason }],
    selectedId: modelId, selectedName: st.name, available,
    pendingReason: available ? null : reason,
    loraId: null, loraName: null,
    geometryHint: kind === '3d' ? MANUAL_GEOMETRY[modelId] || null : null,
    zerogpuNote: kind === '3d' ? 'Motores 3D remotos: ZeroGPU con tu HF_TOKEN cuando el Space responda.' : null,
    label: `🎯 Manual → ${st.name}${available ? '' : ` (${reason})`}`,
  };
}

export function detectLora(text) {
  const t = normalize(text);
  if (/\btifa\b/.test(t)) return 'tifa-lora';
  if (/d\.?va\b/.test(t)) return 'dva-lora';
  if (/chun[-\s]?li\b/.test(t)) return 'chunli-lora';
  return null;
}

export function classifyIntent(text, hasImage = false) {
  const t = normalize(text);
  const loraId = detectLora(t);
  const asksCode = /\b(bpy|script|python|javascript|typescript|codigo|programa|funcion|debug|depurar|error|api|sql|html|css|blender)\b/.test(t);
  const asks3dStrong = /\b(3d|tridimensional|malla)\b/.test(t);
  const asks3d = asks3dStrong || (hasImage && /\b(modelo|personaje|cuerpo|criatura|convierte|reconstruy|rig)\b/.test(t));
  const asksVideo = /\b(video|clip|cinematica|pelicula|mp4)\b/.test(t);
  const asksAnime = /anime|manga|illustrious/.test(t) || Boolean(loraId);
  const asksGenerate = /\b(genera|generame|generar|genera|crea|crear|creame|hazme|dibuja|dibujar|imagina|imaginar)\b/.test(t);
  const asksImage = /\b(imagen|foto|fotografia|ilustracion|dibuj|disen|poster|retrato|wallpaper|fondo)\b/.test(t)
    || (asksGenerate && /\b(chica|mujer|hombre|chico|muchacha|personaje|ninja|guerrera|princesa|robot|ciudad|paisaje|animal|drag[oa]n|gat[oa]|perr[oa]|caballo)\b/.test(t));
  let kind = 'chat';
  if (asks3d && !asksCode) kind = hasImage ? '3d-image' : '3d-text';
  else if (asksCode) kind = 'code';
  else if (asksVideo) kind = 'video';
  else if (asksAnime || asksImage) kind = asksAnime ? 'image-anime' : 'image';
  return { kind, loraId, hasImage: Boolean(hasImage) };
}

const CHAINS = {
  '3d-image': ['threeD', 'hunyuan3d', 'triposg', 'step1x3d'],
  '3d-text': ['hunyuan3d', 'triposg', 'step1x3d', 'threeD'],
  'image-anime': ['anime-illustrious', 'image', 'flux3-klein', 'qwen-image'],
  image: ['image', 'flux3-klein', 'qwen-image'],
  code: ['llm'],
  video: ['video'],
  chat: ['gemma', 'llm'],
};

export function resolveRoute(intent, states = []) {
  const byId = new Map((states || []).map((s) => [s.id, s]));
  const chain = CHAINS[intent.kind] || CHAINS.chat;
  const nameOf = (id) => byId.get(id)?.name || DEFAULT_NAMES[id] || id;
  const attempts = [];
  let selected = null;
  for (const id of chain) {
    const st = byId.get(id);
    let entry;
    if (!st) entry = { id, name: nameOf(id), status: 'missing', reason: 'no registrado en el panel de modelos' };
    else if (!st.enabled) entry = { id, name: st.name, status: 'disabled', reason: 'desactivado en el panel (no ACTIVADO)' };
    else if (id === 'hunyuan3d') {
      entry = intent.hasImage
        ? { id, name: st.name, status: 'available', reason: 'ruta remota ZeroGPU (Space oficial Hunyuan3D-2.1, con imagen)' }
        : { id, name: st.name, status: 'pending', reason: PENDING_REASON.hunyuan3d };
    } else if (st.configured) entry = { id, name: st.name, status: 'available', provider: st.providerLabel || st.provider || null, reason: 'proveedor externo configurado' };
    else entry = { id, name: st.name, status: 'pending', reason: PENDING_REASON[id] || 'sin proveedor configurado' };
    attempts.push(entry);
    if (!selected && entry.status === 'available') selected = entry;
  }
  if (!selected) selected = { ...attempts[0], status: attempts[0]?.status || 'pending' };
  const loraName = intent.loraId ? nameOf(intent.loraId) : null;
  return {
    kind: intent.kind,
    chain: attempts,
    selectedId: selected.id,
    selectedName: selected.name,
    available: selected.status === 'available',
    pendingReason: selected.status === 'available' ? null : (selected.reason || 'sin proveedor disponible'),
    loraId: intent.kind === 'image-anime' ? intent.loraId : null,
    loraName: intent.kind === 'image-anime' ? loraName : null,
    geometryHint: intent.kind === '3d-image' ? 'trellis' : intent.kind === '3d-text' ? 'hunyuan3d' : null,
    zerogpuNote: intent.kind === '3d-image' || intent.kind === '3d-text'
      ? 'ZeroGPU Hunyuan: imagen→3D remota gratuita si el Space responde; sin imagen no hay generación IA de texto.'
      : null,
  };
}

async function tryNemotronClassify(text) {
  const key = process.env.NEMOTRON_API_KEY || '';
  const base = (process.env.NEMOTRON_API_URL || '').replace(/\/$/, '');
  const model = process.env.NEMOTRON_MODEL || '';
  if (!key || !base || !model) return null;
  const routePath = process.env.NEMOTRON_ROUTE_PATH || '/chat/completions';
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    const r = await fetch(base + routePath, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      signal: ctrl.signal,
      body: JSON.stringify({
        model, temperature: 0, max_tokens: 12,
        messages: [
          { role: 'system', content: 'Clasifica la petición en UNA sola palabra de esta lista: 3d-image, 3d-text, image-anime, image, code, video, chat. Responde solo la palabra.' },
          { role: 'user', content: String(text || '').slice(0, 500) },
        ],
      }),
    });
    clearTimeout(timer);
    if (!r.ok) return null;
    const j = await r.json().catch(() => null);
    const content = String(j?.choices?.[0]?.message?.content || '').toLowerCase();
    const kinds = ['3d-image', '3d-text', 'image-anime', 'image', 'code', 'video', 'chat'];
    return kinds.find((k) => content.includes(k)) || null;
  } catch { return null; }
}

export async function routeChatTask({ text = '', hasImage = false, states = [], preferredKind = '' } = {}) {
  const byId = new Map((states || []).map((s) => [s.id, s]));
  const nemotron = byId.get('nemotron');
  const nemotronEnabled = nemotron ? Boolean(nemotron.enabled) : true;
  let intent = classifyIntent(text, hasImage);
  let via = 'reglas';
  if (nemotronEnabled) {
    const external = await tryNemotronClassify(text);
    if (external) { intent = { ...intent, kind: external, viaApi: true }; via = 'nemotron-api'; }
    else via = 'nemotron-reglas';
  }
  // Chip de modo del compositor (🎨 Imagen / 🎬 Vídeo / ⬡ 3D / 💻 Código): orienta la intención.
  const KIND_PREF = { image: 'image', video: 'video', '3d': hasImage ? '3d-image' : '3d-text', code: 'code' };
  if (preferredKind && KIND_PREF[preferredKind]) { intent = { ...intent, kind: KIND_PREF[preferredKind] }; via += `+modo:${preferredKind}`; }
  const resolved = resolveRoute(intent, states);
  const routerName = via === 'nemotron-api' ? 'Nemotron (API externa)' : via === 'nemotron-reglas' ? 'Nemotron (reglas)' : 'Reglas (Nemotron desactivado)';
  const modelLabel = resolved.loraName && resolved.selectedId === 'anime-illustrious'
    ? `${resolved.selectedName} + ${resolved.loraName}`
    : resolved.selectedName;
  const detail = resolved.available
    ? 'disponible'
    : `${resolved.pendingReason}`;
  const fallback = resolved.kind === 'image-anime' && resolved.selectedId === 'image'
    ? ` · Anime Desire + ${resolved.loraName || 'LoRA'} pendiente de motor SDXL`
    : '';
  const label = `${routerName} → ${modelLabel} (${detail})${fallback}`;
  return { ...resolved, via, routerName, label };
}
