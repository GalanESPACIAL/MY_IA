import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import ChatAiri from './ChatAiri';
import { SessionBuild, SessionApp3d, SessionMinecraft, SessionModels, SessionElectrical, SessionInject, loadTasks } from './sessions';

type SessionId = 'chat' | 'build' | 'minecraft' | 'app3d' | 'models' | 'electrical' | 'inject';
const TABS: { id: SessionId; label: string; desc: string }[] = [
  { id: 'chat', label: 'Chat', desc: 'Chat principal de Airi: conversa, programa, analiza archivos y deriva cada encargo a su sesión' },
  { id: 'build', label: 'Cuerpo', desc: 'Modelado 3D con IA estilo Blender: genera, edita, anima y exporta personajes' },
  { id: 'minecraft', label: 'Cuerpo Minecraft', desc: 'Personajes y paquetes Minecraft Bedrock (.mcaddon/.mcpack)' },
  { id: 'app3d', label: 'APP 3D', desc: 'Aplicaciones y juegos 3D descargables: proyectos, esqueletos Unity/web/Android' },
  { id: 'electrical', label: 'Electricidad', desc: 'Circuitos, planos por piezas numeradas y proyectos de inventos' },
  { id: 'inject', label: 'Inyectar Código', desc: 'Conexión de equipo, drivers y firmware por USB' },
];
function SessionIcon({ id }: { id: SessionId }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  if (id === 'chat') return <svg viewBox="0 0 24 24" aria-hidden="true"><path {...common} d="M5 4.5h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-7l-5 3v-3H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z" /><circle cx="8" cy="11" r="1" fill="currentColor" /><circle cx="12" cy="11" r="1" fill="currentColor" /><circle cx="16" cy="11" r="1" fill="currentColor" /></svg>;
  if (id === 'build') return <svg viewBox="0 0 24 24" aria-hidden="true"><path {...common} d="m12 2.8 9 5.2v8l-9 5.2L3 16V8l9-5.2Z" /><path {...common} d="m3.3 8.1 8.7 5 8.7-5M12 13.1v7.7M7.5 5.4l9 5.2" /></svg>;
  if (id === 'minecraft') return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="1" fill="#69d24b" /><path d="M6.5 7h4v4h-4zM13.5 7h4v4h-4zM8 13h8v4H8zM10 17h4v2h-4z" fill="#06251d" /></svg>;
  if (id === 'app3d') return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="10" y="6" width="12" height="11" rx="1.5" fill="#5bb7e8" stroke="currentColor" strokeWidth="1.3" /><path {...common} d="M13 20h6m-3-3v3" /><path d="M3.5 9.5h5v9h-5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2Z" fill="#52d18a" /><path {...common} d="m3 8 1.5-2m4 2L7 6m-2.5 7h.1m3.4 0H8" /></svg>;
  if (id === 'electrical') return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m13.5 2.5-9 11h6l-.5 8 9-12h-6l.5-7Z" fill="#ffc52f" stroke="#ffc52f" strokeLinejoin="round" /></svg>;
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path {...common} d="m8.5 6-6 6 6 6M15.5 6l6 6-6 6M14 4l-4 16" /></svg>;
}
const WELCOME_DEFAULT = '¡Oh, mi gran señor todopoderoso, creador de toda la programación de la Dark Web! Espero su mensaje, mi sabio señor';
// Grupos del selector del chat (Cuerpo 3D y Minecraft): modelos reales registrados en el backend.
const PICKER_GROUPS: { label: string; ids: string[] }[] = [
  { label: 'Modelos 3D', ids: ['threeD', 'hunyuan3d', 'triposg', 'step1x3d', 'zerogpu'] },
  { label: 'Imágenes 2D / LoRAs', ids: ['image', 'flux3-klein', 'qwen-image', 'anime-illustrious', 'tifa-lora', 'dva-lora', 'chunli-lora'] },
  { label: 'Vídeo', ids: ['video'] },
  { label: 'Texto / Código', ids: ['gemma', 'llm', 'nemotron', 'tts'] },
];
const INFO_ITEMS: Record<string, string> = { zerogpu: 'ZeroGPU · GPU remota (infraestructura)', tts: 'Kokoro-82M · voz local (TTS)' };
const APP_VERSION = 'v1.4.0';

export default function App() {
  const [session, setSession] = useState<SessionId>('build');
  const [health, setHealth] = useState<any>(null);
  const [cfg, setCfg] = useState<any>(null);
  const [settings, setSettings] = useState<any>({ welcome: localStorage.getItem('myia-welcome') || WELCOME_DEFAULT, voice: localStorage.getItem('myia-voice') || 'ef_dora' });
  const [showSettings, setShowSettings] = useState(false);
  const [showTasks, setShowTasks] = useState(false);
  const [chatOpen, setChatOpen] = useState(true); // botón ☰ (tres líneas): abre/esconde el chat; al esconderlo el visor se ensancha a todo el ancho
  const [tasks, setTasks] = useState<any[]>([]);
  const [models, setModels] = useState<any[]>([]);
  const [modelStates, setModelStates] = useState<any[]>([]); // estados reales (ACTIVADO/config) para el selector del chat
  const [pickedModel, setPickedModel] = useState<Record<string, string>>({}); // por sesión: '' = Auto · Nemotron
  const [welcomeDraft, setWelcomeDraft] = useState(settings.welcome);
  const [voiceDraft, setVoiceDraft] = useState(settings.voice);
  const [email, setEmail] = useState(''); const [pass, setPass] = useState(''); const [loginMsg, setLoginMsg] = useState('');
  const [tick, setTick] = useState(0);
  const [bridgeOn] = useState(() => !!(window as any).myiaBridge);
  const onTask = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    (async () => {
      try { setHealth(await api.health()); } catch { setHealth({ ok: false }); }
      try { const c = await api.config(); setCfg(c); if (c.settings) { setSettings(c.settings); setWelcomeDraft(c.settings.welcome || WELCOME_DEFAULT); setVoiceDraft(c.settings.voice || 'ef_dora'); } } catch { /* offline */ }
      try { setModels(await api.models()); } catch { setModels([]); }
      try { setModelStates(await api.modelsStates()); } catch { setModelStates([]); }
    })();
  }, []);
  useEffect(() => {
    if (!showTasks) { if (tick) void loadTasks().then(setTasks); return; }
    let alive = true;
    const poll = async () => { const next = await loadTasks(); if (alive) setTasks(next); };
    void poll();
    const timer = window.setInterval(() => void poll(), 1500);
    return () => { alive = false; window.clearInterval(timer); };
  }, [showTasks, tick]);

  const saveSettings = async (extra: any = {}) => {
    const s = { ...settings, welcome: welcomeDraft, voice: voiceDraft, ...extra };
    localStorage.setItem('myia-welcome', s.welcome); localStorage.setItem('myia-voice', s.voice);
    try { const saved = await api.saveSettings(s); setSettings(saved); setCfg((c: any) => ({ ...c, settings: saved })); try { setHealth(await api.health()); const c2 = await api.config(); setCfg(c2); } catch { /* noop */ } } catch { setSettings(s); }
  };
  const selectProvider = async (name: string) => { await saveSettings({ llmProvider: name }); };
  const signIn = async () => {
    setLoginMsg('');
    const sb = cfg?.supabase?.url && cfg?.supabase?.anonKey;
    if (!sb) { setLoginMsg('Supabase no configurado: rellena SUPABASE_URL y SUPABASE_ANON_KEY en el .env de tu instalación de MY_IA (ver Docs/03_SUPABASE.md).'); return; }
    try {
      const { createClient } = await import('@supabase/supabase-js');
      const client = createClient(cfg.supabase.url, cfg.supabase.anonKey);
      const { error } = await client.auth.signInWithPassword({ email, password: pass });
      setLoginMsg(error ? `Error: ${error.message}` : 'Sesión iniciada ✓');
    } catch (e: any) { setLoginMsg(e.message); }
  };
  const detail = cfg?.providersDetail || health?.providersDetail;
  const studioLayout = session === 'build' || session === 'minecraft' || session === 'inject';

  return (
    <div className={`app-layout${studioLayout ? ' studio-layout' : ''}`}>
      <aside className="sidebar">
        <div className="side-logo">⬡ CETUB<span className="ver-badge">{APP_VERSION}</span><small>MY_IA · PLATAFORMA PRIVADA DE IA</small></div>
        <nav className="sidenav" aria-label="Sesiones de CETUB">
          {TABS.map((s) => (
            <button key={s.id} type="button" className={session === s.id ? 'active' : ''} onClick={() => setSession(s.id)} title={s.desc}><span className="session-icon"><SessionIcon id={s.id} /></span> <span className="lbl">{s.label}</span></button>
          ))}
        </nav>
        <div className="side-foot">x64 · Windows<br />GitHub Pages + Supabase</div>
      </aside>
      <div className="mainwrap">
      <header className="topbar">
        {studioLayout ? (
          <>
            <div className="studio-brand">⬡ <span>My_AI</span><small>{APP_VERSION}</small></div>
            <nav className="studio-nav" aria-label="Sesiones principales">
              {TABS.map((s) => (
                <button key={s.id} type="button" className={session === s.id ? 'active' : ''} onClick={() => setSession(s.id)} title={s.desc}>
                  <span className="session-icon"><SessionIcon id={s.id} /></span><span>{s.id === 'build' ? 'Cuerpo 3D' : s.id === 'minecraft' ? 'Minecraft' : s.label}</span>
                </button>
              ))}
            </nav>
          </>
        ) : null}
        <button type="button" className="menubtn" aria-pressed={chatOpen} title={chatOpen ? 'Esconder el chat de Airi (el visor ocupa todo el ancho)' : 'Mostrar el chat de Airi'} aria-label="Abrir o esconder el chat" onClick={() => setChatOpen((v) => !v)}><span className="menu-lines" aria-hidden="true"><i /><i /><i /></span></button>
        <span className="spacer" />
        <button type="button" className="ghost mini" title="Cola de tareas y agentes" onClick={() => setShowTasks((v) => !v)}>📋 {tasks.length}</button>
        <button type="button" className="mini" title="Ajustes" onClick={() => setShowSettings(true)}>⚙️</button>
      </header>

      <main className="main">
        {showTasks ? (
          <div className="panel" style={{ marginBottom: 14 }}>
            <h2>🧾 Cola de tareas y agentes</h2>
            {tasks.length === 0 ? <p>Sin tareas todavía. Habla con Airi o genera algo.</p> : (
              <table><thead><tr><th>Fecha</th><th>Tipo</th><th>Estado</th><th>Prompt / resultado</th><th>Acciones</th></tr></thead>
                <tbody>{tasks.slice(0, 30).map((t) => <tr key={t.id}><td>{new Date(t.createdAt).toLocaleString('es-ES')}</td><td>{t.type}<br /><span className="meta">{t.priority || 'P2'}{t.agent ? ` · ${t.agent}` : ''}{t.model ? ` · ${t.model}` : ''}</span></td><td>{t.status}{t.provider ? <><br /><span style={{ color: 'var(--cyan)', fontSize: 11 }}>{t.provider}</span></> : ''}{t.error ? <><br /><span style={{ color: 'var(--bad)', fontSize: 11 }}>{String(t.error).slice(0, 120)}</span></> : ''}</td><td style={{ maxWidth: 420 }}>{String(t.prompt || '').slice(0, 160)}{t.result ? <><br /><span style={{ color: 'var(--muted)' }}>{typeof t.result === 'string' ? t.result : JSON.stringify(t.result).slice(0, 160)}</span></> : ''}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {!['completed', 'failed', 'cancelled'].includes(t.status) && <button type="button" className="mini ghost" onClick={async () => { await api.cancelTask(t.id); onTask(); }}>Cancelar</button>}
                      {['needs-provider', 'failed', 'cancelled'].includes(t.status) && t.type !== 'generate-minecraft' && <button type="button" className="mini" onClick={async () => { await api.retryTask(t.id); onTask(); }}>Reintentar</button>}
                    </td></tr>)}</tbody></table>
            )}
          </div>
        ) : null}

        <div className={`shellgrid${session === 'chat' ? ' chat-full' : chatOpen ? '' : ' chat-hidden'}`}>
          <div style={{ minWidth: 0 }}>
            {session === 'chat' ? (<>
              <div className="panel" style={{ marginBottom: 14 }}>
                <h2>💬 Chat Cetub · Airi</h2>
                <p>Tu asistente general: conversa, programa, analiza archivos e imágenes y deriva cada encargo a su sesión especializada. Cada sesión conserva su propio historial — ábrelo con 🗂 Chats.</p>
                <div className="grid2">
                  {TABS.filter((s) => s.id !== 'chat').map((s) => (<button key={s.id} type="button" className="ghost" style={{ textAlign: 'left' }} onClick={() => setSession(s.id)}><b><span className="session-icon"><SessionIcon id={s.id} /></span> {s.label}</b><br /><span className="meta">{s.desc}</span></button>))}
                </div>
              </div>
              <ChatAiri sessionKind="chat" welcome={settings.welcome} voice={settings.voice} onTask={onTask} llmDetail={detail?.llm} llmCandidates={detail?.llmCandidates} onSelectProvider={(n) => void selectProvider(n)} onOpenEditor={() => setSession('inject')} />
            </>) : null}
            {session === 'build' && <SessionBuild onTask={onTask} />}
            {session === 'minecraft' && <SessionMinecraft onTask={onTask} />}
            {session === 'app3d' && <SessionApp3d onTask={onTask} />}
            {session === 'models' && <SessionModels onTask={onTask} />}
            {session === 'electrical' && <SessionElectrical onTask={onTask} />}
            {session === 'inject' && <SessionInject onTask={onTask} />}
          </div>
          {session !== 'chat' ? (<div className={chatOpen ? '' : 'chat-off'}>
            <ChatAiri
              sessionKind={session}
              welcome={settings.welcome}
              voice={settings.voice}
              onTask={onTask}
              llmDetail={detail?.llm}
              llmCandidates={detail?.llmCandidates}
              onSelectProvider={(n) => void selectProvider(n)}
              onOpenEditor={() => setSession('inject')}
              onHideChat={() => setChatOpen(false)}
              resetOnMount={session === 'build'}
              modelPicker={['build', 'minecraft'].includes(session) && modelStates.length ? {
                groups: PICKER_GROUPS.map((g) => ({ label: g.label, items: g.ids.map((id) => INFO_ITEMS[id] ? { id, name: INFO_ITEMS[id], enabled: true, info: true } : modelStates.find((s) => s.id === id)).filter(Boolean).map((s: any) => ({ id: s.id, name: s.name, enabled: Boolean(s.enabled), info: Boolean(s.info) })) })),
                value: pickedModel[session] || '',
                onChange: (v: string) => setPickedModel((p) => ({ ...p, [session]: v })),
              } : undefined}
            />
          </div>) : null}
        </div>
      </main>
      </div>

      {showSettings ? (
        <div className="modal-bg" onClick={() => setShowSettings(false)}>
          <div className="modal panel" onClick={(e) => e.stopPropagation()}>
            <h2>⚙️ Ajustes de MY_IA</h2>
            <label>Mensaje de bienvenida de Airi (sin tocar código)</label>
            <textarea rows={3} value={welcomeDraft} onChange={(e) => setWelcomeDraft(e.target.value)} />
            <label>Voz femenina (Kokoro). Voces locales: ef_dora (ES), af_heart, af_bella, af_sarah…</label>
            <select value={voiceDraft} onChange={(e) => setVoiceDraft(e.target.value)}>
              {['ef_dora', 'af_heart', 'af_bella', 'af_sarah', 'af_nicole', 'bf_emma', 'bf_isabella'].map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
            <p className="hint">Si el servicio Kokoro no está levantado, habla la voz femenina del navegador (es-ES) y la UI lo etiqueta. MY_IA lo auto-arranca cuando el venv/modelos están en `services/tts-kokoro`.</p>
            <div className="row" style={{ marginTop: 10 }}><button type="button" onClick={() => void saveSettings().then(() => setShowSettings(false))}>Guardar</button><button type="button" className="ghost" onClick={() => setShowSettings(false)}>Cerrar</button></div>
            <div className="row" style={{ marginTop: 8 }}><button type="button" className="ghost" onClick={() => { setShowSettings(false); setSession('models'); }}>🧠 Abrir panel de Modelos IA</button></div>

            <h3>Cuenta (Supabase)</h3>
            {cfg?.supabaseConfigured ? (<>
              <div className="row"><input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="tu@email.com" type="email" />
                <input value={pass} onChange={(e) => setPass(e.target.value)} placeholder="Contraseña" type="password" /></div>
              <button type="button" style={{ marginTop: 8 }} onClick={() => void signIn()}>Iniciar sesión</button>
              {loginMsg ? <div className="notice">{loginMsg}</div> : null}
            </>) : <div className="notice">Modo local privado activo. Para activar tu cuenta Supabase MY-IA: `supabase login` en tu terminal + rellena `SUPABASE_URL` y `SUPABASE_ANON_KEY` en <code>D:\My_AI\.env</code> y aplica <code>supabase/migrations/0001_init.sql</code> (Docs/03, con login seguro). El PAT y la service key nunca van al navegador.</div>}

            <h3>Servicios de inferencia (automáticos, configurados en .env)</h3>
            {health?.providers ? <div className="kv">
              <dt>LLM (Qwen)</dt><dd>{detail?.llm ? `✓ ${detail.llm.label} · ${detail.llm.model}` : '— sin clave (OpenRouter/custom en .env)'}</dd>
              <dt>Imagen (FLUX)</dt><dd>{detail?.image ? `✓ ${detail.image.label}` : '— sin clave (FAL_KEY en .env)'}</dd>
              <dt>Vídeo (LTX)</dt><dd>{detail?.video ? `✓ ${detail.video.label}` : '— sin clave (FAL_KEY en .env)'}</dd>
              <dt>3D (TRELLIS)</dt><dd>{detail?.threeD ? `✓ ${detail.threeD.label}` : '— sin clave (FAL_KEY/RUNWARE)'}</dd>
              <dt>Voz (Kokoro)</dt><dd>{detail?.tts?.available ? `✓ ${detail.tts.label}` : '— fallback navegador (Kokoro local en services/tts-kokoro)'}</dd>
            </div> : <p>Backend no responde.</p>}
            <p className="hint">MY_IA elige solo: tu servidor propio (si lo pones) → proveedor con clave en .env, con reserva si uno falla. El selector «Modelo» del chat cambia la prioridad del LLM. Claves solo en el servidor.</p>

            <h3>Modelos detectados en D:\My_AI\Modelos_AI (solo inventario)</h3>
            {models.length ? <table><thead><tr><th>Carpeta</th><th>Tamaño</th><th>Licencia</th></tr></thead><tbody>
              {models.map((m) => <tr key={m.folder}><td>{m.folder}</td><td>{m.gb} GB · {m.files} archivos</td><td>{m.license || '—'}</td></tr>)}
            </tbody></table> : <p className="hint">Sin inventario (backend apagado).</p>}
          </div>
        </div>
      ) : null}
    </div>
  );
}
