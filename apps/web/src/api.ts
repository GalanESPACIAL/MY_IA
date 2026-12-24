const BASE = (import.meta as any).env?.VITE_API_URL || '';

/* Puente navegador -> API (puerto 8000): adjunta las claves guardadas en este navegador
   (myia.key.<tarjeta>, p. ej. token HF de ZeroGPU/Hunyuan/TRELLIS) en cada petición al
   backend, para que el servidor las use sin depender solo del .env. Se ignoran las
   claves autogeneradas myia_<id>_<48 hex> de la preview (no son credenciales reales). */
function browserKeysHeader(): Record<string, string> {
  try {
    const fake = /^myia_[a-z0-9-]+_[0-9a-f]{48}$/i;
    const out: Record<string, string> = {};
    for (const id of ['zerogpu', 'hunyuan3d', 'threeD', 'image', 'video', 'llm', 'gemma', 'nemotron']) {
      const v = (localStorage.getItem('myia.key.' + id) || '').trim();
      if (v.length >= 8 && !fake.test(v)) out[id] = v;
    }
    const hf = (localStorage.getItem('myia.hf.token') || localStorage.getItem('hf_token') || '').trim();
    if (hf.length >= 8 && !fake.test(hf)) out.hfToken = hf;
    return Object.keys(out).length ? { 'x-myia-keys': JSON.stringify(out) } : {};
  } catch { return {}; }
}

async function json<T = any>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`${BASE}${path}`, { headers: { 'Content-Type': 'application/json', ...browserKeysHeader() }, ...init });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data as any)?.error || `HTTP ${r.status}`);
  return data as T;
}
async function blob(path: string, body: any): Promise<Blob> {
  const r = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...browserKeysHeader() }, body: JSON.stringify(body) });
  if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.error || `HTTP ${r.status}`); }
  return r.blob();
}
export function saveBlob(b: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(b); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
export const api = {
  base: BASE,
  health: () => json('/api/health'),
  config: () => json('/api/config'),
  settings: () => json('/api/settings'),
  saveSettings: (s: any) => json('/api/settings', { method: 'PUT', body: JSON.stringify(s) }),
  chat: (message: string, sessionKind: string, conversationId?: string, extra?: any) => json('/api/chat', { method: 'POST', body: JSON.stringify({ message, sessionKind, conversationId, ...(extra || {}) }) }),
  conversation: (id: string) => json(`/api/conversations/${id}`),
  conversations: () => json('/api/conversations'),
  renameConversation: (id: string, title: string) => json(`/api/conversations/${id}`, { method: 'PATCH', body: JSON.stringify({ title }) }),
  deleteConversation: (id: string) => json(`/api/conversations/${id}`, { method: 'DELETE' }),
  tasks: (qs = '') => json('/api/tasks' + qs),
  createTask: (t: any) => json('/api/tasks', { method: 'POST', body: JSON.stringify(t) }),
  projects: () => json('/api/projects'),
  createProject: (p: any) => json('/api/projects', { method: 'POST', body: JSON.stringify(p) }),
  duplicateProject: (id: string) => json(`/api/projects/${id}/duplicate`, { method: 'POST', body: '{}' }),
  deleteProject: (id: string) => json(`/api/projects/${id}`, { method: 'DELETE', body: JSON.stringify({ confirm: true }), headers: { 'Content-Type': 'application/json' } }),
  minecraft: (p: any) => blob('/api/generators/minecraft', p),
  skeleton: (p: any) => blob('/api/generators/skeleton', p),
  arduino: (p: any) => json('/api/generators/arduino', { method: 'POST', body: JSON.stringify(p) }),
  mediaGenerate: (p: any) => json('/api/media/generate', { method: 'POST', body: JSON.stringify(p) }).catch(async (e: any) => {
    const r = await fetch(`${BASE}/api/media/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) });
    const d = await r.json().catch(() => ({}));
    if (r.status === 202) return d; // needs-provider es un estado válido, no un error de red
    throw new Error(d.error || e.message);
  }),
  threeDGenerate: (p: any) => json('/api/three-d/generate', { method: 'POST', body: JSON.stringify(p) }),
  threeDZip: (taskId: string) => blob('/api/three-d/zip', { taskId }),
  bedrock3d: (taskId: string) => blob('/api/three-d/minecraft', { taskId }),
  threeDSync: (taskId: string) => json('/api/three-d/sync', { method: 'POST', body: JSON.stringify({ taskId }) }),
  runScript: (taskId: string, code: string) => json('/api/three-d/run-script', { method: 'POST', body: JSON.stringify({ taskId, code }) }),
  tools: (fresh = false) => json('/api/tools/detect' + (fresh ? '?fresh=1' : '')),
  models: () => json('/api/models/inventory'),
  modelsStates: () => json('/api/models/states'),
  testModel: (id: string) => json(`/api/models/${id}/test`, { method: 'POST', body: '{}' }),
  setModelEnabled: (id: string, enabled: boolean) => json(`/api/models/${id}/enable`, { method: 'POST', body: JSON.stringify({ enabled }) }),
  saveProviderKey: (provider: string, key: string) => json('/api/providers/keys', { method: 'POST', body: JSON.stringify({ provider, key }) }),
  deleteProviderKey: (provider: string) => json(`/api/providers/keys/${provider}`, { method: 'DELETE' }),
  cancelTask: (id: string) => json(`/api/tasks/${id}/cancel`, { method: 'POST', body: '{}' }),
  retryTask: (id: string) => json(`/api/tasks/${id}/retry`, { method: 'POST', body: '{}' }),
  importWorld: async (file: File, name: string) => {
    const fd = new FormData(); fd.append('file', file); fd.append('name', name);
    const r = await fetch(`${BASE}/api/projects/import-world`, { method: 'POST', body: fd });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
    return d;
  },
  zipFolder: (folder: string) => blob('/api/files/zip-folder', { folder }),
  upload: async (files: FileList | File[], projectId = 'inbox') => {
    const fd = new FormData(); fd.append('projectId', projectId);
    const list: File[] = Array.isArray(files) ? (files as File[]) : Array.from(files as FileList);
    list.forEach((f) => fd.append('files', f));
    const r = await fetch(`${BASE}/api/files/upload`, { method: 'POST', headers: browserKeysHeader(), body: fd });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
    return d;
  },
  analyzeFile: (p: { path?: string; name?: string; mime?: string; projectId?: string; conversationId?: string; learn?: boolean; dataUrl?: string }) =>
    json('/api/files/analyze', { method: 'POST', body: JSON.stringify(p) }),
  knowledge: (q = '') => json('/api/knowledge' + (q ? `?q=${encodeURIComponent(q)}` : '')),
  deleteKnowledge: (id: string) => json(`/api/knowledge/${id}`, { method: 'DELETE' }),
  clearKnowledge: (projectId?: string) => json('/api/knowledge/clear', { method: 'POST', body: JSON.stringify(projectId ? { projectId } : {}) }),
  zipFiles: (files: string[]) => blob('/api/files/zip', { files }),
  visualRefs: (category = '') => json('/api/visual/refs' + (category ? '?category=' + encodeURIComponent(category) : '')),
  deleteVisualRef: (id: string) => json('/api/visual/refs/' + id, { method: 'DELETE' }),
  setupStatus: () => json('/api/setup/status'),
  setupBuild: () => json('/api/setup/build', { method: 'POST', body: '{}' }),
  setupPackage: () => json('/api/setup/package', { method: 'POST', body: '{}' }),
  ttsBlob: async (text: string, voice?: string): Promise<Blob | null> => {
    try {
      const r = await fetch(`${BASE}/api/tts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, voice }) });
      if (!r.ok) return null;
      return await r.blob();
    } catch { return null; }
  },
};
declare global {
  interface Window { myiaBridge?: any; }
}
