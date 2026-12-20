import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { speak, stopSpeaking } from './voice';
import AiriAvatar from './AiriAvatar';

type Msg = { role: string; content: string; source?: string; images?: string[]; coordination?: any; routing?: any; imageUrl?: string; downloads?: { label: string; url: string }[] };
type ModelPicker = { groups: { label: string; items: { id: string; name: string; enabled: boolean; info?: boolean }[] }[]; value: string; onChange: (v: string) => void };

/** Chat My_IA a la derecha (como en las capturas): Airi vertical + mensajes + mic/importar/editor. */
export default function ChatAiri({ sessionKind, welcome, voice, onTask, llmDetail, llmCandidates, onSelectProvider, onOpenEditor, onHideChat, resetOnMount = false, modelPicker }: {
  sessionKind: string; welcome: string; voice: string; onTask?: () => void;
  llmDetail?: any; llmCandidates?: any[]; onSelectProvider?: (name: string) => void; onOpenEditor?: () => void; onHideChat?: () => void;
  resetOnMount?: boolean; modelPicker?: ModelPicker;
}) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [pendingImgs, setPendingImgs] = useState<{ file: File; url: string }[]>([]);
  const welcomeText = sessionKind === 'build' ? 'Hola, soy Airi. Adjunta una imagen o describe un modelo 3D; solo confirmaré la generación cuando haya un motor IA compatible disponible.' : welcome;
  const [collapsed, setCollapsed] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceMode, setVoiceMode] = useState('');
  const [convId, setConvId] = useState<string>(() => resetOnMount ? '' : localStorage.getItem(`myia-conv-${sessionKind}`) || '');
  const msgsRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [activeTasks, setActiveTasks] = useState<any[]>([]);

  useEffect(() => { const el = msgsRef.current; if (el) el.scrollTop = el.scrollHeight; }, [msgs]); // solo la lista del chat, sin desplazar la ventana
  useEffect(() => {
    if (!busy) { setActiveTasks([]); return; }
    let alive = true;
    const poll = async () => {
      try {
        const all = await api.tasks();
        if (alive) setActiveTasks((all as any[]).filter((t) => t.sessionKind === sessionKind && ['running', 'queued'].includes(t.status)).slice(0, 5));
      } catch { /* el chat sigue mostrando su indicador */ }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 1200);
    return () => { alive = false; window.clearInterval(timer); };
  }, [busy, sessionKind]);

  // Sin remontar al cambiar de sesión: el cuerpo 3D de Airi se carga una sola vez
  // y permanece en el chat de las 4 sesiones; solo cambia la conversación activa.
  useEffect(() => {
    let alive = true;
    if (resetOnMount) {
      localStorage.removeItem(`myia-conv-${sessionKind}`);
      setConvId('');
      setMsgs([{ role: 'airi', content: welcomeText, source: 'bienvenida' }]);
      return () => { alive = false; };
    }
    const id = localStorage.getItem(`myia-conv-${sessionKind}`) || '';
    setConvId(id);
    (async () => {
      if (id) {
        try { const c = await api.conversation(id); if (alive && c?.messages?.length) { setMsgs(c.messages); return; } } catch { /* nueva */ }
      }
      if (alive) setMsgs([{ role: 'airi', content: welcomeText, source: 'bienvenida' }]);
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionKind, resetOnMount]);

  const sayWelcome = async () => {
    setSpeaking(true);
    try { const mode = await speak(welcomeText, voice, setVoiceMode); setVoiceMode(mode); } finally { setTimeout(() => setSpeaking(false), 2500); }
  };
  const speakLast = async () => {
    const last = [...msgs].reverse().find((m) => m.role !== 'user');
    if (!last) return;
    setSpeaking(true);
    try { const mode = await speak(last.content, voice, setVoiceMode); setVoiceMode(mode); } finally { setTimeout(() => setSpeaking(false), 2500); }
  };
  const clearChat = () => {
    setMsgs([{ role: 'airi', content: welcomeText, source: 'bienvenida' }]);
    setConvId(''); localStorage.removeItem(`myia-conv-${sessionKind}`);
  };
  const [showConvs, setShowConvs] = useState(false);
  const [convList, setConvList] = useState<any[]>([]);
  const loadConvs = async () => { try { const all = await api.conversations(); setConvList((all as any[]).filter((c) => String(c.sessionKind) === String(sessionKind))); } catch { /* noop */ } };
  const toggleConvs = () => { const v = !showConvs; setShowConvs(v); if (v) void loadConvs(); };
  const openConv = async (c: any) => {
    try {
      const full = await api.conversation(c.id);
      setConvId(c.id); localStorage.setItem(`myia-conv-${sessionKind}`, c.id);
      setMsgs((full.messages || []).map((m: any) => ({ role: m.role, content: m.content, source: m.source, coordination: m.coordination, routing: m.routing, imageUrl: m.imageUrl, downloads: m.downloads })));
      setShowConvs(false);
    } catch { /* noop */ }
  };
  const renameConv = async (c: any) => {
    const t = window.prompt('Nuevo nombre para esta conversación', c.title || '');
    if (!t || !t.trim()) return;
    try { await api.renameConversation(c.id, t.trim()); await loadConvs(); } catch { /* noop */ }
  };
  const deleteConv = async (c: any) => {
    if (!window.confirm(`¿Eliminar la conversación «${c.title || 'esta'}»? No se recuperará.`)) return;
    try { await api.deleteConversation(c.id); if (c.id === convId) clearChat(); await loadConvs(); } catch { /* noop */ }
  };

  const send = async () => {
    const text = input.trim();
    const imgs = pendingImgs;
    if (busy || (!text && !imgs.length)) return;
    setInput(''); setBusy(true);
    setMsgs((m) => [...m, { role: 'user', content: text || '(imágenes adjuntas)', images: imgs.length ? imgs.map((p) => p.url) : undefined }]);
    try {
      let extra: any = {};
      if (sessionKind === 'build') {
        try { const rr = JSON.parse(localStorage.getItem('myia-ref3d') || 'null'); if (rr?.path && !imgs.length) extra.imagePath = rr.path; } catch { /* noop */ }
        try { const bt = localStorage.getItem('myia-base3d'); if (bt) extra.baseTaskId = bt; } catch { /* noop */ }
        try { const pr = JSON.parse(localStorage.getItem('myia-3d-priority') || 'null'); if (pr) extra.priority = pr; } catch { /* noop */ }
      }
      if (imgs.length) {
        const up = await api.upload(imgs.map((p) => p.file), sessionKind === 'build' ? 'build3d' : 'chat-reference');
        const paths = (up.files || []).map((f: any) => f.stored).filter(Boolean);
        if (paths.length) { extra.imagePaths = paths; extra.imagePath = paths[0]; setPendingImgs([]); }
      }
      if (modelPicker?.value) extra.manualModel = modelPicker.value;
      if (!Object.keys(extra).length) extra = undefined;
      const r = await api.chat(text || (sessionKind === 'build' ? 'Convierte estas imágenes en un personaje 3D' : 'Revisa las imágenes adjuntas para esta sesión'), sessionKind, convId || undefined, extra);
      if (r.conversationId) { setConvId(r.conversationId); localStorage.setItem(`myia-conv-${sessionKind}`, r.conversationId); }
      if (sessionKind === 'build' && r.task?.type === 'generate-3d' && r.task.status === 'completed') {
        localStorage.setItem('myia-base3d', r.task.id);
        window.dispatchEvent(new CustomEvent('myia-build-model-ready', { detail: { taskId: r.task.id, task: r.task } }));
      }
      setMsgs((m) => [...m, { role: 'airi', content: r.reply, source: r.source, coordination: r.coordination, routing: r.routing, imageUrl: r.imageUrl, downloads: r.downloads }]);
      onTask?.();
    } catch (e: any) {
      setMsgs((m) => [...m, { role: 'airi', content: `Mi señor, el backend no responde (${e.message}). Inicie la API o el escritorio de MY_IA y reintento.`, source: 'error' }]);
    } finally { setBusy(false); }
  };

  // Reconstrucción 3D rápida de una imagen generada en el chat (va a la sesión 3D real).
  const reconstruct = async (url: string) => {
    if (busy) return;
    setBusy(true);
    setMsgs((m) => [...m, { role: 'user', content: '⬡ Reconstruir en 3D esta imagen' }]);
    try {
      const r = await api.chat('Reconstruye esta imagen en 3D con materiales PBR y esqueleto automático', 'build', undefined, { imageUrl: url });
      if (sessionKind === 'build' && r.task?.type === 'generate-3d' && r.task.status === 'completed') {
        localStorage.setItem('myia-base3d', r.task.id);
        window.dispatchEvent(new CustomEvent('myia-build-model-ready', { detail: { taskId: r.task.id, task: r.task } }));
      }
      setMsgs((m) => [...m, { role: 'airi', content: r.reply, source: r.source, routing: r.routing, downloads: r.downloads }]);
      onTask?.();
    } catch (e: any) {
      setMsgs((m) => [...m, { role: 'airi', content: `No pude reconstruir la imagen en 3D (${e.message}).`, source: 'error' }]);
    } finally { setBusy(false); }
  };

  const toggleMic = () => {
    const Rec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!Rec) { setMsgs((m) => [...m, { role: 'airi', content: 'Mi señor, este navegador no tiene reconocimiento de voz. Escríbame, o use Chrome/Edge para dictarme.', source: 'voz' }]); return; }
    if (listening) { setListening(false); return; }
    const rec = new Rec(); rec.lang = 'es-ES'; rec.interimResults = false;
    rec.onresult = (ev: any) => { const t = ev.results?.[0]?.[0]?.transcript || ''; if (t) setInput((v) => (v ? v + ' ' : '') + t); };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    try { rec.start(); setListening(true); } catch { setListening(false); }
  };

  const importFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const selected = Array.from(files);
    const imgs = selected.filter((f) => f.type.startsWith('image/'));
    if (imgs.length) setPendingImgs((p) => [...p, ...imgs.map((file) => ({ file, url: URL.createObjectURL(file) }))].slice(0, 4));
    const others = selected.filter((f) => !f.type.startsWith('image/'));
    if (!others.length) return;
    const names = others.map((f) => f.name).join(', ');
    setMsgs((m) => [...m, { role: 'user', content: `Archivo importado: ${names}` }]);
    try {
      const up = await api.upload(others);
      setMsgs((m) => [...m, { role: 'airi', content: `Recibido, mi señor: ${up.files.map((f: any) => f.name).join(', ')}. Quedan guardados en Proyectos y puedo trabajar sobre ellos desde la sesión activa.`, source: 'archivo' }]);
      onTask?.();
    } catch (e: any) {
      setMsgs((m) => [...m, { role: 'airi', content: `Mi señor, no pude guardar el archivo en el backend (${e.message}).`, source: 'error' }]);
    }
  };

  if (collapsed) {
    return (
      <section className="panel chat-collapsed" aria-label="Chat My_IA contraído" style={{ position: 'sticky', top: 76 }}>
        <button type="button" onClick={() => setCollapsed(false)} title="Mostrar el chat de Airi">💬 Chat My_IA</button>
      </section>
    );
  }
  return (
    <section className="panel" aria-label={`Chat My_IA · ${sessionKind}`} style={{ position: 'sticky', top: 76 }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
      onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); void importFiles(e.dataTransfer.files); } }}
      onPaste={(e) => { const files = Array.from(e.clipboardData.files); if (files.length) { e.preventDefault(); void importFiles(e.clipboardData.files); } }}>
      <div className="chat-head">
        <b>Chat My_IA</b>
        {llmCandidates && llmCandidates.length > 1 ? (
          <select className="modelsel" value={llmDetail?.provider || ''} onChange={(e) => onSelectProvider?.(e.target.value)} title="Proveedor LLM automático (se guarda en Ajustes del servidor)" aria-label="Modelo / proveedor LLM">
            {llmCandidates.map((c: any) => <option key={c.name} value={c.name}>Modelo: {c.label}</option>)}
          </select>
        ) : (
          <select className="modelsel" disabled title="Se activa al poner una clave en .env (OpenRouter, etc.)" aria-label="Modelo / proveedor LLM">
            <option>{llmDetail ? `Modelo: ${llmDetail.label}` : 'Modelo: Airi local'}</option>
          </select>
        )}
        <button type="button" className="iconbtn" title="Escuchar el último mensaje de Airi" onClick={() => void speakLast()}>🔊</button>
        <button type="button" className="iconbtn" title="Silencio" onClick={() => stopSpeaking()}>🔇</button>
        <button type="button" className="iconbtn" title="Limpiar conversación" onClick={clearChat}>🗑️</button>
        <button type="button" className="iconbtn" title="Esconder el chat (el botón ☰ de arriba lo vuelve a abrir)" onClick={() => { if (onHideChat) onHideChat(); else setCollapsed(true); }}>✕</button>
      </div>
      <div className="chat-body">
        <div className="airi-side">
          <AiriAvatar compact initial3d speaking={speaking || busy} listening={!busy && !speaking} mood={speaking ? 'talk' : 'idle'} />
          <span className="airi-badge">Airi ● {busy ? 'Generando' : speaking ? 'Hablando' : 'Activa'}</span>
          <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
            <button type="button" className="mini ghost" style={{ flex: 1 }} onClick={() => void sayWelcome()}>🔊 Bienvenida</button>
            <button type="button" className="mini ghost" title="Detener la voz" onClick={() => stopSpeaking()}>Silencio</button>
          </div>
        </div>
        <div className="chat-msgs" ref={msgsRef}>
          {msgs.map((m, i) => (
            <div key={i} className={`msg ${m.role === 'user' ? 'user' : 'airi'}`} style={{ maxWidth: '100%' }}>
              {m.images?.length ? <div className="msg-imgs">{m.images.map((src, j) => <img key={j} src={src} alt="Imagen de referencia adjunta" />)}</div> : null}
              {m.imageUrl ? <div className="msg-imgs"><img src={m.imageUrl} alt="Imagen generada" /></div> : null}
              {m.imageUrl ? <button type="button" className="mini" style={{ marginBottom: 4 }} onClick={() => void reconstruct(m.imageUrl!)}>⬡ Reconstruir en 3D</button> : null}
              {m.content}
              {m.downloads?.length ? <div className="msg-downloads">{m.downloads.map((d) => <a key={d.url} className="mini" href={d.url} download>{d.label}</a>)}</div> : null}
              {m.source ? <span className="src">{m.source === 'llm-provider' ? 'modelo conectado (.env)' : m.source === 'bienvenida' ? 'mensaje editable en Ajustes' : m.source}</span> : null}
              {m.routing?.label ? <span className="src">🧭 {m.routing.label}</span> : null}
              {m.coordination ? <div className="chat-coordination" aria-label="Plan de colaboración">
                <b>Coordinación de esta sesión</b>
                <span>Coordinador: {m.coordination.coordinator?.name || 'Airi local'}</span>
                {m.coordination.specialists?.map((s: any) => <span key={s.id}>{s.role}: {s.model} — {s.status === 'available' ? `disponible${s.provider ? ` (${s.provider})` : ''}` : s.status === 'disabled' ? 'desactivado' : 'requiere proveedor/runtime'}</span>)}
                {m.coordination.localTools?.map((t: any) => <span key={t.id}>{t.role} — {t.status === 'available' ? 'disponible' : 'no disponible'}</span>)}
                {m.coordination.hasImages && <span>Referencia visual recibida.</span>}
              </div> : null}
            </div>
          ))}
          {busy ? <div className="msg airi typing" aria-label="Airi está pensando"><i /><i /><i />
            {activeTasks.length ? <div className="chat-progress">{activeTasks.map((t) => <span key={t.id}>{t.agent || t.type} — {t.status}: {t.result || t.prompt || ''}</span>)}</div> : <span className="chat-progress">Airi está coordinando la solicitud…</span>}
          </div> : null}
          </div>
      </div>
      {pendingImgs.length ? (
        <div className="attach-row" aria-label="Imágenes adjuntas listas para enviar">
          {pendingImgs.map((p, i) => (
            <span key={i} className="attach-thumb">
              <img src={p.url} alt="Vista previa de referencia" />
              <button type="button" onClick={() => { URL.revokeObjectURL(p.url); setPendingImgs((cur) => cur.filter((_, j) => j !== i)); }} aria-label="Quitar imagen adjunta">✕</button>
            </span>
          ))}
        </div>
      ) : null}
      {showConvs ? (
        <div className="conv-list" aria-label="Conversaciones de esta sesión">
          <button type="button" onClick={() => { clearChat(); setShowConvs(false); }}>＋ Nuevo chat</button>
          {convList.length === 0 ? <p className="hint" style={{ margin: 2 }}>Sin conversaciones guardadas en esta sesión todavía.</p> : convList.map((c: any) => (
            <div key={c.id} className="conv-item">
              <button type="button" className="ghost grow" onClick={() => void openConv(c)} title="Abrir conversación">{c.title || 'Conversación'} <small>· {c.count || 0} mensajes</small></button>
              <button type="button" className="ghost" onClick={() => void renameConv(c)} title="Renombrar" aria-label="Renombrar conversación">✎</button>
              <button type="button" className="ghost" onClick={() => void deleteConv(c)} title="Eliminar conversación" aria-label="Eliminar conversación">🗑</button>
            </div>
          ))}
        </div>
      ) : null}
      {voiceMode ? <div className="hint">Voz: {voiceMode}</div> : null}
      <div className="chat-tools">
        <button type="button" className={`mini ${listening ? '' : 'ghost'}`} onClick={toggleMic} title="Dictar por voz (Chrome/Edge)">{listening ? '🎙️ Escuchando…' : '🎙️'}</button>
        <button type="button" className="mini" onClick={() => fileRef.current?.click()}>⬆ Importar</button>
        <input ref={fileRef} type="file" multiple hidden onChange={(e) => { void importFiles(e.target.files); e.target.value = ''; }} />
        <button type="button" className="mini ghost" onClick={() => fileRef.current?.click()} title="Importar imagen/archivo">📷</button>
        <button type="button" className={`mini ${showConvs ? '' : 'ghost'}`} onClick={toggleConvs} title="Conversaciones de esta sesión (nueva, cambiar, renombrar, eliminar)">🗂 Chats</button>
      </div>
      {modelPicker ? (
        <div className="row" style={{ marginBottom: 6 }}>
          <select className="modelsel" style={{ flex: 1 }} value={modelPicker.value} onChange={(e) => modelPicker.onChange(e.target.value)} aria-label="Modelo para este mensaje" title="Auto: decide el coordinador Nemotron · Manual: el mensaje va directo al modelo elegido">
            <option value="">🧭 Auto · Nemotron</option>
            {modelPicker.groups.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.items.map((it) => <option key={it.id} value={it.id} disabled={it.info}>{it.enabled ? '🟢' : '⚪'} {it.name}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
      ) : null}
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void send(); }} placeholder="Escribe un mensaje o comando…" aria-label="Mensaje para Airi" />
        <button type="button" className="sendbtn" onClick={() => void send()} disabled={busy || (!input.trim() && !pendingImgs.length)} aria-label="Enviar">➤ ENVIAR</button>
      </div>
    </section>
  );
}
