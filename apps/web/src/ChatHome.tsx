import { useEffect, useRef, useState } from 'react';
import { api, saveBlob } from './api';
import { speak } from './voice';
import AiriAvatar from './AiriAvatar';

type Msg = { role: string; content: string; source?: string; images?: string[]; routing?: any; coordination?: any; imageUrl?: string; downloads?: { label: string; url: string }[]; reasoning?: any; agentSteps?: any[]; model?: { taskId: string; url: string; name?: string } };

const CHAT_GROUPS: { label: string; ids: string[] }[] = [
  { label: 'Modelos 3D', ids: ['threeD', 'hunyuan3d', 'triposg', 'step1x3d', 'zerogpu'] },
  { label: 'Imágenes 2D / LoRAs', ids: ['image', 'flux3-klein', 'qwen-image', 'anime-illustrious', 'tifa-lora', 'dva-lora', 'chunli-lora'] },
  { label: 'Vídeo', ids: ['video'] },
  { label: 'Texto / Código', ids: ['gemma', 'llm', 'nemotron', 'tts'] },
];
const INFO: Record<string, string> = { zerogpu: 'ZeroGPU · GPU remota (infraestructura)', tts: 'Kokoro-82M · voz local (TTS)' };
const MODE_CHIPS: { id: string; label: string; models: string }[] = [
  { id: 'image', label: '🎨 Imagen', models: 'Qwen-Image-2.1 · FLUX.3 Klein · FLUX.1-schnell · Anime Desire + LoRAs' },
  { id: 'video', label: '🎬 Vídeo', models: 'LTX-2.3 Video' },
  { id: '3d', label: '⬡ 3D', models: 'Hunyuan3D-2.1 · TripoSG · Step1X-3D · TRELLIS.2-4B' },
  { id: 'code', label: '💻 Código', models: 'Qwen3-Coder-Next' },
];
const codeBlock = (text: string) => {
  const m = String(text || '').match(/```([a-z0-9+#.]*)\r?\n([\s\S]*?)```/i);
  return m ? { lang: (m[1] || 'text').toLowerCase(), code: m[2] } : null;
};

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
  const [pendingMedia, setPendingMedia] = useState<{ file: File; url: string; type: string }[]>([]);

  const ACCEPT_FILES = "image/*,video/*,audio/*,.pdf,.txt,.rtf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.md,.json,.xml,.yaml,.yml,.ini,.log,.zip,.rar,.7z,.apk,.py,.js,.mjs,.cjs,.ts,.tsx,.jsx,.php,.html,.htm,.css,.scss,.sql,.c,.h,.cpp,.hpp,.java,.kt,.swift,.go,.rs,.rb,.sh,.ps1,.bat,.env";
  const [pendingFiles, setPendingFiles] = useState<any[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [knowledgeItems, setKnowledgeItems] = useState<any[]>([]);
  const [showKnowledge, setShowKnowledge] = useState(false);
  const fileKindOf = (file: File) => {
    const n = file.name.toLowerCase(); const ext = n.split('.').pop() || '';
    if (file.type.startsWith('image/') || ['png','jpg','jpeg','webp','bmp','tif','tiff','gif'].includes(ext)) return 'image';
    if (file.type.startsWith('video/') || ['mp4','mov','avi','mkv','webm'].includes(ext)) return 'video';
    if (file.type.startsWith('audio/')) return 'audio';
    if (ext === 'pdf') return 'pdf';
    if (['doc','docx'].includes(ext)) return 'word';
    if (['xls','xlsx','csv'].includes(ext)) return 'excel';
    if (['ppt','pptx'].includes(ext)) return 'powerpoint';
    if (['zip','rar','7z','apk'].includes(ext)) return 'archive';
    return 'code';
  };
  const loadKnowledge = async () => { try { setKnowledgeItems(await (api as any).knowledge()); } catch {} };
  const [creations, setCreations] = useState<any[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [modelStates, setModelStates] = useState<any[]>([]);
  const [pickedModel, setPickedModel] = useState('');
  const [effort, setEffort] = useState('medium');
  const [persistent, setPersistent] = useState(false);
  const [quickMode, setQuickMode] = useState('');
  const [creatingImg, setCreatingImg] = useState(false);
  const [imgFit, setImgFit] = useState<Record<number, string>>({});
  const [hiddenImg, setHiddenImg] = useState<Record<number, boolean>>({});
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [imgReady, setImgReady] = useState<Record<number, boolean>>({});
  const [imgErr, setImgErr] = useState<Record<number, boolean>>({});
  const [imgRetry, setImgRetry] = useState<Record<number, number>>({});
  const [learnVisual, setLearnVisual] = useState(true);
  const [showRefs, setShowRefs] = useState(false);
  const [refsList, setRefsList] = useState<any[]>([]);
  const [imgProgress, setImgProgress] = useState(0);
  const [canvas, setCanvas] = useState<{ lang: string; code: string } | null>(null);
  const [canvasCode, setCanvasCode] = useState('');
  const [canvasPreview, setCanvasPreview] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const msgsRef = useRef<HTMLDivElement>(null);

  const loadRefs = async () => { try { setRefsList((await api.visualRefs()) as any[]); } catch { /* noop */ } };
  useEffect(() => { void loadRefs(); }, []);
  const loadConvs = async () => {
    try { const all = await api.conversations(); setConvs((all as any[]).filter((c) => String(c.sessionKind) === 'chat')); } catch { /* noop */ }
  };
  useEffect(() => {
    void loadConvs();
    void (async () => {
      try { setProjects((await api.projects()) as any[]); } catch { /* noop */ }
      try { setCreations(((await api.tasks('?type=generate-3d&status=completed&limit=6')) as any[])); } catch { /* noop */ }
      try { setModelStates((await api.modelsStates()) as any[]); } catch { /* noop */ }
    })();
    if (convId) {
      void (async () => {
        try {
          const full = await api.conversation(convId);
          setMsgs((full.messages || []).map((m: any) => ({ role: m.role, content: m.content, source: m.source, routing: m.routing, coordination: m.coordination, imageUrl: m.imageUrl, downloads: m.downloads, reasoning: m.reasoning, agentSteps: m.agentSteps })));
        } catch { /* conversación inexistente */ }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { msgsRef.current?.scrollTo({ top: msgsRef.current.scrollHeight }); }, [msgs, busy]);
  // Progreso estimado de la tarjeta "Creando imagen" (el Space no emite % real): llega a 95 y al terminar se sustituye por la imagen.
  useEffect(() => {
    if (!busy || !creatingImg) { setImgProgress(0); return; }
    const t0 = Date.now();
    const iv = setInterval(() => { const el = (Date.now() - t0) / 1000; setImgProgress(Math.min(95, Math.floor(el * 4.2))); }, 250);
    return () => clearInterval(iv);
  }, [busy, creatingImg]);

  const newChat = () => {
    setMsgs([]); setConvId(''); localStorage.removeItem('myia-conv-chat');
    setPendingImgs((p) => { p.forEach((x) => URL.revokeObjectURL(x.url)); return []; });
  };
  const openConv = async (c: any) => {
    try {
      const full = await api.conversation(c.id);
      setConvId(c.id); localStorage.setItem('myia-conv-chat', c.id);
      setMsgs((full.messages || []).map((m: any) => ({ role: m.role, content: m.content, source: m.source, routing: m.routing, coordination: m.coordination, imageUrl: m.imageUrl, downloads: m.downloads, reasoning: m.reasoning, agentSteps: m.agentSteps })));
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
    const all = Array.from(files);
    const imgs = all.filter((f) => fileKindOf(f) === 'image');
    const media = all.filter((f) => { const k=fileKindOf(f); return k === 'audio' || k === 'video'; });
    const docs = all.filter((f) => { const k=fileKindOf(f); return !['image','audio','video'].includes(k); });
    if (imgs.length) setPendingImgs((p) => [...p, ...imgs.map((file) => ({ file, url: URL.createObjectURL(file) }))].slice(0, 8));
    if (media.length) setPendingMedia((p) => [...p, ...media.map((file) => ({ file, url: URL.createObjectURL(file), type: file.type.startsWith('audio') ? 'audio' : 'video' }))].slice(0, 8));
    if (docs.length) setPendingFiles((p) => [...p, ...docs.map((file) => ({ file, name: file.name, size: file.size, kind: fileKindOf(file), status: 'pending' as const }))].slice(0, 20));
  };
  const onDropFiles = (e: React.DragEvent) => { e.preventDefault(); setDragOver(false); if (e.dataTransfer?.files?.length) importFiles(e.dataTransfer.files); };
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
  // Puente a la sesión Cuerpo (sin modificarla): envía la imagen al pipeline 3D real y muestra el resultado aquí.
  const reconstruct = async (url: string) => {
    if (busy) return;
    setBusy(true);
    setMsgs((m) => [...m, { role: 'user', content: '⬡ Enviar a Cuerpo: reconstruir esta imagen en 3D' }]);
    try {
      const r = await api.chat('Reconstruye esta imagen en 3D con materiales PBR y esqueleto automático', 'build', undefined, { imageUrl: url });
      const model = r.task?.type === 'generate-3d' && r.task.status === 'completed'
        ? { taskId: r.task.id, url: r.task.result?.url || '', name: r.task.result?.name }
        : undefined;
      setMsgs((m) => [...m, { role: 'airi', content: r.reply, source: r.source, routing: r.routing, downloads: r.downloads, model }]);
      onTask?.();
    } catch (e: any) {
      setMsgs((m) => [...m, { role: 'airi', content: `No pude reconstruir la imagen en 3D (${e.message}).`, source: 'error' }]);
    } finally { setBusy(false); }
  };
  const openCanvas = (cb: { lang: string; code: string }) => { setCanvas(cb); setCanvasCode(cb.code); setCanvasPreview(''); };
  const downloadCanvas = () => {
    if (!canvas) return;
    const ext = { html: 'html', js: 'js', javascript: 'js', python: 'py', py: 'py', bpy: 'py', json: 'json', svg: 'svg', css: 'css' }[canvas.lang] || 'txt';
    saveBlob(new Blob([canvasCode], { type: 'text/plain' }), `MYIA_canvas.${ext}`);
  };

  const shareImage = async (i: number, url: string) => {
    const abs = new URL(url, location.href).toString();
    try {
      if ((navigator as any).share) { await (navigator as any).share({ title: 'MY_IA · imagen generada', url: abs }); return; }
      await navigator.clipboard.writeText(abs);
      setCopiedIdx(i); setTimeout(() => setCopiedIdx((c) => (c === i ? null : c)), 1800);
    } catch { /* usuario canceló */ }
  };

  const send = async (override?: string) => {
    const rawText = (typeof override === 'string' ? override : input).trim();
    if (busy || (!rawText && !pendingImgs.length && !pendingFiles.length && !pendingMedia.length)) return;
    setInput(''); setBusy(true);
    const imageIntent = quickMode === 'image' || ['image', 'flux3-klein', 'qwen-image', 'anime-illustrious', 'tifa-lora', 'dva-lora', 'chunli-lora'].includes(pickedModel)
      || (/\b(genera|generame|crea|dibuja|imagina|hazme)\b/i.test(rawText) && /\b(imagen|foto|chica|mujer|hombre|personaje|ninja|ciudad|ilustracion|retrato|dragon|gato|perro)\b/i.test(rawText));
    setCreatingImg(imageIntent);
    const fileLabel = pendingFiles.length ? `\n\n📎 Archivos adjuntos: ${pendingFiles.map((f:any)=>f.name).join(', ')}` : '';
    setMsgs((m) => [...m, { role: 'user', content: (rawText || '(archivos adjuntos)') + fileLabel, images: pendingImgs.map((p) => p.url) }]);
    try {
      const extra: any = { effort, persistent };
      const hadImgs = pendingImgs.length > 0;
      if (learnVisual) extra.learnVisual = true;
      if (pickedModel) extra.manualModel = pickedModel;
      if (quickMode) extra.preferredKind = quickMode;
      let analysisBlock = '';
      if (pendingFiles.length) {
        setPendingFiles((p:any[]) => p.map((f:any)=>({ ...f, status:'analyzing' })));
        const uploaded = await api.upload(pendingFiles.map((p:any) => p.file), 'chat-files');
        const saved = (uploaded.files || []) as any[];
        const analyses: string[] = [];
        for (let i=0;i<saved.length;i++) {
          const f = saved[i];
          try {
            const r: any = await (api as any).analyzeFile({ path: f.stored, name: f.name, mime: f.mime, projectId: 'general', conversationId: convId || '', learn: true });
            const a = r.analysis || {};
            const summary = a.summary || f.name;
            const preview = String(a.text || '').slice(0, 1200);
            analyses.push(`- ${summary}${preview ? `\nContenido extraído (vista previa):\n${preview}` : ''}`);
            setPendingFiles((prev:any[]) => prev.map((pf:any, idx:number) => idx===i ? { ...pf, status:'ready', summary, storedPath:f.stored, knowledgeId:r.knowledge?.id } : pf));
          } catch (e:any) {
            analyses.push(`- ${f.name}: error al analizar (${e.message || e})`);
            setPendingFiles((prev:any[]) => prev.map((pf:any, idx:number) => idx===i ? { ...pf, status:'error', summary:String(e.message||e) } : pf));
          }
        }
        if (analyses.length) analysisBlock = `\n\n[Archivos adjuntos analizados localmente]\n${analyses.join('\n\n')}\n[Fin de archivos adjuntos]`;
        setPendingFiles([]);
        void loadKnowledge();
      }
      const text = rawText + analysisBlock;
      if (pendingImgs.length) {
        const up = await api.upload(pendingImgs.map((p) => p.file), 'chat-reference');
        const paths = (up.files || []).map((f: any) => f.stored).filter(Boolean);
        if (paths.length) { extra.imagePaths = paths; extra.imagePath = paths[0]; setPendingImgs([]); }
      }
      if (pendingMedia.length) {
        const up = await api.upload(pendingMedia.map((p) => p.file), 'chat-media');
        const paths = (up.files || []).map((f: any) => f.stored).filter(Boolean);
        if (paths.length) { extra.mediaPaths = paths; setPendingMedia([]); }
      }
      const r = await api.chat(text || 'Revisa los archivos adjuntos', 'chat', convId || undefined, extra);
      if (r.conversationId) { setConvId(r.conversationId); localStorage.setItem('myia-conv-chat', r.conversationId); }
      const model = r.task?.type === 'generate-3d' && r.task.status === 'completed'
        ? { taskId: r.task.id, url: r.task.result?.url || '', name: r.task.result?.name }
        : undefined;
      setMsgs((m) => [...m, { role: 'airi', content: r.reply, source: r.source, routing: r.routing, coordination: r.coordination, imageUrl: r.imageUrl, downloads: r.downloads, reasoning: r.reasoning, agentSteps: r.agentSteps, model }]);
      onTask?.(); void loadConvs(); if (hadImgs) void loadRefs();
      try { setCreations(((await api.tasks('?type=generate-3d&status=completed&limit=6')) as any[])); } catch { /* noop */ }
    } catch (e: any) {
      setMsgs((m) => [...m, { role: 'airi', content: `El backend no responde (${e.message}). Inicia la API o el escritorio de MY_IA y reintento.`, source: 'error' }]);
    } finally { setBusy(false); setCreatingImg(false); }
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
          <span className="qwen-avatar3d" aria-label="Airi en 3D"><AiriAvatar compact initial3d speaking={busy} mood={busy ? 'talk' : 'idle'} /></span>
          <div className="grow"><b>Airi</b><small>Tu asistente · Local</small></div>
          <button type="button" className="qwen-mini" onClick={onOpenSettings} title="Ajustes" aria-label="Ajustes">⚙</button>
        </div>
      </aside>

      <main className="qwen-main">
        <div className="qwen-top">
          <select className="qwen-topsel" value={pickedModel} onChange={(e) => setPickedModel(e.target.value)} aria-label="Selector de modelo" title="Auto: decide Nemotron · Manual: va directo al modelo">
            <option value="">🧭 Auto · Nemotron</option>
            {CHAT_GROUPS.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.ids.map((id) => {
                  const s = INFO[id] ? { id, name: INFO[id], enabled: true, info: true } : modelStates.find((x) => x.id === id);
                  return s ? <option key={id} value={id} disabled={s.info}>{s.enabled ? '🟢' : '⚪'} {s.name}</option> : null;
                })}
              </optgroup>
            ))}
          </select>
          <select className="qwen-topsel" value={effort} onChange={(e) => setEffort(e.target.value)} aria-label="Esfuerzo de razonamiento" title="Profundidad del bloque de razonamiento">
            <option value="fast">⚡ Esfuerzo: Rápido</option>
            <option value="medium">🧠 Esfuerzo: Medio</option>
            <option value="high">🔎 Esfuerzo: Alto</option>
            <option value="max">♾ Esfuerzo: Máximo</option>
          </select>
          <button type="button" className={`qwen-persist${persistent ? ' on' : ''}`} onClick={() => setPersistent((v) => !v)} aria-pressed={persistent} title="Modo persistente: Nemotron encadena herramientas (2D → 3D → código) corrigiendo fallos hasta completar la tarea">∞ Modo Persistente (Agente)</button>
          <button type="button" className={`qwen-persist${showRefs ? ' on' : ''}`} onClick={() => { setShowRefs((v) => !v); void loadRefs(); }} aria-pressed={showRefs} title="Referencias visuales que Airi ha aprendido de tus imágenes">🧠 Memoria visual{refsList.length ? ` (${refsList.length})` : ''}</button>
          <button type="button" className={`qwen-persist${showKnowledge ? ' on' : ''}`} onClick={() => { setShowKnowledge((v) => !v); void loadKnowledge(); }} aria-pressed={showKnowledge} title="Conocimiento aprendido de archivos, documentos y proyectos (persistente local)">🧠 Memoria conocimiento{knowledgeItems.length ? ` (${knowledgeItems.length})` : ''}</button>
        </div>
        {showRefs ? (
          <div className="qwen-refspanel" aria-label="Memoria visual de Airi">
            {refsList.length === 0 ? <p className="hint" style={{ margin: 0 }}>Sin referencias todavía. Adjunta una imagen con «🧠 Aprender de estas imágenes» activado y Airi guardará su estilo (colores, luz, textura y categoría).</p> : (
              <div className="qwen-refgrid">
                {refsList.map((r: any) => (
                  <div key={r.id} className="qwen-refcard">
                    <img src={`/api/files/download?path=${encodeURIComponent(r.file)}`} alt={r.category} />
                    <div className="qwen-refmeta">
                      <b>{r.category}</b>
                      <span className="qwen-refcolors">{(r.profile?.palette || []).slice(0, 5).map((c: any) => <i key={c.hex} title={c.hex} style={{ background: c.hex }} />)}</span>
                      <button type="button" className="qwen-mini" title="Eliminar de la memoria visual" aria-label="Eliminar referencia" onClick={async () => { try { await api.deleteVisualRef(r.id); void loadRefs(); } catch { /* noop */ } }}>🗑</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {showKnowledge ? (
          <div className="qwen-refspanel" aria-label="Memoria de conocimiento de Airi">
            <div className="qwen-refspanel-head">
              <span>Conocimiento persistente local (archivos/documentos/proyectos analizados). Puedes borrar elementos.</span>
              <button type="button" className="qwen-mini" onClick={() => { void loadKnowledge(); }}>Actualizar</button>
              <button type="button" className="qwen-mini" onClick={async () => { if (!window.confirm('¿Borrar toda la memoria de conocimiento?')) return; try { await (api as any).clearKnowledge(); void loadKnowledge(); } catch {} }}>Borrar todo</button>
            </div>
            {knowledgeItems.length ? (
              <div className="qwen-refgrid">
                {knowledgeItems.slice(0, 30).map((k: any) => (
                  <div key={k.id} className="qwen-refcard">
                    <div className="qwen-refmeta">
                      <strong>{String(k.kind || 'doc').toUpperCase()}</strong>
                      <span title={k.sourceName || k.title}>{String(k.title || k.sourceName || 'Sin título').slice(0, 42)}</span>
                      <span style={{opacity:.7}}>{k.projectId || 'general'}</span>
                      <button type="button" className="qwen-mini" title="Eliminar de la memoria" aria-label="Eliminar conocimiento" onClick={async () => { try { await (api as any).deleteKnowledge(k.id); void loadKnowledge(); } catch {} }}>🗑</button>
                    </div>
                    {k.summary ? <div style={{fontSize:11,opacity:.75,marginTop:4}}>{String(k.summary).slice(0,120)}</div> : null}
                  </div>
                ))}
              </div>
            ) : <p className="muted">Aún no hay conocimiento indexado. Adjunta archivos y se guardarán aquí (localmente) cuando se analicen.</p>}
          </div>
        ) : null}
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
                {m.reasoning ? (
                  <details className="qwen-reason">
                    <summary>🧠 Razonamiento · esfuerzo {m.reasoning.effort}</summary>
                    {(m.reasoning.steps || []).map((s: any) => (
                      <div key={s.n} className={`qwen-rstep ${s.status}`}><b>{s.status === 'done' ? '✅' : s.status === 'blocked' ? '⛔' : 'ℹ️'} {s.title}</b><span>{s.detail}</span></div>
                    ))}
                    {m.agentSteps?.length ? (
                      <div className="qwen-rstep"><b>∞ Agente persistente</b>
                        {m.agentSteps.map((s: any, k: number) => <span key={k}>{s.status === 'done' ? '✅' : s.status === 'blocked' ? '⛔' : '⏭'} {s.stage}: {s.detail}{s.result ? ` → ${s.result}` : ''}</span>)}
                      </div>
                    ) : null}
                  </details>
                ) : null}
                {m.images?.length ? <div className="msg-imgs">{m.images.map((src, j) => <img key={j} src={src} alt="Referencia adjunta" />)}</div> : null}
                {m.imageUrl ? (hiddenImg[i] ? (
                  <button type="button" className="qwen-mini" onClick={() => setHiddenImg((h) => ({ ...h, [i]: false }))}>🖼 Mostrar imagen</button>
                ) : (
                  <div className="qwen-gen">
                    {imgErr[i] ? (
                      <div className="qwen-gen-err" role="alert">
                        <span>⚠ La vista previa tardó demasiado o falló al cargar.</span>
                        <button type="button" className="qwen-mini" onClick={() => { setImgErr((e) => ({ ...e, [i]: false })); setImgRetry((r) => ({ ...r, [i]: (r[i] || 0) + 1 })); }}>↻ Reintentar carga</button>
                      </div>
                    ) : (
                      <div className="qwen-gen-wrap">
                        <img key={imgRetry[i] || 0} className={`qwen-gen-img ${imgFit[i] || 'fit'}`} src={m.imageUrl} alt="Imagen generada"
                          onLoad={() => setImgReady((r) => ({ ...r, [i]: true }))}
                          onError={() => setImgErr((e) => ({ ...e, [i]: true }))} />
                        {!imgReady[i] ? <div className="qwen-gen-loading" role="status"><span className="qwen-gen-spin" aria-hidden="true" />Generando imagen en 8K HD…</div> : null}
                      </div>
                    )}
                    <div className="qwen-gen-cap">¡Listo! 🌸</div>
                    <div className="qwen-gen-actions">
                      <select value={imgFit[i] || 'fit'} onChange={(e) => setImgFit((f) => ({ ...f, [i]: e.target.value }))} aria-label="Ajuste de la imagen" title="Ajuste de la imagen">
                        <option value="fit">Ajustado</option>
                        <option value="wide">Ancho</option>
                        <option value="orig">Original</option>
                      </select>
                      <a className="qwen-gen-btn wide" href={m.imageUrl} download="MYIA_imagen.png" title="Descargar imagen (3840×2160)" aria-label="Descargar imagen">⬇ Descargar</a>
                      <button type="button" className="qwen-gen-btn wide" onClick={() => void shareImage(i, m.imageUrl!)}>{copiedIdx === i ? '✓ Enlace copiado' : '⤴ Compartir'}</button>
                      <button type="button" className="qwen-gen-btn" title="Enviar a Cuerpo (reconstruir en 3D)" aria-label="Enviar a Cuerpo" onClick={() => void reconstruct(m.imageUrl!)}>⬡</button>
                      {(() => { const pu = [...msgs.slice(0, i)].reverse().find((x) => x.role === 'user')?.content; return pu ? <button type="button" className="qwen-gen-btn" title="Regenerar imagen" aria-label="Regenerar imagen" onClick={() => void send(pu)}>↻</button> : null; })()}
                      <button type="button" className="qwen-gen-btn" title="Ocultar imagen" aria-label="Ocultar imagen" onClick={() => setHiddenImg((h) => ({ ...h, [i]: true }))}>✕</button>
                    </div>
                    <details className="qwen-gen-detail"><summary>Detalles de la generación</summary>{m.content}</details>
                  </div>
                )) : <div className="qwen-text">{m.content}</div>}
                {(() => { const cb = codeBlock(m.content); return cb ? <button type="button" className="qwen-mini qwen-canvasbtn" onClick={() => openCanvas(cb)}>⌗ Abrir en Canvas</button> : null; })()}
                {m.model ? (
                  <div className="qwen-media-actions">
                    <a className="qwen-mini" href={m.model.url} download="MYIA_modelo.glb">⬇ Descargar</a>
                    <button type="button" className="qwen-mini" onClick={() => { localStorage.setItem('myia-base3d', m.model!.taskId); onOpenSession('build'); }}>⬡ Enviar a Cuerpo</button>
                    <button type="button" className="qwen-mini" onClick={() => onOpenSession('minecraft')}>⛏ Enviar a Cuerpo Minecraft</button>
                  </div>
                ) : null}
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
            {busy && creatingImg ? (
              <div className="qwen-msg airi">
                <div className="qwen-msg-head"><b>Airi</b><span className="qwen-src">generando con {pickedModel ? 'el modelo elegido' : 'el coordinador'}</span></div>
                <div className="qwen-creating" role="status" aria-label="Generando imagen en 8K HD">
                  <span className="qwen-creating-label">Generando imagen en 8K HD</span>
                  <span className="qwen-creating-pct">{imgProgress}%</span>
                </div>
              </div>
            ) : busy ? <div className="qwen-msg airi"><div className="qwen-text">Airi está pensando<i className="qwen-dots">…</i></div></div> : null}
          </div>
        )}

        {(pendingImgs.length || pendingMedia.length) ? (
          <div className="attach-row" aria-label="Archivos adjuntos listos para enviar">
            {pendingImgs.map((p, i) => (
              <span key={'i' + i} className="attach-thumb">
                <img src={p.url} alt="Vista previa" />
                <button type="button" onClick={() => { URL.revokeObjectURL(p.url); setPendingImgs((cur) => cur.filter((_, j) => j !== i)); }} aria-label="Quitar imagen">✕</button>
              </span>
            ))}
            {pendingMedia.map((p, i) => (
              <span key={'m' + i} className="attach-thumb media-chip">
                <span aria-hidden="true">{p.type === 'audio' ? '🎧' : '🎬'}</span>
                <span className="media-chip-name">{p.file.name.slice(0, 22)}</span>
                <button type="button" onClick={() => { URL.revokeObjectURL(p.url); setPendingMedia((cur) => cur.filter((_, j) => j !== i)); }} aria-label="Quitar archivo">✕</button>
              </span>
            ))}
            <label className="qwen-learn" title="Airi analiza estas imágenes localmente y guarda su estilo (colores, luz, textura) para usarlo en futuras generaciones. Sin enviarlas a servicios externos.">
              <input type="checkbox" checked={learnVisual} onChange={(e) => setLearnVisual(e.target.checked)} /> 🧠 Aprender de estas imágenes
            </label>
          </div>
        ) : null}

        <div className="qwen-modes" aria-label="Modo rápido del mensaje">
          {MODE_CHIPS.map((c) => (
            <button key={c.id} type="button" className={`qwen-chip${quickMode === c.id ? ' on' : ''}`} onClick={() => setQuickMode((v) => v === c.id ? '' : c.id)} title={c.models} aria-pressed={quickMode === c.id}>{c.label}</button>
          ))}
          <span className="qwen-modes-hint">{quickMode ? MODE_CHIPS.find((c) => c.id === quickMode)?.models : 'Auto: Nemotron reparte entre tus modelos'}</span>
        </div>
        {pendingFiles.length ? (
          <div className="qwen-pending qwen-pending-files" aria-label="Archivos adjuntos">
            {pendingFiles.map((f: any, i: number) => (
              <span key={`${f.name}-${i}`} className="qwen-filechip" title={f.summary || f.name}>
                <span className="qwen-filechip-kind">{String(f.kind || 'file').toUpperCase()}</span>
                <span className="qwen-filechip-name">{f.name}</span>
                <span className="qwen-filechip-size">{f.size > 1024*1024 ? (f.size/1024/1024).toFixed(1)+' MB' : Math.max(1,Math.round(f.size/1024))+' KB'}</span>
                <span className={`qwen-filechip-status ${f.status}`}>{f.status === 'analyzing' ? 'analizando…' : f.status === 'ready' ? 'listo' : f.status === 'error' ? 'error' : 'pendiente'}</span>
                <button type="button" className="qwen-pending-x" aria-label={`Quitar ${f.name}`} onClick={() => setPendingFiles((p: any[]) => p.filter((_, j) => j !== i))}>✕</button>
              </span>
            ))}
          </div>
        ) : null}
        <div className={`qwen-composer${dragOver ? ' dragover' : ''}`} onDragOver={(e) => { e.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)} onDrop={onDropFiles}>
          <button type="button" className="qwen-round" onClick={() => fileRef.current?.click()} title="Adjuntar archivos (imágenes, vídeo, PDF, Word, Excel, PowerPoint, código, ZIP…)" aria-label="Adjuntar archivos">📎</button>
          <input ref={fileRef} type="file" accept={ACCEPT_FILES} multiple hidden onChange={(e) => { importFiles(e.target.files); e.target.value = ''; }} />
          <input className="qwen-input" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void send(); }} placeholder={dragOver ? 'Suelta archivos aquí…' : 'Preguntar a Airi o suelta archivos aquí'} aria-label="Mensaje para Airi" />
          {llmCandidates && llmCandidates.length > 1 ? (
            <select className="qwen-auto" value={llmDetail?.provider || ''} onChange={(e) => onSelectProvider?.(e.target.value)} title="Proveedor LLM (se guarda en Ajustes del servidor)" aria-label="Modelo / proveedor LLM">
              {llmCandidates.map((c: any) => <option key={c.name} value={c.name}>{c.label}</option>)}
            </select>
          ) : <span className="qwen-auto" title="Nemotron decide la ruta; sin proveedor LLM configurado Airi responde en local">Automático</span>}
          <button type="button" className={`qwen-round${listening ? ' on' : ''}`} onClick={toggleMic} title="Dictar por voz" aria-label="Dictar por voz">{listening ? '🎙' : '🎤'}</button>
          <button type="button" className="qwen-send" onClick={() => void send()} disabled={busy || (!input.trim() && !pendingImgs.length && !pendingFiles.length && !pendingMedia.length)} aria-label="Enviar">➤</button>
        </div>
        <div className="qwen-suggests">
          {['Crea un modelo 3D de un perro rapeando', 'Empaqueta un mod Minecraft de un dragón de hielo', 'Escribe un script en bpy para animar un rig', '¿Qué modelos tengo activos?'].map((s) => (
            <button key={s} type="button" className="qwen-chip" onClick={() => setInput(s)}>{s}</button>
          ))}
        </div>
      </main>
      {canvas ? (
        <aside className="qwen-canvas" aria-label="Canvas de código">
          <div className="qwen-canvas-head">
            <b>⌗ Canvas · {canvas.lang}</b>
            <button type="button" className="qwen-mini" onClick={() => { void navigator.clipboard?.writeText(canvasCode); }}>⧉ Copiar</button>
            <button type="button" className="qwen-mini" onClick={downloadCanvas}>⬇ Descargar</button>
            {['html', 'js', 'javascript', 'svg'].includes(canvas.lang) ? <button type="button" className="qwen-mini" onClick={() => setCanvasPreview(canvasCode)}>▶ Vista previa</button> : null}
            <button type="button" className="qwen-mini" onClick={() => { setCanvas(null); setCanvasPreview(''); }} aria-label="Cerrar canvas">✕</button>
          </div>
          <textarea className="qwen-canvas-code" value={canvasCode} onChange={(e) => setCanvasCode(e.target.value)} spellCheck={false} aria-label="Código editable del canvas" />
          {canvasPreview ? (
            <iframe className="qwen-canvas-frame" title="Vista previa en vivo" sandbox="allow-scripts" srcDoc={['html', 'svg'].includes(canvas.lang) ? canvasPreview : `<!doctype html><html><body style="margin:0;background:#04141c;color:#e8fff8"><script>${canvasPreview}<\/script></body></html>`} />
          ) : null}
        </aside>
      ) : null}
    </div>
  );
}
