import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseAdbDevices, parseAndroidDeviceDetails } from './android-device.mjs';

let SRC_DIR;
try { SRC_DIR = path.dirname(fileURLToPath(import.meta.url)); }
catch { SRC_DIR = (typeof __dirname !== 'undefined' && __dirname) || process.cwd(); }
export { SRC_DIR };
export const API_DIR = path.resolve(SRC_DIR, '..');
export const ROOT = process.env.MYIA_ROOT || path.resolve(API_DIR, '..', '..');
export const DATA_DIR = process.env.MYIA_DATA_DIR || path.join(API_DIR, 'data');
export const PROJECTS_ROOT = process.env.MYIA_PROJECTS_DIR || path.join(ROOT, 'Proyectos');
export const MODELS_DIR = process.env.MYIA_MODELS_DIR || path.join(ROOT, 'Modelos_AI');

// --- .env mínimo (sin dependencias): lee ROOT/.env si existe, no pisa el entorno real
export function loadDotEnv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}
loadDotEnv();

export const cfg = {
  port: Number(process.env.API_PORT || 8000),
  maxUploadMB: Number(process.env.MAX_UPLOAD_MB || 200),
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabaseAnon: process.env.SUPABASE_ANON_KEY || '',
  supabaseService: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  llmBase: (process.env.LLM_BASE_URL || '').replace(/\/$/, ''),
  llmKey: process.env.LLM_API_KEY || '',
  llmModel: process.env.LLM_MODEL || 'Qwen3-Coder-Next',
  imageUrl: (process.env.IMAGE_API_URL || '').replace(/\/$/, ''),
  videoUrl: (process.env.VIDEO_API_URL || '').replace(/\/$/, ''),
  threeDUrl: (process.env.THREE_D_API_URL || '').replace(/\/$/, ''),
  ttsUrl: (process.env.TTS_API_URL || '').replace(/\/$/, ''),
};
export const providers = {
  llm: Boolean(cfg.llmBase),
  image: Boolean(cfg.imageUrl),
  video: Boolean(cfg.videoUrl),
  threeD: Boolean(cfg.threeDUrl),
  tts: Boolean(cfg.ttsUrl),
  supabase: Boolean(cfg.supabaseUrl && cfg.supabaseAnon),
};

// --- almacén JSON local (modo local privado; en producción manda Supabase)
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(PROJECTS_ROOT, { recursive: true });
function readJson(name, fallback) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), 'utf8')); } catch { return fallback; }
}
function writeJson(name, data) { fs.writeFileSync(path.join(DATA_DIR, name), JSON.stringify(data, null, 2)); }
function readTombstones() {
  const t = readJson('conversation_tombstones.json', { ids: [] });
  const ids = Array.isArray(t) ? t : (Array.isArray(t?.ids) ? t.ids : []);
  return { ids: [...new Set(ids.map((x) => String(x || '')).filter(Boolean))].slice(-2000) };
}
function writeTombstones(data) { writeJson('conversation_tombstones.json', { ids: [...new Set((data?.ids || []).map((x) => String(x || '')).filter(Boolean))].slice(-2000), updatedAt: nowISO() }); }

export const store = {
  load: (name, fb) => readJson(name, fb),
  save: (name, data) => writeJson(name, data),
  projects: () => readJson('projects.json', []),
  saveProjects: (p) => writeJson('projects.json', p),
  tasks: () => readJson('tasks.json', []),
  saveTasks: (t) => writeJson('tasks.json', t),
  conversations: () => {
    const tomb = new Set(readTombstones().ids);
    return readJson('conversations.json', []).filter((c) => c && !tomb.has(String(c.id || '')));
  },
  saveConversations: (c) => {
    const tomb = new Set(readTombstones().ids);
    const list = (Array.isArray(c) ? c : []).filter((x) => x && !tomb.has(String(x.id || '')));
    // desduplica por id conservando la versión más reciente
    const seen = new Set();
    const out = [];
    for (const item of list) {
      const id = String(item.id || '');
      if (!id || seen.has(id)) continue;
      seen.add(id); out.push(item);
    }
    writeJson('conversations.json', out);
  },
  deleteConversation: (id) => {
    const sid = String(id || '').trim();
    if (!sid) return false;
    const tomb = readTombstones();
    if (!tomb.ids.includes(sid)) tomb.ids.push(sid);
    writeTombstones(tomb);
    const list = readJson('conversations.json', []).filter((c) => String(c?.id || '') !== sid);
    writeJson('conversations.json', list);
    return true;
  },
  isConversationDeleted: (id) => readTombstones().ids.includes(String(id || '').trim()),
  conversationTombstones: () => readTombstones().ids,
  settings: () => readJson('settings.json', {}),
  saveSettings: (s) => writeJson('settings.json', s),
};

export const nowISO = () => new Date().toISOString();
export const newId = () => globalThis.crypto.randomUUID();
export const SLUG = (s) => String(s || 'proyecto').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'proyecto';

export function safeJoin(base, rel) {
  const dest = path.resolve(base, rel);
  if (dest !== path.resolve(base) && !dest.startsWith(path.resolve(base) + path.sep)) return null;
  return dest;
}

export function execTool(file, args = [], timeout = 8000) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, windowsHide: true }, (err, stdout) => {
      resolve({ ok: !err, out: String(stdout || '').trim().split(/\r?\n/).slice(0, 3).join(' ') });
    });
  });
}

function execToolFull(file, args = [], timeout = 8000) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, windowsHide: true, maxBuffer: 1024 * 1024 }, (err, stdout) => {
      resolve({ ok: !err, out: String(stdout || '').trim() });
    });
  });
}

const CANDIDATES = {
  unity: [String.raw`C:\Program Files\Unity\Hub\Editor\6000.6.12f1\Editor\Unity.exe`, String.raw`C:\Program Files\Unity\Hub\Editor`],
  blender: [String.raw`D:\Blender_INSTALADO\blender.exe`, String.raw`C:\Program Files\Blender Foundation\Blender 4.2\blender.exe`, String.raw`C:\Program Files\Blender Foundation\Blender 5.3\blender.exe`],
  vs2026: [String.raw`D:\Visual_Studio_Community_INSTALADO_01`, String.raw`C:\Program Files\Microsoft Visual Studio\2022\Community`],
  platformio: [path.join(process.env.USERPROFILE || '', '.platformio', 'penv', 'Scripts', 'pio.exe'), path.join(process.env.USERPROFILE || '', '.platformio', 'penv', 'Scripts', 'platformio.exe')],
  arduinoCli: [path.join(process.env.USERPROFILE || '', 'AppData', 'Local', 'Programs', 'arduino-cli', 'arduino-cli.exe')],
};

let toolsCache = { at: 0, data: null };
export async function detectTools(force = false) {
  if (!force && toolsCache.data && Date.now() - toolsCache.at < 30000) return toolsCache.data;
  const firstExisting = (list) => list.find((p) => p && fs.existsSync(p)) || null;
  const unityDir = String.raw`C:\Program Files\Unity\Hub\Editor`;
  let unityEditor = null;
  if (fs.existsSync(unityDir)) {
    const eds = fs.readdirSync(unityDir).map((d) => path.join(unityDir, d, 'Editor', 'Unity.exe')).filter((p) => fs.existsSync(p));
    unityEditor = eds[0] || null;
  }
  const blenderExe = firstExisting(CANDIDATES.blender);
  // blenderVer se resuelve en paralelo con el resto de comprobaciones (abajo)
  const [nodeV, gitV, pyV, gpuR, blenderVer] = await Promise.all([
    execTool('node', ['--version']), execTool('git', ['--version']), execTool('python', ['--version']),
    execTool('powershell.exe', ['-NoProfile', '-Command', '(Get-CimInstance Win32_VideoController | Select-Object -First 1 -ExpandProperty Name)'], 10000),
    blenderExe ? execTool(blenderExe, ['--version'], 15000) : Promise.resolve({ ok: false, out: '' }),
  ]);
  // Puertos COM: comando allowlist fijo de PowerShell (solo lectura PnP)
  let comPorts = [];
  try {
    comPorts = await new Promise((resolve, reject) => {
      execFile('powershell.exe', ['-NoProfile', '-Command',
        "Get-CimInstance Win32_PnPEntity | Where-Object { $_.Name -match '\\(COM\\d+\\)' } | ForEach-Object { $_.Name }"],
        { timeout: 12000, windowsHide: true }, (err, stdout) => err ? reject(err) : resolve(String(stdout || '')));
    }).then((s) => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean));
  } catch { comPorts = []; }
  // Android: ADB/Fastboot solo si están en PATH; dispositivos solo por comandos de lectura (getprop/devices).
  const adbV = await execTool('adb', ['--version']);
  const fbV = await execTool('fastboot', ['--version']);
  let androidDevices = [];
  if (adbV.ok) {
    const devs = await execToolFull('adb', ['devices', '-l']);
    androidDevices = await Promise.all(parseAdbDevices(devs.out).map(async (device) => {
      if (device.state !== 'device') return device;
      const adb = ['-s', device.serial, 'shell'];
      const [properties, kernel, meminfo, display, storage] = await Promise.all([
        execToolFull('adb', [...adb, 'getprop']),
        execToolFull('adb', [...adb, 'uname', '-r']),
        execToolFull('adb', [...adb, 'cat', '/proc/meminfo']),
        execToolFull('adb', [...adb, 'wm', 'size']),
        execToolFull('adb', [...adb, 'df', '-k', '/data']),
      ]);
      return { ...device, ...parseAndroidDeviceDetails({ properties: properties.out, kernel: kernel.out, meminfo: meminfo.out, display: display.out, storage: storage.out }) };
    }));
  }
  const result = {
    gpu: { name: gpuR.ok ? gpuR.out.trim() : '' },
    unity: { available: Boolean(unityEditor), path: unityEditor, version: unityEditor ? (unityEditor.match(/Editor\\([^\\]+)/)?.[1] || '') : '' },
    blender: { available: Boolean(blenderExe), path: blenderExe, version: blenderVer.ok ? blenderVer.out.split('\n')[0] : '' },
    visualStudio: { available: Boolean(firstExisting(CANDIDATES.vs2026)), path: firstExisting(CANDIDATES.vs2026) },
    platformio: { available: Boolean(firstExisting(CANDIDATES.platformio)), path: firstExisting(CANDIDATES.platformio) },
    arduinoCli: { available: Boolean(firstExisting(CANDIDATES.arduinoCli)), path: firstExisting(CANDIDATES.arduinoCli) },
    node: nodeV, git: gitV, python: pyV,
    comPorts,
    android: { adb: { available: adbV.ok, version: adbV.ok ? adbV.out.split('\n')[0] : '' }, fastboot: { available: fbV.ok }, devices: androidDevices },
    kicad: (() => { const base = String.raw`C:\Program Files\KiCad`; try { if (!fs.existsSync(base)) return { available: false, path: null }; const vers = fs.readdirSync(base); for (const v of vers) { const p = path.join(base, v, 'bin', 'kicad-cli.exe'); if (fs.existsSync(p)) return { available: true, path: p }; } } catch { /* noop */ } return { available: false, path: null }; })(),
    checkedAt: nowISO(),
  };
  toolsCache = { at: Date.now(), data: result };
  return result;
}

let inventoryCache = null;
export function modelInventory() {
  if (inventoryCache && Date.now() - inventoryCache.at < 300000) return inventoryCache.data; // 5 min: el inventario de modelos apenas cambia
  const out = [];
  if (fs.existsSync(MODELS_DIR)) {
    for (const entry of fs.readdirSync(MODELS_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const dir = path.join(MODELS_DIR, entry.name);
      let bytes = 0, files = 0; const big = [];
      const walk = (d) => {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          const p = path.join(d, e.name);
          if (e.isDirectory()) walk(p);
          else { try { const s = fs.statSync(p); bytes += s.size; files++; if (s.size > 100 * 1024 * 1024) big.push({ name: e.name, mb: +(s.size / 1048576).toFixed(1) }); } catch {} }
        }
      };
      try { walk(dir); } catch {}
      let license = '';
      const rm = path.join(dir, 'README.md');
      if (fs.existsSync(rm)) { const head = fs.readFileSync(rm, 'utf8').slice(0, 1200); license = head.match(/license:\s*([^\n]+)/)?.[1]?.trim() || ''; }
      out.push({ folder: entry.name, gb: +(bytes / 1073741824).toFixed(2), files, license, largest: big.sort((a, b) => b.mb - a.mb).slice(0, 6) });
    }
  }
  inventoryCache = { at: Date.now(), data: out };
  return out;
}

// Sincronización opcional a Supabase (solo metadatos, solo si hay service key y user_id)
export async function supabaseSync(table, row) {
  if (!cfg.supabaseUrl || !cfg.supabaseService || !row?.user_id) return;
  try {
    await fetch(`${cfg.supabaseUrl}/rest/v1/${table}`, {
      method: 'POST',
      headers: { apikey: cfg.supabaseService, Authorization: `Bearer ${cfg.supabaseService}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(row),
    });
  } catch { /* el modo local no depende de esto */ }
}
