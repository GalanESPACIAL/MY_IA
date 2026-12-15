import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { speak, stopSpeaking } from './voice';
import AiriAvatar from './AiriAvatar';

type Msg = { role: string; content: string; source?: string };

/** Chat My_IA a la derecha (como en las capturas): Airi vertical + mensajes + mic/importar/editor. */
export default function ChatAiri({ sessionKind, welcome, voice, onTask, llmDetail, llmCandidates, onSelectProvider, onOpenEditor, onHideChat }: {
  sessionKind: string; welcome: string; voice: string; onTask?: () => void;
  llmDetail?: any; llmCandidates?: any[]; onSelectProvider?: (name: string) => void; onOpenEditor?: () => void; onHideChat?: () => void;
}) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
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
      if (alive) setMsgs([{ role: 'airi', content: welcome, source: 'bienvenida' }]);
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionKind]);

  const sayWelcome = async () => {
    setSpeaking(true);
    try { const mode = await speak(welcome, voice, setVoiceMode); setVoiceMode(mode); } finally { setTimeout(() => setSpeaking(false), 2500); }
  };
  const speakLast = async () => {
    const last = [...msgs].reverse().find((m) => m.role !== 'user');
    if (!last) return;
    setSpeaking(true);
    try { const mode = await speak(last.content, voice, setVoiceMode); setVoiceMode(mode); } finally { setTimeout(() => setSpeaking(false), 2500); }
  };
  const clearChat = () => {
    setMsgs([{ role: 'airi', content: welcome, source: 'bienvenida' }]);
    setConvId(''); localStorage.removeItem(`myia-conv-${sessionKind}`);
  };

  const send = async () => {
    const text = input.trim(); if (!text || busy) return;
    setInput(''); setBusy(true);
    setMsgs((m) => [...m, { role: 'user', content: text }]);
    try {
      const refExtra = sessionKind === 'build' ? (() => { try { const rr = JSON.parse(localStorage.getItem('myia-ref3d') || 'null'); return rr?.path ? { imagePath: rr.path } : undefined; } catch { return undefined; } })() : undefined;
      const r = await api.chat(text, sessionKind, convId || undefined, refExtra);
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
              {m.content}
              {m.source ? <span className="src">{m.source === 'llm-provider' ? 'modelo conectado (.env)' : m.source === 'bienvenida' ? 'mensaje editable en Ajustes' : m.source}</span> : null}
            </div>
          ))}
          </div>
      </div>
      {voiceMode ? <div className="hint">Voz: {voiceMode}</div> : null}
      <div className="chat-tools">
        <button type="button" className={`mini ${listening ? '' : 'ghost'}`} onClick={toggleMic} title="Dictar por voz (Chrome/Edge)">{listening ? '🎙️ Escuchando…' : '🎙️'}</button>
        <button type="button" className="mini" onClick={() => fileRef.current?.click()}>⬆ Importar</button>
        <input ref={fileRef} type="file" multiple hidden onChange={(e) => { void importFiles(e.target.files); e.target.value = ''; }} />
        <button type="button" className="mini ghost" onClick={() => fileRef.current?.click()} title="Importar imagen/archivo">📷</button>
      </div>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void send(); }} placeholder="Escribe un mensaje o comando…" aria-label="Mensaje para Airi" />
        <button type="button" className="sendbtn" onClick={() => void send()} disabled={busy || !input.trim()} aria-label="Enviar">➤ ENVIAR</button>
      </div>
    </section>
  );
}
