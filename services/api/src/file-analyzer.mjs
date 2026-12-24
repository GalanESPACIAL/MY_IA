import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import JSZip from 'jszip';
import { PROJECTS_ROOT, safeJoin, nowISO, newId } from './lib.mjs';

const TEXT_EXT = new Set(['txt','md','rtf','csv','json','xml','yaml','yml','ini','cfg','log','js','mjs','cjs','ts','tsx','jsx','py','php','html','htm','css','scss','sql','c','h','cpp','hpp','java','kt','kts','swift','go','rs','rb','sh','ps1','bat','env.example','tex']);
const IMG_EXT = new Set(['png','jpg','jpeg','webp','bmp','tif','tiff','gif']);
const VID_EXT = new Set(['mp4','mov','avi','mkv','webm']);
const DOC_EXT = new Set(['pdf','doc','docx','xls','xlsx','ppt','pptx']);
const MAX_TEXT_EXPORT = 24000;

export function extOf(name='') { return String(name).split('.').pop().toLowerCase(); }

// Copia un buffer a Proyectos/_tmp/ sin tocar el original (flujo «trabajar sobre una copia»).
export function copyFileForWork(buf, name) {
  const base = path.basename(name || 'file');
  const rel = path.join('_tmp', `${newId()}_${base}`);
  const dest = safeJoin(PROJECTS_ROOT, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
  return { copyPath: rel.split(path.sep).join('/'), abs: dest };
}
export function kindOf(name='', mime='') {
  const e = extOf(name); const m = String(mime||'').toLowerCase();
  if (IMG_EXT.has(e) || m.startsWith('image/')) return 'image';
  if (VID_EXT.has(e) || m.startsWith('video/')) return 'video';
  if (e === 'pdf' || m.includes('pdf')) return 'pdf';
  if (e === 'doc' || e === 'docx') return 'word';
  if (e === 'xls' || e === 'xlsx') return 'excel';
  if (e === 'ppt' || e === 'pptx') return 'powerpoint';
  if (['zip','rar','7z','apk'].includes(e)) return 'archive';
  if (TEXT_EXT.has(e) || m.startsWith('text/')) return 'text';
  return 'file';
}

function decodeText(buf) {
  // BOM/utf8 fallback latin1
  if (buf.length >= 3 && buf[0]===0xEF && buf[1]===0xBB && buf[2]===0xBF) return buf.slice(3).toString('utf8');
  const u8 = buf.toString('utf8');
  // if too many replacement chars, try latin1
  const bad = (u8.match(/\uFFFD/g)||[]).length;
  return bad > 8 ? buf.toString('latin1') : u8;
}

async function extractDocx(buf) {
  // Prefer python-docx for structure; fallback to zip xml
  try {
    const tmp = path.join(PROJECTS_ROOT, '_tmp_' + newId() + '.docx');
    fs.mkdirSync(PROJECTS_ROOT, { recursive: true });
    fs.writeFileSync(tmp, buf);
    const py = `import json,sys\nfrom docx import Document\nd=Document(sys.argv[1])\nparas=[p.text for p in d.paragraphs if p.text and p.text.strip()]\ntables=[]\nfor t in d.tables[:10]:\n rows=[]\n for r in t.rows[:20]: rows.append([c.text.strip() for c in r.cells[:12]])\n tables.append(rows)\nprint(json.dumps({'paragraphs':paras[:400],'tables':tables,'styles':[p.style.name for p in d.paragraphs[:120] if p.style]}))`;
    const out = execFileSync('python', ['-c', py, tmp], { encoding:'utf8', timeout:20000, windowsHide:true });
    try { fs.unlinkSync(tmp); } catch {}
    const j = JSON.parse(out.trim() || '{}');
    const text = (j.paragraphs||[]).join('\n');
    return { text, meta: { paragraphs: (j.paragraphs||[]).length, tables: (j.tables||[]).length, sampleStyles: [...new Set(j.styles||[])].slice(0,12), tablePreview: (j.tables||[]).slice(0,2) } };
  } catch {
    // fallback: read word/document.xml
    const zip = await JSZip.loadAsync(buf);
    const doc = await zip.file('word/document.xml')?.async('string') || '';
    const text = doc.replace(/<w:tab[^>]*\/>/g,'\t').replace(/<w:p[^>]*>/g,'\n').replace(/<[^>]+>/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/\s+\n/g,'\n').replace(/[ \t]+/g,' ').trim();
    return { text, meta: { fallback: 'zip-xml' } };
  }
}

async function extractPptx(buf) {
  try {
    const tmp = path.join(PROJECTS_ROOT, '_tmp_' + newId() + '.pptx');
    fs.mkdirSync(PROJECTS_ROOT, { recursive: true });
    fs.writeFileSync(tmp, buf);
    const py = `import json,sys\nfrom pptx import Presentation\np=Presentation(sys.argv[1])\nslides=[]\nfor i,s in enumerate(list(p.slides),1):\n texts=[]\n for sh in s.shapes:\n  if hasattr(sh,'text') and sh.text.strip(): texts.append(sh.text.strip())\n  if sh.has_table:\n   t=sh.table\n   rows=[]\n   for r in t.rows[:15]: rows.append([c.text.strip() for c in r.cells[:10]])\n   texts.append('TABLE: '+str(rows[:5]))\n slides.append({'n':i,'texts':texts[:40]})\nprint(json.dumps({'slides':slides}))`;
    const out = execFileSync('python', ['-c', py, tmp], { encoding:'utf8', timeout:20000, windowsHide:true });
    try { fs.unlinkSync(tmp); } catch {}
    const j = JSON.parse(out.trim() || '{}');
    const text = (j.slides||[]).map((s)=>`[Diapositiva ${s.n}]\n${(s.texts||[]).join('\n')}`).join('\n\n');
    return { text, meta: { slides: (j.slides||[]).length } };
  } catch {
    const zip = await JSZip.loadAsync(buf);
    const names = Object.keys(zip.files).filter((n)=>/^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a,b)=>Number(a.match(/\d+/)[0])-Number(b.match(/\d+/)[0]));
    let parts = [];
    for (const n of names.slice(0,120)) {
      const xml = await zip.file(n).async('string');
      const t = xml.replace(/<a:p[^>]*>/g,'\n').replace(/<[^>]+>/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/[ \t]+/g,' ').trim();
      parts.push(`[${n}] ${t}`);
    }
    return { text: parts.join('\n\n'), meta: { slides: names.length, fallback:'zip-xml' } };
  }
}

async function extractXlsx(buf) {
  const zip = await JSZip.loadAsync(buf);
  // shared strings
  let shared = [];
  const ss = zip.file('xl/sharedStrings.xml');
  if (ss) {
    const xml = await ss.async('string');
    shared = [...xml.matchAll(/<si>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>[\s\S]*?<\/si>/g)].map((m)=>m[1].replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').trim());
  }
  const wb = await zip.file('xl/workbook.xml')?.async('string') || '';
  const sheets = [...wb.matchAll(/name="([^"]+)"/g)].map((m)=>m[1]).slice(0,30);
  const sheetFiles = Object.keys(zip.files).filter((n)=>/^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a,b)=>Number(a.match(/\d+/)[0])-Number(b.match(/\d+/)[0]));
  let textParts = [];
  let previewRows = [];
  for (let i=0;i<sheetFiles.length;i++) {
    const name = sheets[i] || `Hoja${i+1}`;
    const xml = await zip.file(sheetFiles[i]).async('string');
    const rows = [...xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].slice(0,60);
    const parsed = rows.map((r) => {
      const cells = [];
      for (const cm of r[1].matchAll(/<c\b[^>]*>([\s\S]*?)<\/c>/g)) {
        const inner = cm[1];
        const attrs = cm[0];
        const t = (attrs.match(/t="([^"]*)"/) || [])[1] || '';
        let val = '';
        const vm = /<v>([\s\S]*?)<\/v>/.exec(inner);
        if (vm) val = vm[1];
        else { const im = /<t>([\s\S]*?)<\/t>/.exec(inner); if (im) val = im[1]; }
        val = String(val).replace(/<[^>]+>/g, '').trim();
        cells.push(t === 's' ? (shared[Number(val)] ?? val) : val);
      }
      return cells;
    });
    previewRows.push({ sheet: name, rows: parsed.slice(0,15) });
    const lines = parsed.map((r)=>r.join('\t')).filter((l)=>l.trim());
    textParts.push(`[Hoja: ${name}]\n${lines.slice(0,60).join('\n')}`);
  }
  return { text: textParts.join('\n\n'), meta: { sheets, sheetCount: sheetFiles.length, previewRows: previewRows.slice(0,2) } };
}

async function extractPdf(buf) {
  // Best-effort: extrae texto legible de streams PDF sin dependencias externas.
  const raw = buf.toString('latin1');
  const texts = [];
  // literal strings ( ... )
  for (const m of raw.matchAll(/\(([^\\\)]{2,200})\)/g)) {
    const t = m[1].replace(/\\n/g,'\n').replace(/\\r/g,' ').replace(/\\\(/g,'(').replace(/\\\)/g,')').trim();
    if (/[A-Za-zÀ-ÿ0-9]{3}/.test(t)) texts.push(t);
  }
  // hex strings <...>
  for (const m of raw.matchAll(/<([0-9A-Fa-f]{8,})>/g)) {
    try { const s = Buffer.from(m[1], 'hex').toString('latin1').replace(/[^\x20-\x7EÀ-ÿ\n\r\t]/g,' ').trim(); if (/[A-Za-zÀ-ÿ0-9]{3}/.test(s)) texts.push(s); } catch {}
  }
  const joined = [...new Set(texts)].join(' ').replace(/\s+/g,' ').trim();
  const pages = (raw.match(/\/Type\s*\/Page[^s]/g) || []).length || undefined;
  return { text: joined.slice(0, MAX_TEXT_EXPORT), meta: { pages, extraction: joined.length > 40 ? 'best-effort-basic' : 'limited-no-pdf-parser', note: joined.length > 40 ? 'Extracción básica sin parser PDF dedicado; puede omitir maquetación/tablas.' : 'No hay parser PDF dedicado instalado; no se pudo extraer texto fiable. Se recomienda DOCX/TXT o instalar un parser.' } };
}



async function extractZip(buf, name) {
  const zip = await JSZip.loadAsync(buf);
  const entries = Object.values(zip.files).slice(0, 200).map((f)=>({ name: f.name, dir: f.dir, size: f._data?.uncompressedSize || null }));
  // read small text/code files for preview
  let previews = [];
  for (const f of Object.values(zip.files).filter((f)=>!f.dir).slice(0, 30)) {
    const e = extOf(f.name);
    if (TEXT_EXT.has(e) || ['md','txt','json','js','ts','py','html','css','xml'].includes(e)) {
      try { const t = await f.async('string'); previews.push({ name: f.name, preview: t.slice(0, 1200) }); } catch {}
    }
    if (previews.length >= 12) break;
  }
  const text = previews.map((p)=>`### ${p.name}\n${p.preview}`).join('\n\n');
  return { text, meta: { entries: entries.slice(0,120), totalEntries: Object.keys(zip.files).length, previews: previews.map(p=>p.name), note: extOf(name)==='apk' ? 'APK analizado como archivo ZIP (manifest/recursos pueden ser binarios).' : undefined } };
}

export async function analyzeBuffer(buf, name, mime='') {
  const e = extOf(name);
  const kind = kindOf(name, mime);
  const base = { name, ext: e, kind, mime, bytes: buf.length, analyzedAt: nowISO() };
  try {
    if (kind === 'image') {
      // dimensions via python PIL
      try {
        const tmp = path.join(PROJECTS_ROOT, '_tmp_' + newId() + '.' + (e||'png'));
        fs.mkdirSync(PROJECTS_ROOT, { recursive: true }); fs.writeFileSync(tmp, buf);
        const py = `from PIL import Image; import json,sys\nim=Image.open(sys.argv[1])\nprint(json.dumps({'width':im.size[0],'height':im.size[1],'format':im.format,'mode':im.mode}))`;
        const out = execFileSync('python', ['-c', py, tmp], { encoding:'utf8', timeout:15000, windowsHide:true });
        try { fs.unlinkSync(tmp); } catch {}
        const j = JSON.parse(out.trim()||'{}');
        return { ...base, text: `[Imagen ${name}] ${j.width}x${j.height} ${j.format||e}`, meta: j, summary: `Imagen ${j.width}x${j.height} (${j.format||e})` };
      } catch {
        return { ...base, text: `[Imagen ${name}]`, meta: {}, summary: `Imagen ${name}` };
      }
    }
    if (kind === 'video') {
      return { ...base, text: `[Vídeo ${name}] ${buf.length} bytes`, meta: { note: 'Metadatos completos (duración/códec/resolución) requieren ffprobe; no se detectó en PATH. Se registró el archivo.' }, summary: `Vídeo ${name} (${(buf.length/1024/1024).toFixed(2)} MB)` };
    }
    if (kind === 'text' || TEXT_EXT.has(e)) {
      const text = decodeText(buf).slice(0, MAX_TEXT_EXPORT);
      return { ...base, text, meta: { lines: text.split(/\r?\n/).length }, summary: `Texto/código ${name} (${text.split(/\r?\n/).length} líneas)` };
    }
    if (kind === 'word' || e === 'docx') { const r = await extractDocx(buf); return { ...base, ...r, summary: `Word ${name}: ${(r.meta?.paragraphs ?? '?')} párrafos, ${(r.meta?.tables ?? 0)} tablas` }; }
    if (kind === 'powerpoint' || e === 'pptx') { const r = await extractPptx(buf); return { ...base, ...r, summary: `PowerPoint ${name}: ${(r.meta?.slides ?? '?')} diapositivas` }; }
    if (kind === 'excel' || e === 'xlsx') { const r = await extractXlsx(buf); return { ...base, ...r, summary: `Excel ${name}: ${(r.meta?.sheetCount ?? '?')} hojas (${(r.meta?.sheets||[]).join(', ')})` }; }
    if (kind === 'pdf') { const r = await extractPdf(buf); return { ...base, ...r, summary: `PDF ${name}: ${r.meta?.pages ? r.meta.pages+' páginas, ' : ''}${r.meta?.extraction || 'extracción limitada'}` }; }
    if (kind === 'archive' || ['zip','apk'].includes(e)) { const r = await extractZip(buf, name); return { ...base, ...r, summary: `Archivo ${name}: ${(r.meta?.totalEntries ?? 0)} entradas` }; }
    if (e === 'doc') return { ...base, text: '', meta: { supported: false, note: 'Formato .doc antiguo no parseado directamente. Convierte a .docx para análisis completo.' }, summary: `DOC ${name}: formato antiguo no analizado automáticamente` };
    if (e === 'rar' || e === '7z') return { ...base, text: '', meta: { supported: false, note: `Formato ${e} no extraído: no se encontró 7z/rar en PATH.` }, summary: `${e.toUpperCase()} ${name}: extracción no disponible (falta 7z/rar)` };
    // fallback: try text
    const text = decodeText(buf).slice(0, 8000);
    const printable = (text.match(/[\x20-\x7EÀ-ÿ\n\r\t]/g)||[]).length / Math.max(1,text.length);
    if (printable > 0.75) return { ...base, kind:'text', text, meta:{ heuristic:'text-like' }, summary:`Archivo ${name} (texto detectado)` };
    return { ...base, text:'', meta:{ supported:false, note:'Formato binario no analizado.' }, summary:`Archivo ${name}: formato binario sin analizador dedicado` };
  } catch (err) {
    return { ...base, text:'', meta:{ error: String(err?.message || err) }, summary:`Error analizando ${name}: ${String(err?.message||err)}` };
  }
}
