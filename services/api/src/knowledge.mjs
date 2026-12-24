import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, PROJECTS_ROOT, nowISO, newId, safeJoin } from './lib.mjs';

const FILE = 'knowledge.json';
const MAX_ITEMS = 400;
const MAX_TEXT = 24000;

function load() {
  try { const j = JSON.parse(fs.readFileSync(path.join(DATA_DIR, FILE), 'utf8')); return Array.isArray(j) ? j : []; } catch { return []; }
}
function save(items) { fs.writeFileSync(path.join(DATA_DIR, FILE), JSON.stringify(items.slice(0, MAX_ITEMS), null, 2)); }
function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
function keywords(s) { return [...new Set(norm(s).split(/[^a-z0-9_\-\.]+/i).filter((w) => w.length >= 3))].slice(0, 80); }

export function listKnowledge({ projectId, kind, q, limit = 50 } = {}) {
  let items = load();
  if (projectId) items = items.filter((x) => x.projectId === projectId);
  if (kind) items = items.filter((x) => x.kind === kind);
  if (q) { const nq = norm(q); items = items.filter((x) => norm(x.title + ' ' + x.summary + ' ' + (x.tags||[]).join(' ')).includes(nq)); }
  return items.slice(0, limit).map(({ text, ...rest }) => ({ ...rest, textPreview: String(text||'').slice(0, 280) }));
}
export function getKnowledge(id) { return load().find((x) => x.id === id) || null; }

export function upsertKnowledge(entry) {
  const items = load();
  const now = nowISO();
  const rec = {
    id: entry.id || newId(),
    kind: String(entry.kind || 'document'), // document|conversation|project|code|image|video|note
    projectId: String(entry.projectId || 'general'),
    conversationId: entry.conversationId ? String(entry.conversationId) : '',
    title: String(entry.title || 'Sin título').slice(0, 160),
    sourcePath: entry.sourcePath ? String(entry.sourcePath) : '',
    sourceName: entry.sourceName ? String(entry.sourceName) : '',
    mime: entry.mime ? String(entry.mime) : '',
    summary: String(entry.summary || '').slice(0, 2000),
    text: String(entry.text || '').slice(0, MAX_TEXT),
    tags: [...new Set([...(entry.tags || []), ...keywords(entry.title + ' ' + entry.sourceName)].slice(0, 40))],
    meta: entry.meta && typeof entry.meta === 'object' ? entry.meta : {},
    createdAt: entry.createdAt || now,
    updatedAt: now,
  };
  const idx = items.findIndex((x) => x.id === rec.id);
  if (idx >= 0) items[idx] = { ...items[idx], ...rec, createdAt: items[idx].createdAt || rec.createdAt }; else items.unshift(rec);
  save(items);
  return rec;
}

export function deleteKnowledge(id) {
  const sid = String(id || '');
  const items = load();
  const next = items.filter((x) => x.id !== sid);
  save(next);
  return { ok: true, deleted: items.length - next.length };
}
export function clearKnowledge({ projectId } = {}) {
  const items = load();
  const next = projectId ? items.filter((x) => x.projectId !== projectId) : [];
  save(next);
  return { ok: true, deleted: items.length - next.length };
}

function score(item, qTokens) {
  const hay = norm([item.title, item.sourceName, item.summary, (item.tags||[]).join(' '), String(item.text||'').slice(0, 4000)].join(' '));
  let s = 0;
  for (const t of qTokens) { if (!t) continue; if (hay.includes(t)) s += 1; if (norm(item.title).includes(t)) s += 2; }
  // recency small boost
  const ageDays = (Date.now() - Date.parse(item.updatedAt || item.createdAt || 0)) / 86400000;
  if (Number.isFinite(ageDays)) s += Math.max(0, 0.3 - ageDays/200);
  return s;
}

export function retrieveKnowledge(query, { projectId, limit = 5 } = {}) {
  const qTokens = keywords(query).slice(0, 12);
  if (!qTokens.length) return [];
  let items = load();
  if (projectId) items = items.filter((x) => x.projectId === projectId || x.projectId === 'general');
  return items
    .map((x) => ({ item: x, score: score(x, qTokens) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ item, score: s }) => ({ id: item.id, kind: item.kind, projectId: item.projectId, title: item.title, sourceName: item.sourceName, summary: item.summary, text: String(item.text||'').slice(0, 1500), score: Number(s.toFixed(2)), updatedAt: item.updatedAt }));
}

export function knowledgeContextForPrompt(query, { projectId } = {}) {
  const hits = retrieveKnowledge(query, { projectId, limit: 4 });
  if (!hits.length) return { hits: [], context: '' };
  const context = hits.map((h, i) => `[K${i+1}] (${h.kind}${h.projectId ? '/' + h.projectId : ''}) ${h.title}${h.sourceName ? ' - ' + h.sourceName : ''}\n${h.summary || h.text.slice(0, 500)}`).join('\n\n');
  return { hits, context: `Conocimiento recuperado de la memoria local (úsalo solo si es relevante; si falta evidencia, dilo):\n${context}` };
}
