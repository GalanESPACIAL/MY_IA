// MY_IA · Memoria visual de Airi: análisis local de imágenes de referencia + perfiles persistentes.
// El análisis es estadístico sobre los píxeles (Blender headless, sin servicios externos):
// paleta dominante, luminosidad, saturación, densidad de bordes (textura), ratio de piel y proporciones.
// NO es un modelo de visión semántico ni reentrenamiento: las referencias influyen en la generación
// a través de descriptores de estilo derivados de estos perfiles (ver Docs/12_APRENDIZAJE_VISUAL_AIRI.md).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { DATA_DIR, PROJECTS_ROOT, safeJoin } from './lib.mjs';

const REFS_FILE = path.join(DATA_DIR, 'visual-refs.json');
const REFS_DIR = path.join(PROJECTS_ROOT, '_refs_visuales');

function loadRefs() {
  try { const j = JSON.parse(fs.readFileSync(REFS_FILE, 'utf8')); return Array.isArray(j) ? j : []; } catch { return []; }
}
function saveRefs(refs) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(REFS_FILE, JSON.stringify(refs, null, 2));
}
export function listVisualRefs(category = '') {
  const all = loadRefs();
  return category ? all.filter((r) => r.category === category) : all;
}
export function visualProfileSummary() {
  const refs = loadRefs();
  const byCategory = {};
  for (const r of refs) byCategory[r.category] = (byCategory[r.category] || 0) + 1;
  return { total: refs.length, byCategory, refs };
}

function findBlenderForAnalysis() {
  const cands = [process.env.BLENDER_EXE, 'D:\\Blender_INSTALADO\\blender.exe', path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Blender Foundation', 'Blender 5.3', 'blender.exe')].filter(Boolean);
  for (const c of cands) if (fs.existsSync(c)) return c;
  try {
    const w = spawnSync('where', ['blender'], { encoding: 'utf8' });
    const first = String(w.stdout || '').split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    if (first && fs.existsSync(first)) return first;
  } catch { /* noop */ }
  return null;
}

const ANALYZE_PY = String.raw`
import bpy, sys, json
import numpy as np
argv = sys.argv[sys.argv.index('--') + 1:]
img = bpy.data.images.load(argv[0])
w0, h0 = img.size
px = np.empty(len(img.pixels), dtype=np.float32); img.pixels.foreach_get(px)
arr = px.reshape(h0, w0, 4)[:, :, :3]
scale = min(1.0, 256 / max(w0, h0))
if scale < 1.0:
    nw, nh = max(8, int(w0 * scale)), max(8, int(h0 * scale))
    ys = (np.arange(nh) / scale).astype(int); xs = (np.arange(nw) / scale).astype(int)
    arr = arr[np.ix_(ys, xs)]
rgb = arr.reshape(-1, 3)
lum = rgb.mean(axis=1)
sat = (rgb.max(axis=1) - rgb.min(axis=1)).mean()
q = np.clip((rgb * 7).astype(int), 0, 7)
keys = q[:, 0] * 64 + q[:, 1] * 8 + q[:, 2]
vals, counts = np.unique(keys, return_counts=True)
order = np.argsort(-counts)[:5]
palette = []
total = len(keys)
for idx in order:
    k = int(vals[idx]); r, g, b = k // 64, (k // 8) % 8, k % 8
    sel = keys == k
    mean = rgb[sel].mean(axis=0) if sel.any() else np.array([r, g, b]) / 7
    hexcol = '#%02x%02x%02x' % tuple(int(round(float(c) * 255)) for c in mean)
    palette.append({'hex': hexcol, 'pct': round(float(counts[idx] / total * 100), 1)})
skin = ((rgb[:, 0] > 0.37) & (rgb[:, 1] > 0.16) & (rgb[:, 2] > 0.08) & ((rgb.max(axis=1) - rgb.min(axis=1)) > 0.06) & (rgb[:, 0] > rgb[:, 1]) & (rgb[:, 0] > rgb[:, 2])).mean()
gx = np.abs(np.diff(arr.mean(axis=2), axis=1)).mean() if arr.shape[1] > 1 else 0.0
gy = np.abs(np.diff(arr.mean(axis=2), axis=0)).mean() if arr.shape[0] > 1 else 0.0
print('ANALYZE_JSON ' + json.dumps({
    'width': int(w0), 'height': int(h0),
    'brightness': round(float(lum.mean()), 3), 'contrast': round(float(lum.std()), 3),
    'saturation': round(float(sat), 3), 'skinRatio': round(float(skin), 4),
    'edgeDensity': round(float(gx + gy), 4),
    'darkRatio': round(float((lum < 0.25).mean()), 3), 'brightRatio': round(float((lum > 0.75).mean()), 3),
    'palette': palette,
}))
`;

async function analyzeWithBlender(absPath) {
  const blender = findBlenderForAnalysis();
  if (!blender) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'myia-vis-'));
  const scriptPath = path.join(dir, 'analyze.py');
  fs.writeFileSync(scriptPath, ANALYZE_PY, 'utf8');
  const out = await new Promise((resolve, reject) => {
    const p = spawn(blender, ['-b', '--factory-startup', '--python', scriptPath, '--', absPath], { windowsHide: true });
    let buf = '';
    p.stdout.on('data', (d) => { buf += d; }); p.stderr.on('data', (d) => { buf += d; });
    const t = setTimeout(() => { try { p.kill(); } catch {} reject(new Error('analisis timeout')); }, 180000);
    p.on('error', reject);
    p.on('close', (code) => { clearTimeout(t); if (code === 0) resolve(buf); else reject(new Error('Blender analisis ' + code)); });
  });
  const line = out.split('\n').find((l) => l.includes('ANALYZE_JSON'));
  if (!line) return null;
  return JSON.parse(line.slice(line.indexOf('ANALYZE_JSON') + 'ANALYZE_JSON'.length).trim());
}

function categorize(hint, profile, fileName) {
  const t = ` ${(hint || '').toLowerCase()} ${(fileName || '').toLowerCase()} `;
  const rules = [
    [/robot|android|mecha|cyborg|mech\b/, 'Robots'],
    [/criatura|monstruo|dragon|bestia|creature|monster/, 'Criaturas'],
    [/armadura|armor|armour/, 'Armaduras'],
    [/rostro|cara\b|face|portrait|retrato/, 'Rostros'],
    [/ropa|outfit|vestido|traje|armadura ligera/, 'Ropa'],
    [/anatomia|anatomy|cuerpo\b|musculos/, 'Anatomía'],
    [/paisaje|landscape|naturaleza|montana|bosque|playa/, 'Paisajes'],
    [/arquitectura|ciudad|city|edificio|building/, 'Arquitectura'],
    [/personaje|character|persona|chica|chico|mujer|hombre|ninja|guerrero/, 'Personajes'],
  ];
  for (const [re, cat] of rules) if (re.test(t)) return cat;
  if (profile) {
    const portrait = profile.height > profile.width * 1.2;
    if (portrait && profile.skinRatio > 0.04) return 'Personajes';
    if (profile.skinRatio > 0.12) return 'Anatomía';
  }
  return 'Otros';
}

const COLOR_WORDS = [
  ['#000000', 'black'], ['#ffffff', 'white'], ['#808080', 'grey'], ['#5b3a29', 'brown'], ['#8a5a3b', 'tan'],
  ['#d9a066', 'skin-tone gold'], ['#eab308', 'yellow'], ['#f97316', 'orange'], ['#ef4444', 'red'], ['#ec4899', 'pink'],
  ['#a855f7', 'purple'], ['#8b5cf6', 'violet'], ['#3b82f6', 'blue'], ['#0ea5e9', 'sky blue'], ['#14b8a6', 'teal'],
  ['#22c55e', 'green'], ['#84cc16', 'lime green'],
];
function nearestColorWord(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return null;
  const n = parseInt(m[1], 16); const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  let best = null; let bd = 1e18;
  for (const [ch, word] of COLOR_WORDS) {
    const cn = parseInt(ch.slice(1), 16);
    const d = (r - (cn >> 16)) ** 2 + (g - ((cn >> 8) & 255)) ** 2 + (b - (cn & 255)) ** 2;
    if (d < bd) { bd = d; best = word; }
  }
  return best;
}

export async function ingestVisualRef({ absPath, hint = '' }) {
  const profile = await analyzeWithBlender(absPath).catch(() => null);
  const id = globalThis.crypto.randomUUID();
  const ext = path.extname(absPath).toLowerCase() || '.png';
  fs.mkdirSync(REFS_DIR, { recursive: true });
  const storedName = `${id}${ext}`;
  fs.copyFileSync(absPath, path.join(REFS_DIR, storedName));
  const fileRel = `_refs_visuales/${storedName}`;
  const category = categorize(hint, profile, path.basename(absPath));
  const ref = {
    id, file: fileRel, category, hint: String(hint || '').slice(0, 160),
    analyzedAt: new Date().toISOString(),
    profile: profile || { note: 'analisis limitado (sin Blender): solo archivo guardado' },
  };
  const refs = loadRefs();
  refs.unshift(ref);
  saveRefs(refs.slice(0, 200));
  return ref;
}

export function deleteVisualRef(id) {
  const refs = loadRefs();
  const ref = refs.find((r) => r.id === id);
  if (!ref) return false;
  const abs = safeJoin(PROJECTS_ROOT, ref.file);
  if (abs && fs.existsSync(abs)) { try { fs.unlinkSync(abs); } catch { /* noop */ } }
  saveRefs(refs.filter((r) => r.id !== id));
  return true;
}

export function selectRelevantRefs(text = '', cap = 8) {
  const refs = loadRefs();
  if (!refs.length) return [];
  const t = String(text || '').toLowerCase();
  const catFor = (words) => words.some((w) => t.includes(w));
  let pool = refs;
  if (catFor(['rostro', 'cara', 'retrato', 'face'])) pool = refs.filter((r) => ['Rostros', 'Personajes', 'Anatomía'].includes(r.category));
  else if (catFor(['armadura', 'armor'])) pool = refs.filter((r) => ['Armaduras', 'Robots', 'Ropa'].includes(r.category));
  else if (catFor(['ropa', 'outfit', 'traje', 'vestido'])) pool = refs.filter((r) => ['Ropa', 'Personajes', 'Armaduras'].includes(r.category));
  else if (catFor(['paisaje', 'landscape', 'naturaleza'])) pool = refs.filter((r) => ['Paisajes', 'Arquitectura'].includes(r.category));
  else if (catFor(['ciudad', 'arquitectura', 'city'])) pool = refs.filter((r) => ['Arquitectura', 'Paisajes'].includes(r.category));
  else if (catFor(['criatura', 'monstruo', 'dragon', 'creature'])) pool = refs.filter((r) => ['Criaturas', 'Personajes'].includes(r.category));
  else if (catFor(['robot', 'mecha', 'cyborg'])) pool = refs.filter((r) => ['Robots', 'Armaduras'].includes(r.category));
  if (!pool.length) pool = refs;
  return pool.slice(0, cap);
}

export function visualStyleDescriptor(refs) {
  const withProfile = (refs || []).filter((r) => r.profile && Array.isArray(r.profile.palette));
  if (!withProfile.length) return '';
  const colorCounts = new Map();
  let bright = 0, sat = 0, edge = 0, n = 0;
  const cats = new Set();
  for (const r of withProfile) {
    cats.add(r.category);
    bright += r.profile.brightness || 0; sat += r.profile.saturation || 0; edge += r.profile.edgeDensity || 0; n++;
    for (const c of r.profile.palette || []) {
      const w = nearestColorWord(c.hex);
      if (w) colorCounts.set(w, (colorCounts.get(w) || 0) + (c.pct || 0));
    }
  }
  const topColors = [...colorCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([w]) => w);
  const avgB = bright / n, avgS = sat / n, avgE = edge / n;
  const light = avgB < 0.35 ? 'low-key dramatic lighting' : avgB > 0.62 ? 'bright airy lighting' : 'balanced natural lighting';
  const satTxt = avgS > 0.3 ? 'vivid saturated colors' : avgS < 0.12 ? 'muted desaturated colors' : 'natural colors';
  const tex = avgE > 0.09 ? 'highly detailed intricate textures' : 'clean smooth rendering';
  return `visual style learned from user references (${[...cats].join(', ')}): ${topColors.join(', ')} dominant colors, ${satTxt}, ${light}, ${tex}`;
}
