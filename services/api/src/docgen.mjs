import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import JSZip from 'jszip';
import { PROJECTS_ROOT, newId } from './lib.mjs';

const PY_TIMEOUT = 30000;

function runPython(script, args) {
  return execFileSync('python', ['-c', script, ...args], { encoding: 'utf8', timeout: PY_TIMEOUT, windowsHide: true });
}

function pythonModuleAvailable(mod) {
  try {
    execFileSync('python', ['-c', `import ${mod}`], { timeout: 8000, windowsHide: true });
    return true;
  } catch { return false; }
}

function tmpWorkDir() {
  const dir = path.join(PROJECTS_ROOT, `_tmp_docgen_${newId()}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function writeSpec(spec, dir) {
  const p = path.join(dir, `spec_${newId()}.json`);
  fs.writeFileSync(p, JSON.stringify(spec));
  return p;
}

const escXml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const PY_DOCX = `import json,sys
from docx import Document
spec=json.load(open(sys.argv[1]))
d=Document()
for h in spec.get('headings',[]):
    d.add_heading(str(h.get('text','')), level=int(h.get('level',1)))
for p in spec.get('paragraphs',[]):
    d.add_paragraph(str(p))
for t in spec.get('tables',[]):
    rows=t.get('rows',[])
    table=d.add_table(rows=len(rows), cols=len(rows[0]) if rows else 0)
    for i,row in enumerate(rows):
        for j,val in enumerate(row):
            table.cell(i,j).text=str(val)
d.save(sys.argv[2])`;

const PY_PPTX = `import json,sys
from pptx import Presentation
spec=json.load(open(sys.argv[1]))
prs=Presentation()
for s in spec.get('slides',[]):
    layout=prs.slide_layouts[5] if s.get('title') else prs.slide_layouts[6]
    slide=prs.slides.add_slide(layout)
    if s.get('title') and slide.shapes.title is not None:
        slide.shapes.title.text=str(s['title'])
    for t in s.get('texts',[]):
        tb=slide.shapes.add_textbox(0,0,9144000,914400)
        tb.text_frame.text=str(t)
prs.save(sys.argv[2])`;

export function buildXlsxBuffer(sheets) {
  // sheets: [{ name: 'Hoja1', rows: [[...],[...]] }] -> .xlsx mínimo válido (JSZip)
  const shared = [];
  const index = new Map();
  const getIdx = (v) => {
    const k = String(v);
    if (!index.has(k)) { index.set(k, shared.length); shared.push(k); }
    return index.get(k);
  };
  const sheetDefs = [];
  (sheets || []).forEach((sh, i) => {
    const name = String(sh.name || `Hoja${i + 1}`).replace(/[^A-Za-z0-9_]/g, '_');
    let rowsXml = '';
    (sh.rows || []).forEach((row, ri) => {
      let cells = '';
      row.forEach((val, ci) => {
        const col = String.fromCharCode(65 + ci);
        const ref = `${col}${ri + 1}`;
        cells += `<c r="${ref}" t="s"><v>${getIdx(val)}</v></c>`;
      });
      if (cells) rowsXml += `<row r="${ri + 1}">${cells}</row>`;
    });
    const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml}</sheetData></worksheet>`;
    sheetDefs.push({ name, file: `sheet${i + 1}.xml`, xml });
  });
  const sstXml = shared.map((s) => `<si><t>${escXml(s)}</t></si>`).join('');
  const zip = new JSZip();
  const overrides = [`<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`]
    .concat(sheetDefs.map((s) => `<Override PartName="/xl/worksheets/${s.file}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`))
    .concat(shared.length ? [`<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>`] : []);
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrides.join('')}</Types>`);
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  const sheetRels = sheetDefs.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/${s.file}"/>`).join('');
  const wbRels = `${sheetRels}${shared.length ? `<Relationship Id="rId${sheetDefs.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>` : ''}`;
  zip.file('xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wbRels}</Relationships>`);
  const sheetTags = sheetDefs.map((s, i) => `<sheet name="${escXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('');
  zip.file('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetTags}</sheets></workbook>`);
  zip.file('xl/sharedStrings.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${shared.length}" uniqueCount="${shared.length}">${sstXml}</sst>`);
  sheetDefs.forEach((s) => zip.file(`xl/worksheets/${s.file}`, s.xml));
  return zip.generateAsync({ type: 'nodebuffer' });
}

function buildMarkdown(spec) {
  const parts = [];
  for (const h of spec.headings || []) {
    const level = Math.max(1, Math.min(6, Number(h.level) || 1));
    parts.push(`${'#'.repeat(level)} ${h.text}`);
  }
  for (const p of spec.paragraphs || []) parts.push(String(p));
  return parts.join('\n\n') + '\n';
}

function buildCsv(spec) {
  const rows = spec.rows || (spec.sheets && spec.sheets[0] && spec.sheets[0].rows) || [];
  return rows.map((r) => r.map((c) => {
    const s = String(c ?? '');
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join(',')).join('\n') + '\n';
}

function buildHtml(spec) {
  const paras = (spec.paragraphs || []).map((p) => `<p>${escXml(String(p))}</p>`).join('\n');
  return `<!doctype html>\n<html><head><meta charset="utf-8"><title>${escXml(String(spec.title || 'Documento'))}</title></head>\n<body><h1>${escXml(String(spec.title || 'Documento'))}</h1>${paras}</body></html>\n`;
}

export async function createDocument(spec) {
  const kind = String(spec.kind || '').toLowerCase();
  const extFor = { md: 'md', txt: 'txt', csv: 'csv', html: 'html', docx: 'docx', pptx: 'pptx', xlsx: 'xlsx' };
  if (!extFor[kind]) throw new Error(`kind no soportado: ${kind}`);
  const name = String(spec.name || `${kind}-${newId()}.${extFor[kind]}`);
  const dir = spec.dir || path.join(PROJECTS_ROOT, 'general');
  fs.mkdirSync(dir, { recursive: true });
  let buf;
  if (kind === 'md') buf = Buffer.from(buildMarkdown(spec));
  else if (kind === 'txt') buf = Buffer.from(String(spec.text || ''));
  else if (kind === 'csv') buf = Buffer.from(buildCsv(spec));
  else if (kind === 'html') buf = Buffer.from(buildHtml(spec));
  else if (kind === 'xlsx') buf = await buildXlsxBuffer(spec.sheets || []);
  else if (kind === 'docx' || kind === 'pptx') {
    if (kind === 'docx' && !pythonModuleAvailable('docx')) throw new Error('python-docx no está disponible (pip install python-docx) para crear .docx');
    if (kind === 'pptx' && !pythonModuleAvailable('pptx')) throw new Error('python-pptx no está disponible (pip install python-pptx) para crear .pptx');
    const tmp = tmpWorkDir();
    try {
      const specPath = writeSpec(spec, tmp);
      const outPath = path.join(tmp, name);
      runPython(kind === 'docx' ? PY_DOCX : PY_PPTX, [specPath, outPath]);
      buf = fs.readFileSync(outPath);
    } finally {
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* noop */ }
    }
  }
  const abs = path.join(dir, name);
  fs.writeFileSync(abs, buf);
  const rel = path.relative(PROJECTS_ROOT, abs).split(path.sep).join('/');
  return { name, kind, path: rel, abs };
}
