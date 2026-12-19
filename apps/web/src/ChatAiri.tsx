import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { speak, stopSpeaking } from './voice';
import AiriAvatar from './AiriAvatar';

type Msg = { role: string; content: string; source?: string; images?: string[] };

/** Chat My_IA a la derecha (como en las capturas): Airi vertical + mensajes + mic/importar/editor. */
export default function ChatAiri({ sessionKind, welcome, voice, onTask, llmDetail, llmCandidates, onSelectProvider, onOpenEditor, onHideChat }: {
  sessionKind: string; welcome: string; voice: string; onTask?: () => void;
  llmDetail?: any; llmCandidates?: any[]; onSelectProvider?: (name: string) => void; onOpenEditor?: () => void; onHideChat?: () => void;
}) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [pendingImgs, setPendingImgs] = useState<{ file: File; url: string }[]>([]); // solo Cuerpo 3D: adjuntos antes de enviar
  const welcomeText = sessionKind === 'build' ? 'Hola, soy Airi. Pídeme un modelo 3D o adjunta imágenes y lo construimos en el Visor.' : welcome;
  const [collapsed, setCollapsed] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceMode, setVoiceMode] = useState('');
  const [convId, setConvId] = useState<string>(() => localStorage.getItem(`myia-conv-${sessionKind}`) || '');
  const msgsRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { const el = msgsRef.current; if (el) el.scrollTop = el.scrollHeight; }, [msgs]); // solo la lista del chat, sin desplazar la ventana

  // Sin remontar al cambiar de sesión: el cuerpo 3D de Airi se carga una sola vez
  // y permanece en el chat de las 4 sesiones; solo cambia la conversación activa.
  useEffect(() => {
    let alive = true;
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
  }, [sessionKind]);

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
      setMsgs((full.messages || []).map((m: any) => ({ role: m.role, content: m.content, source: m.source })));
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
    const isBuild = sessionKind === 'build';
    const imgs = isBuild ? pendingImgs : [];
    if (busy || (!text && !imgs.length)) return;
    setInput(''); setBusy(true);
    setMsgs((m) => [...m, { role: 'user', content: text || '(imágenes adjuntas)', images: imgs.length ? imgs.map((p) => p.url) : undefined }]);
    try {
      let extra: any = undefined;
      if (isBuild) {
        extra = {};
        try { const rr = JSON.parse(localStorage.getItem('myia-ref3d') || 'null'); if (rr?.path && !imgs.length) extra.imagePath = rr.path; } catch { /* noop */ }
        try { const bt = localStorage.getItem('myia-base3d'); if (bt) extra.baseTaskId = bt; } catch { /* noop */ }
        try { const pr = JSON.parse(localStorage.getItem('myia-3d-priority') || 'null'); if (pr) extra.priority = pr; } catch { /* noop */ }
        if (imgs.length) {
          const up = await api.upload(imgs.map((p) => p.file), 'build3d');
          const paths = (up.files || []).map((f: any) => f.stored).filter(Boolean);
          if (paths.length) { extra.imagePaths = paths; extra.imagePath = paths[0]; setPendingImgs([]); }
        }
        if (!Object.keys(extra).length) extra = undefined;
      }
      const r = await api.chat(text || 'Convierte estas imágenes en un personaje 3D', sessionKind, convId || undefined, extra);
      if (r.conversationId) { setConvId(r.conversationId); localStorage.setItem(`myia-conv-${sessionKind}`, r.conversationId); }
      setMsgs((m) => [...m, { role: 'airi', content: r.reply, source: r.source }]);
      onTask?.();
    } catch (e: any) {
      setMsgs((m) => [...m, { role: 'airi', content: `Mi señor, el backend no responde (${e.message}). Inicie la API o el escritorio de MY_IA y reintento.`, source: 'error' }]);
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
    if (sessionKind === 'build') {
      const imgs = Array.from(files).filter((f) => f.type.startsWith('image/'));
      if (imgs.length) setPendingImgs((p) => [...p, ...imgs.map((file) => ({ file, url: URL.createObjectURL(file) }))].slice(0, 4));
      return;
    }
    const names = Array.from(files).map((f) => f.name).join(', ');
    setMsgs((m) => [...m, { role: 'user', content: `Archivo importado: ${names}` }]);
    try {
      const up = await api.upload(files);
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
    <section className="panel" aria-label={`Chat My_IA · ${sessionKind}`} style={{ position: 'sticky', top: 76 }}>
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
              {m.content}
              {m.source ? <span className="src">{m.source === 'llm-provider' ? 'modelo conectado (.env)' : m.source === 'bienvenida' ? 'mensaje editable en Ajustes' : m.source}</span> : null}
            </div>
          ))}
          {busy && sessionKind === 'build' ? <div className="msg airi typing" aria-label="Airi está pensando"><i /><i /><i /></div> : null}
          </div>
      </div>
      {sessionKind === 'build' && pendingImgs.length ? (
        <div className="attach-row" aria-label="Imágenes adjuntas listas para enviar">
          {pendingImgs.map((p, i) => (
            <span key={i} className="attach-thumb">
              <img src={p.url} alt="Vista previa de referencia" />
              <button type="button" onClick={() => setPendingImgs((cur) => cur.filter((_, j) => j !== i))} aria-label="Quitar imagen adjunta">✕</button>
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
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void send(); }} placeholder="Escribe un mensaje o comando…" aria-label="Mensaje para Airi" />
        <button type="button" className="sendbtn" onClick={() => void send()} disabled={busy || (!input.trim() && !(sessionKind === 'build' && pendingImgs.length))} aria-label="Enviar">➤ ENVIAR</button>
      </div>
    </section>
  );
}
