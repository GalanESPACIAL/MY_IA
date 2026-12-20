import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { speak } from './voice';

type Msg = { role: string; content: string; source?: string; images?: string[]; routing?: any; coordination?: any; imageUrl?: string; downloads?: { label: string; url: string }[] };

/** Sesión «Chat» rediseñada estilo Qwen (sidebar + compositor central) con la identidad verde neón de MY_IA. */
export default function ChatHome({ welcome, voice, onTask, onOpenSession, onOpenSettings, llmDetail, llmCandidates, onSelectProvider }: {
  welcome: string; voice: string; onTask?: () => void;
  onOpenSession: (id: string) => void; onOpenSettings: () => void;
  llmDetail?: any; llmCandidates?: any[]; onSelectProvider?: (name: string) => void;
}) {
  const [convs, setConvs] = useState<any[]>([]);
  const [convId, setConvId] = useState(() => localStorage.getItem('myia-conv-chat') || '');
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [listening, setListening] = useState(false);
  const [pendingImgs, setPendingImgs] = useState<{ file: File; url: string }[]>([]);
  const [creations, setCreations] = useState<any[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const msgsRef = useRef<HTMLDivElement>(null);

  const loadConvs = async () => {
    try { const all = await api.conversations(); setConvs((all as any[]).filter((c) => String(c.sessionKind) === 'chat')); } catch { /* noop */ }
  };
  useEffect(() => {
    void loadConvs();
    void (async () => {
      try { setProjects((await api.projects()) as any[]); } catch { /* noop */ }
      try { setCreations(((await api.tasks('?type=generate-3d&status=completed&limit=6')) as any[])); } catch { /* noop */ }
    })();
    if (convId) {
      void (async () => {
        try {
          const full = await api.conversation(convId);
          setMsgs((full.messages || []).map((m: any) => ({ role: m.role, content: m.content, source: m.source, routing: m.routing, coordination: m.coordination, imageUrl: m.imageUrl, downloads: m.downloads })));
        } catch { /* conversación inexistente */ }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { msgsRef.current?.scrollTo({ top: msgsRef.current.scrollHeight }); }, [msgs, busy]);

  const newChat = () => {
    setMsgs([]); setConvId(''); localStorage.removeItem('myia-conv-chat');
    setPendingImgs((p) => { p.forEach((x) => URL.revokeObjectURL(x.url)); return []; });
  };
  const openConv = async (c: any) => {
    try {
      const full = await api.conversation(c.id);
      setConvId(c.id); localStorage.setItem('myia-conv-chat', c.id);
      setMsgs((full.messages || []).map((m: any) => ({ role: m.role, content: m.content, source: m.source, routing: m.routing, coordination: m.coordination, imageUrl: m.imageUrl, downloads: m.downloads })));
    } catch { /* noop */ }
  };
  const deleteCurrent = async () => {
    if (!convId) { newChat(); return; }
    if (!window.confirm('¿Eliminar esta conversación? No se recuperará.')) return;
    try { await api.deleteConversation(convId); newChat(); void loadConvs(); } catch (e: any) { window.alert('No se pudo eliminar: ' + e.message); }
  };
  const renameConv = async (c: any) => {
    const t = window.prompt('Nuevo nombre para esta conversación', c.title || '');
    if (!t || !t.trim()) return;
    try { await api.renameConversation(c.id, t.trim()); void loadConvs(); } catch { /* noop */ }
  };
  const deleteConv = async (c: any) => {
    if (!window.confirm(`¿Eliminar la conversación «${c.title || 'esta'}»? No se recuperará.`)) return;
    try { await api.deleteConversation(c.id); if (c.id === convId) newChat(); void loadConvs(); } catch { /* noop */ }
  };
  const createProject = async () => {
    const name = window.prompt('Nombre del nuevo proyecto', 'Proyecto MY_IA');
    if (!name || !name.trim()) return;
    try { await api.createProject({ name: name.trim(), kind: 'chat', sessionKind: 'chat' }); setProjects((await api.projects()) as any[]); }
    catch (e: any) { window.alert('No se pudo crear el proyecto: ' + e.message); }
  };
  const deleteProject = async (p: any) => {
    if (!window.confirm(`¿Eliminar el proyecto «${p.name}»? Su carpeta de archivos no se borra.`)) return;
    try { await api.deleteProject(p.id); setProjects((await api.projects()) as any[]); } catch { /* noop */ }
  };

  const importFiles = (files: FileList | null) => {
    if (!files?.length) return;
    const imgs = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (imgs.length) setPendingImgs((p) => [...p, ...imgs.map((file) => ({ file, url: URL.createObjectURL(file) }))].slice(0, 4));
  };
  const toggleMic = () => {
    const Rec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!Rec) { setMsgs((m) => [...m, { role: 'airi', content: 'Este navegador no tiene reconocimiento de voz; escribe o usa Chrome/Edge.', source: 'voz' }]); return; }
    if (listening) { setListening(false); return; }
    const rec = new Rec(); rec.lang = 'es-ES'; rec.interimResults = false;
    rec.onresult = (ev: any) => { const t = ev.results?.[0]?.[0]?.transcript || ''; if (t) setInput((v) => (v ? v + ' ' : '') + t); };
    rec.onend = () => setListening(false); rec.onerror = () => setListening(false);
    try { rec.start(); setListening(true); } catch { setListening(false); }
  };
  const speakMsg = async (m: Msg) => { try { await speak(m.content, voice); } catch { /* noop */ } };

  const send = async () => {
    const text = input.trim();
    if (busy || (!text && !pendingImgs.length)) return;
    setInput(''); setBusy(true);
    setMsgs((m) => [...m, { role: 'user', content: text || '(imágenes adjuntas)', images: pendingImgs.map((p) => p.url) }]);
    try {
      let extra: any = {};
      if (pendingImgs.length) {
        const up = await api.upload(pendingImgs.map((p) => p.file), 'chat-reference');
        const paths = (up.files || []).map((f: any) => f.stored).filter(Boolean);
        if (paths.length) { extra.imagePaths = paths; extra.imagePath = paths[0]; setPendingImgs([]); }
      }
      const r = await api.chat(text || 'Revisa las imágenes adjuntas', 'chat', convId || undefined, Object.keys(extra).length ? extra : undefined);
      if (r.conversationId) { setConvId(r.conversationId); localStorage.setItem('myia-conv-chat', r.conversationId); }
      setMsgs((m) => [...m, { role: 'airi', content: r.reply, source: r.source, routing: r.routing, coordination: r.coordination, imageUrl: r.imageUrl, downloads: r.downloads }]);
      onTask?.(); void loadConvs();
    } catch (e: any) {
      setMsgs((m) => [...m, { role: 'airi', content: `El backend no responde (${e.message}). Inicia la API o el escritorio de MY_IA y reintento.`, source: 'error' }]);
    } finally { setBusy(false); }
  };

  const filtered = convs.filter((c) => !search || String(c.title || '').toLowerCase().includes(search.toLowerCase()));
  const bucket = (c: any) => {
    const days = (Date.now() - new Date(c.updatedAt || c.createdAt || 0).getTime()) / 86400000;
    return days < 1 ? 'Hoy' : days < 7 ? 'Últimos 7 días' : days < 30 ? 'Últimos 30 días' : 'Anteriores';
  };
  const buckets: [string, any[]][] = ['Hoy', 'Últimos 7 días', 'Últimos 30 días', 'Anteriores']
    .map((label) => [label, filtered.filter((c) => bucket(c) === label)] as [string, any[]])
    .filter(([, items]) => items.length);

  return (
    <div className="qwen-shell">
      <aside className="qwen-side" aria-label="Barra lateral del chat">
        <button type="button" className="qwen-new" onClick={newChat}>＋ Nuevo Chat</button>
        <label className="qwen-search"><span aria-hidden="true">🔍</span>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar chats" aria-label="Buscar chats" />
        </label>
        {creations.length ? (<>
          <div className="qwen-label">Mi creación</div>
          <div className="qwen-thumbs">
            {creations.slice(0, 4).map((t: any) => (
              <button key={t.id} type="button" className="qwen-thumb" title={String(t.result?.name || t.prompt || '')} onClick={() => onOpenSession('build')}>
                <span className="qwen-thumb-icon">⬡</span>
                <span>{String(t.result?.name || t.prompt || 'Modelo').slice(0, 20)}</span>
              </button>
            ))}
          </div>
        </>) : null}
        <div className="qwen-links">
          <button type="button" className="qwen-link" onClick={() => window.open('https://galanespacial.github.io/MY_IA/Docs/My_IA_preview.html', '_blank', 'noopener')}>▦ Comunidad</button>
          <button type="button" className="qwen-link" onClick={() => onOpenSession('inject')}>⌨ Coder</button>
          <button type="button" className="qwen-link" onClick={() => onOpenSession('build')}>✦ Crear</button>
        </div>
        <details className="qwen-proj" open>
          <summary>Proyectos</summary>
          <button type="button" className="qwen-link" onClick={() => void createProject()}>＋ Nuevo Proyecto</button>
          {projects.slice(0, 8).map((p: any) => (
            <div key={p.id} className="qwen-conv">
              <button type="button" className="qwen-link grow" onClick={() => onOpenSession('app3d')} title="Abrir la gestión de proyectos en APP 3D">{p.name}</button>
              <button type="button" className="qwen-mini" onClick={() => void deleteProject(p)} title="Eliminar proyecto" aria-label="Eliminar proyecto">🗑</button>
            </div>
          ))}
        </details>
        <div className="qwen-convs">
          <div className="qwen-label">Todas las conversaciones</div>
          {buckets.length === 0 ? <p className="qwen-empty">Sin conversaciones guardadas todavía.</p> : buckets.map(([label, items]) => (
            <div key={label}>
              <div className="qwen-sub">{label}</div>
              {items.map((c: any) => (
                <div key={c.id} className={`qwen-conv${c.id === convId ? ' on' : ''}`}>
                  <button type="button" className="qwen-link grow" onClick={() => void openConv(c)} title={c.title || 'Conversación'}>{c.title || 'Conversación'} <small>· {c.count || 0}</small></button>
                  <button type="button" className="qwen-mini" onClick={() => void renameConv(c)} title="Renombrar" aria-label="Renombrar">✎</button>
                  <button type="button" className="qwen-mini" onClick={() => void deleteConv(c)} title="Eliminar" aria-label="Eliminar">🗑</button>
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className="qwen-user">
          <span className="qwen-avatar">A</span>
          <div className="grow"><b>Airi</b><small>Tu asistente · Local</small></div>
          <button type="button" className="qwen-mini" onClick={onOpenSettings} title="Ajustes" aria-label="Ajustes">⚙</button>
        </div>
      </aside>

      <main className="qwen-main">
        {msgs.length > 0 || convId ? (
          <div className="qwen-chatbar">
            <span className="qwen-chat-title" title="Conversación abierta">{convs.find((c) => c.id === convId)?.title || 'Chat actual'}</span>
            <button type="button" className="qwen-mini" onClick={() => void deleteCurrent()} title="Eliminar esta conversación" aria-label="Eliminar esta conversación">🗑 Eliminar chat</button>
            <button type="button" className="qwen-mini" onClick={newChat} title="Empezar un chat nuevo" aria-label="Nuevo chat">＋ Nuevo</button>
          </div>
        ) : null}
        {msgs.length === 0 ? (
          <div className="qwen-hero">
            <h1>¿En qué puedo ayudarte?</h1>
            <p className="hint" style={{ maxWidth: 520, textAlign: 'center' }}>{welcome}</p>
          </div>
        ) : (
          <div className="qwen-msgs" ref={msgsRef}>
            {msgs.map((m, i) => (
              <div key={i} className={`qwen-msg ${m.role === 'user' ? 'user' : 'airi'}`}>
                <div className="qwen-msg-head"><b>{m.role === 'user' ? 'Tú' : 'Airi'}</b>
                  {m.role !== 'user' ? <button type="button" className="qwen-mini" onClick={() => void speakMsg(m)} title="Escuchar este mensaje" aria-label="Escuchar este mensaje">🔊</button> : null}
                  {m.source ? <span className="qwen-src">{m.source === 'llm-provider' ? 'modelo conectado' : m.source}</span> : null}
                  {m.routing?.label ? <span className="qwen-src">🧭 {m.routing.label}</span> : null}
                </div>
                {m.images?.length ? <div className="msg-imgs">{m.images.map((src, j) => <img key={j} src={src} alt="Referencia adjunta" />)}</div> : null}
                {m.imageUrl ? <div className="msg-imgs"><img src={m.imageUrl} alt="Imagen generada" /></div> : null}
                <div className="qwen-text">{m.content}</div>
                {m.downloads?.length ? <div className="msg-downloads">{m.downloads.map((d) => <a key={d.url} className="mini" href={d.url} download>{d.label}</a>)}</div> : null}
                {m.coordination ? (
                  <details className="qwen-coord">
                    <summary>Coordinación · {m.coordination.coordinator?.name || 'Airi local'}</summary>
                    {m.coordination.specialists?.map((s: any) => <span key={s.id}>{s.role}: {s.model} — {s.status === 'available' ? 'disponible' : s.status === 'disabled' ? 'desactivado' : 'requiere proveedor/runtime'}</span>)}
                    {m.coordination.localTools?.map((t: any) => <span key={t.id}>{t.role} — {t.status === 'available' ? 'disponible' : 'no disponible'}</span>)}
                  </details>
                ) : null}
              </div>
            ))}
            {busy ? <div className="qwen-msg airi"><div className="qwen-text">Airi está pensando<i className="qwen-dots">…</i></div></div> : null}
          </div>
        )}

        {pendingImgs.length ? (
          <div className="attach-row" aria-label="Imágenes adjuntas listas para enviar">
            {pendingImgs.map((p, i) => (
              <span key={i} className="attach-thumb">
                <img src={p.url} alt="Vista previa" />
                <button type="button" onClick={() => { URL.revokeObjectURL(p.url); setPendingImgs((cur) => cur.filter((_, j) => j !== i)); }} aria-label="Quitar imagen">✕</button>
              </span>
            ))}
          </div>
        ) : null}

        <div className="qwen-composer">
          <button type="button" className="qwen-round" onClick={() => fileRef.current?.click()} title="Adjuntar imagen" aria-label="Adjuntar imagen">＋</button>
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { importFiles(e.target.files); e.target.value = ''; }} />
          <input className="qwen-input" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void send(); }} placeholder="Preguntar a Airi" aria-label="Mensaje para Airi" />
          {llmCandidates && llmCandidates.length > 1 ? (
            <select className="qwen-auto" value={llmDetail?.provider || ''} onChange={(e) => onSelectProvider?.(e.target.value)} title="Proveedor LLM (se guarda en Ajustes del servidor)" aria-label="Modelo / proveedor LLM">
              {llmCandidates.map((c: any) => <option key={c.name} value={c.name}>{c.label}</option>)}
            </select>
          ) : <span className="qwen-auto" title="Nemotron decide la ruta; sin proveedor LLM configurado Airi responde en local">Automático</span>}
          <button type="button" className={`qwen-round${listening ? ' on' : ''}`} onClick={toggleMic} title="Dictar por voz" aria-label="Dictar por voz">{listening ? '🎙' : '🎤'}</button>
          <button type="button" className="qwen-send" onClick={() => void send()} disabled={busy || (!input.trim() && !pendingImgs.length)} aria-label="Enviar">➤</button>
        </div>
        <div className="qwen-suggests">
          {['Crea un modelo 3D de un perro rapeando', 'Empaqueta un mod Minecraft de un dragón de hielo', 'Escribe un script en bpy para animar un rig', '¿Qué modelos tengo activos?'].map((s) => (
            <button key={s} type="button" className="qwen-chip" onClick={() => setInput(s)}>{s}</button>
          ))}
        </div>
      </main>
    </div>
  );
}
