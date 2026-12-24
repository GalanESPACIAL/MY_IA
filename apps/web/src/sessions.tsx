import { useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import { api, saveBlob } from './api';
import { speak } from './voice';
import AiriAvatar from './AiriAvatar';

export function useTasksTick() { const [, setN] = useState(0); return () => setN((x) => x + 1); }
export async function loadTasks(): Promise<any[]> { try { return await api.tasks(); } catch { return []; } }
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const formatBytes = (bytes: number | null | undefined) => {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes, unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
  return `${value.toFixed(unit > 0 && value < 10 ? 1 : 0)} ${units[unit]}`;
};

/* Botón ⛶ pantalla completa: pone SU panel en todo el monitor (igual que el Visor ⬡ Cuerpo 3D).
   Se usa en la cabecera principal de todas las sesiones; el ☰ del chat ya es global en la cabecera superior. */
function FullBtn({ title }: { title: string }) {
  const [full, setFull] = useState(false);
  useEffect(() => { const f = () => setFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);
  const toggle = async (e: any) => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await e.currentTarget.closest('.panel')?.requestFullscreen(); } catch { /* noop */ } };
  return <button type="button" className="fullbtn" onClick={toggle} title={full ? 'Salir de pantalla completa' : title} aria-label={title}>{full ? '⤡' : '⛶'}</button>;
}


export function SessionBuild({ onTask }: { onTask: () => void }) {
  const [backdrop, setBackdrop] = useState('');
  const [backdropFile, setBackdropFile] = useState<File | null>(null);
  const [currentModel, setCurrentModel] = useState<any>(null); // último 3D generado/editado (tarea generate-3d de esta sesión)
  const [generating3d, setGenerating3d] = useState(false);
  const [refName, setRefName] = useState('');
  const [exampleOn, setExampleOn] = useState(false); // ★ Ejemplo Airi (Cuerpo_Del_Chat_Airi/model_ligero.glb): referencia de calidad objetivo en el visor
  const [dogOn, setDogOn] = useState(false); // 🐶 Perro rapeo: ejemplo local Blender (Proyectos/_generados3d/perro-rap-3d) con rig + Rap_Beat_Loop; NO es reconstrucción IA
  const [villainOn, setVillainOn] = useState(false); // 🦹 Villano Cyberpunk (Alquimista): preset respaldo local Blender (villano-cyberpunk); NO es reconstrucción IA
  const [showCurrentModel, setShowCurrentModel] = useState(false);
  const [versions, setVersions] = useState<any[]>([]); // historial de versiones del modelo (recuperables)
  const [selectedId, setSelectedId] = useState('');
  const [clearedBefore, setClearedBefore] = useState(''); // LIMPIAR: ignora modelos anteriores a este instante (sin borrar archivos)
  const mapTaskModel = (t: any) => ({ taskId: t.id, url: t.result.url, name: t.result.name || t.prompt, engine: t.result.engine || t.result.providerLabel || '', stats: t.result.stats || null, formats: t.result.formats || null, projectId: t.result.projectId || t.params?.projectId || t.id });
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const tasks = await api.tasks('?type=generate-3d&sessionKind=build&limit=50');
        const gen = (tasks as any[]).filter((t) => t.type === 'generate-3d' && t.sessionKind === 'build');
        if (!alive) return;
        setGenerating3d(gen.some((t) => t.status === 'running' || t.status === 'queued'));
        const doneAll = gen.filter((t) => t.status === 'completed' && t.result?.url
          && !(t.params?.mode === 'generate' && (t.provider === 'blender-local' || /Blender local \(geometría procedural\)/i.test(String(t.result?.engine || t.result?.providerLabel || '')))));
        setVersions(doneAll);
        const pool = clearedBefore ? doneAll.filter((t) => String(t.createdAt || '') > clearedBefore) : doneAll;
        const done = selectedId ? pool.find((t) => t.id === selectedId) : pool[0];
        if (done) setCurrentModel((prev: any) => (prev?.taskId === done.id ? prev : mapTaskModel(done)));
      } catch { /* noop */ }
    };
    void poll();
    const iv = setInterval(() => void poll(), 3000);
    return () => { alive = false; clearInterval(iv); };
  }, [clearedBefore, selectedId]);
  const limpiarModelo = () => {
    setCurrentModel(null); setSelectedId(''); setExampleOn(false); setDogOn(false); setVillainOn(false); setShowCurrentModel(false); setClearedBefore(new Date().toISOString()); setRefName('');
    try { localStorage.removeItem('myia-ref3d'); localStorage.removeItem('myia-base3d'); } catch { /* noop */ }
  };
  const selectVersion = (id: string) => {
    setSelectedId(id);
    setShowCurrentModel(true);
    setExampleOn(false); setDogOn(false); setVillainOn(false);
    try { if (id) localStorage.setItem('myia-base3d', id); else localStorage.removeItem('myia-base3d'); } catch { /* noop */ }
    const t = versions.find((v) => v.id === id);
    if (t) setCurrentModel(mapTaskModel(t));
  };
  const viewerPanelRef = useRef<HTMLDivElement>(null);
  const [viewerFull, setViewerFull] = useState(false); // ⛶: visor a pantalla completa (todo el monitor)
  useEffect(() => { const onFs = () => setViewerFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', onFs); return () => document.removeEventListener('fullscreenchange', onFs); }, []);
  const toggleViewerFull = async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await viewerPanelRef.current?.requestFullscreen(); } catch { /* noop */ } };

  /* Estudio estilo Blender 5.3 (solo esta sesión): workspaces, outliner, propiedades, timeline, compositor, scripting y Supabase */
  const vizRef = useRef<any>({});
  const [ws, setWs] = useState('layout');
  const [propTab, setPropTab] = useState('render');
  const [engineMode, setEngineMode] = useState('eevee');
  const [bonesOn, setBonesOn] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [scrub, setScrub] = useState<number | null>(null);
  const [animInfo, setAnimInfo] = useState<any>(null);
  const [fx, setFx] = useState({ bloom: false, chroma: false, vignette: false, color: false });
  const [matState, setMatState] = useState({ color: '#ffffff', rough: 0.85, metal: 0, emission: 0 });
  const [appliedMat, setAppliedMat] = useState<any>(null);
  const [studioMsg, setStudioMsg] = useState('');
  const [priority, setPriority] = useState<any>({ geometry: 'auto', texture: 'auto', rig: 'auto' });
  const setPriorityGeo = (v: string) => setPriority((p: any) => { const n = { ...p, geometry: v }; try { localStorage.setItem('myia-3d-priority', JSON.stringify(n)); } catch { /* noop */ } return n; });
  const setPriorityTex = (v: string) => setPriority((p: any) => { const n = { ...p, texture: v }; try { localStorage.setItem('myia-3d-priority', JSON.stringify(n)); } catch { /* noop */ } return n; });
  useEffect(() => {
    localStorage.removeItem('myia-ref3d');
    localStorage.removeItem('myia-base3d');
    localStorage.removeItem('myia-3d-priority');
    setPriority({ geometry: 'auto', texture: 'auto', rig: 'auto' });
  }, []);
  useEffect(() => {
    const onModelReady = (event: Event) => {
      const detail = (event as CustomEvent<{ taskId?: string; task?: any }>).detail;
      const taskId = detail?.taskId;
      if (!taskId) return;
      setSelectedId(taskId);
      if (detail.task?.result?.url) setCurrentModel(mapTaskModel(detail.task));
      setShowCurrentModel(true);
      setExampleOn(false); setDogOn(false); setVillainOn(false);
      setAnimInfo(null);
      setScrub(null);
    };
    window.addEventListener('myia-build-model-ready', onModelReady);
    return () => window.removeEventListener('myia-build-model-ready', onModelReady);
  }, []);
  const downloadBedrock = async () => { if (!currentModel?.taskId) return; try { saveBlob(await api.bedrock3d(currentModel.taskId), 'MYIA_personaje.mcaddon'); } catch (e: any) { setStudioMsg('Bedrock: ' + e.message); } };
  const [scriptCode, setScriptCode] = useState("# MY_IA · Script bpy (Blender 5.3) — placeholders: __MODEL_GLB__ __OUT_GLB__ __OUT_BLEND__\nimport bpy\n\nbpy.ops.object.select_all(action='SELECT')\nbpy.ops.object.delete()\nbpy.ops.import_scene.gltf(filepath=\"__MODEL_GLB__\")\nfor ob in bpy.data.objects:\n    if ob.type == 'MESH':\n        mod = ob.modifiers.new('Subdivision', 'SUBSURF')\n        mod.levels = 2\nbpy.ops.wm.save_as_mainfile(filepath=\"__OUT_BLEND__\")\nbpy.ops.export_scene.gltf(filepath=\"__OUT_GLB__\", export_format='GLB', export_apply=True)\nprint('MY_IA script OK')\n");
  const fxStyle = [
    fx.bloom ? 'saturate(1.35) brightness(1.08)' : '',
    fx.chroma ? 'drop-shadow(2px 0 rgba(255,0,80,.35)) drop-shadow(-2px 0 rgba(0,255,255,.35))' : '',
    fx.color ? 'sepia(0.18) hue-rotate(8deg) contrast(1.06)' : '',
  ].filter(Boolean).join(' ');
  const applyWorkspace = (w: string) => {
    setWs(w);
    if (w === 'sculpting') { vizRef.current?.setShade?.('solid'); setPropTab('modifiers'); }
    else if (w === 'rigging') { vizRef.current?.setBones?.(true); setBonesOn(true); setPropTab('rigging'); }
    else if (w === 'shading') { vizRef.current?.setShade?.('material'); setPropTab('materials'); }
    else if (w === 'layout') { vizRef.current?.setShade?.('material'); setPropTab('render'); }
  };
  const chatSilent = async (prompt: string) => {
    setStudioMsg('⏳ Ejecutando en el motor 3D: ' + prompt);
    try {
      const r = await api.chat(prompt, 'build');
      if (r.task?.type === 'generate-3d' && r.task.status === 'completed') {
        localStorage.setItem('myia-base3d', r.task.id);
        window.dispatchEvent(new CustomEvent('myia-build-model-ready', { detail: { taskId: r.task.id, task: r.task } }));
      }
      setStudioMsg(String(r.reply || 'Hecho.').slice(0, 220)); onTask();
    }
    catch (e: any) { setStudioMsg('Error: ' + e.message); }
  };
  // Heurística de píxeles: neón verde/morado sobre ropa oscura (villano de referencia).
  // Solo decide el RESPALDO local si el motor externo no tiene clave; nunca finge reconstrucción IA.
  const villainPixelHint = async (file: File): Promise<boolean> => {
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const cv = document.createElement('canvas'); const W = 120;
      cv.width = W; cv.height = Math.max(1, Math.round(W * img.height / Math.max(1, img.width)));
      const ctx = cv.getContext('2d'); if (!ctx) return false;
      ctx.drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
      const data = ctx.getImageData(0, 0, cv.width, cv.height).data;
      let neon = 0, dark = 0, n = 0;
      for (let i = 0; i < data.length; i += 16) { const r = data[i], g = data[i + 1], b = data[i + 2]; n++; if ((g > 140 && g > r + 40 && g > b) || (r > 100 && b > 140 && b > g + 20)) neon++; if (r + g + b < 210) dark++; }
      return n > 0 && neon / n > 0.004 && dark / n > 0.25;
    } catch { return false; }
  };
  // Al importar: la imagen va DIRECTA al motor 3D activo (TRELLIS/Hunyuan según coordinador
  // Nemotron y prioridad del panel); el progreso se ve sobre el cubo vía generating3d.
  // Si el motor marca sin clave y la imagen es el villano neón, se activa el respaldo procedural.
  const autoSendImageTo3D = async (stored: string, file: File) => {
    setStudioMsg('⏳ Imagen enviada al motor 3D activo (TRELLIS.2-4B / Hunyuan3D-2.1 vía coordinador)…');
    const fallbackVillain = async (why: string) => {
      if (await villainPixelHint(file)) {
        setVillainOn(true); setExampleOn(false); setDogOn(false); setShowCurrentModel(false); setPlaying(true);
        setStudioMsg(`⚠ ${why} Respaldo inmediato: Villano Cyberpunk (Alquimista) en el visor (procedural local, no reconstrucción IA). Con clave TRELLIS o Hunyuan+ZeroGPU se reconstruirá desde tu imagen.`);
      } else {
        setStudioMsg(`⚠ ${why} Revisa Coordenador · Prioridad (TRELLIS/Hunyuan) o usa un preset del estudio.`);
      }
    };
    try {
      let priority: any = null; try { priority = JSON.parse(localStorage.getItem('myia-3d-priority') || 'null'); } catch { /* noop */ }
      const r = await api.chat('Convierte esta imagen en un modelo 3D de cuerpo completo centrado, con materiales PBR y esqueleto automático', 'build', undefined, { imagePaths: [stored], priority });
      if (r.task?.type === 'generate-3d' && r.task.status === 'completed' && r.task.result?.url) {
        localStorage.setItem('myia-base3d', r.task.id);
        window.dispatchEvent(new CustomEvent('myia-build-model-ready', { detail: { taskId: r.task.id, task: r.task } }));
        setStudioMsg('✅ Modelo 3D cargado y centrado en el visor (botón Huesos para el esqueleto).');
      } else {
        await fallbackVillain('El motor 3D externo no completó la reconstrucción (sin clave/proveedor o pendiente).');
      }
    } catch (e: any) {
      await fallbackVillain('El motor 3D externo no respondió (' + e.message + ').');
    }
    onTask();
  };
  const syncScene = async () => {
    if (!currentModel?.taskId) return;
    setStudioMsg('☁ Sincronizando con Supabase…');
    try { const r = await api.threeDSync(currentModel.taskId); setStudioMsg(r.synced ? `☁ Sincronizado en Supabase (modelos registrados · job ${r.jobId || '—'}${r.storage?.path ? ` · GLB en ${r.storage.bucket}/${r.storage.path}` : r.storage?.error ? ` · Storage: ${r.storage.error}` : ''})` : (r.reason || r.error || 'Sin sincronizar')); }
    catch (e: any) { setStudioMsg('Supabase: ' + e.message); }
  };
  const runBpy = async () => {
    if (!currentModel?.taskId) { setStudioMsg('Genera primero un modelo para aplicar el script.'); return; }
    setStudioMsg('⏳ Ejecutando script bpy en Blender local…');
    try { const r = await api.runScript(currentModel.taskId, scriptCode); setStudioMsg('Script aplicado: el nuevo modelo ya está en el visor.'); onTask(); void r; }
    catch (e: any) { setStudioMsg('Script: ' + e.message); }
  };
  const downloadPy = () => { const b = new Blob([scriptCode], { type: 'text/x-python' }); saveBlob(b, 'MY_IA_script_blender.py'); };

  const downloadViewerZip = async () => {
    if (villainOn) { try { saveBlob(await api.zipFiles(['_generados3d/villano-cyberpunk/modelo.glb', '_generados3d/villano-cyberpunk/proyecto.blend', '_generados3d/villano-cyberpunk/modelo.obj', '_generados3d/villano-cyberpunk/modelo.fbx', '_generados3d/villano-cyberpunk/instrucciones.txt']), 'Villano_Cyberpunk_Alquimista.zip'); return; } catch { /* sigue con el ZIP de tarea/local */ } }
    if (dogOn) { try { saveBlob(await api.zipFiles(['_generados3d/perro-rap-3d/modelo.glb', '_generados3d/perro-rap-3d/proyecto.blend', '_generados3d/perro-rap-3d/modelo.obj', '_generados3d/perro-rap-3d/modelo.fbx']), 'Perro_Rap_3D.zip'); return; } catch { /* sigue con el ZIP de tarea/local */ } }
    if (currentModel?.taskId) { try { saveBlob(await api.threeDZip(currentModel.taskId), 'MYIA_modelo3d.zip'); return; } catch { /* sigue con el ZIP local */ } }
    const zip = new JSZip();
    zip.file('README_VISOR.txt', 'MY_IA · Visor Cuerpo 3D\n\nEscena 3D del visor con rejilla y ejes. La imagen importada se incluye en este ZIP si la has elegido.');
    try { zip.file('airi-poster.jpg', await (await fetch('airi/poster.jpg')).blob()); } catch { /* noop */ }
    if (backdropFile) zip.file('importada-' + backdropFile.name, backdropFile);
    saveBlob(await zip.generateAsync({ type: 'blob' }), 'MY_IA_cuerpo3d.zip');
  };

  const stats = showCurrentModel ? currentModel?.stats || null : null;
  const outlinerItems: { icon: string; label: string }[] = [
    { icon: '🎬', label: 'Colección · Escena' },
    ...(stats?.meshNames || []).map((n: string) => ({ icon: '⬡', label: n })),
    ...(stats?.skins ? [{ icon: '🦴', label: 'Armature (rig)' }] : []),
    ...(stats?.animationNames || []).map((n: string) => ({ icon: '🎞️', label: `Animación · ${n}` })),
    ...(stats?.materialNames || []).map((n: string) => ({ icon: '●', label: n })),
    { icon: '📷', label: 'Cámara de escena' },
    { icon: '💡', label: 'Luz de estudio' },
    ...(showCurrentModel || exampleOn || dogOn || villainOn ? [] : [{ icon: '🧊', label: 'Cubo inicial' }]),
  ];

  return (
    <div className="build-session">
      <div className="panel" ref={viewerPanelRef}>
        <div className="viewer-head">
          <h2>⬡ Visor Cuerpo 3D</h2>
          <button type="button" className="fullbtn" onClick={() => void toggleViewerFull()} title={viewerFull ? 'Salir de pantalla completa' : 'Ver el Visor Cuerpo 3D en toda la pantalla'} aria-label="Ver el Visor Cuerpo 3D en toda la pantalla">{viewerFull ? '⤡' : '⛶'}</button>
        </div>
        <div className="ws-tabs" role="tablist" aria-label="Espacios de trabajo (como Blender)">
          {[['layout', 'Layout'], ['sculpting', 'Sculpting'], ['rigging', 'Rigging & Animación'], ['shading', 'Shading & Nodos'], ['compositing', 'Compositing'], ['scripting', 'Scripting (bpy)']] .map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={ws === k} className={ws === k ? 'on' : 'ghost'} onClick={() => applyWorkspace(k)}>{l}</button>
          ))}
        </div>
        {ws === 'compositing' ? (
          <div className="fx-row" aria-label="Pila de efectos en vivo">
            <span className="hint" style={{ margin: 0 }}>Compositor en vivo:</span>
            <button type="button" className={fx.bloom ? '' : 'ghost'} onClick={() => setFx((f) => ({ ...f, bloom: !f.bloom }))}>Bloom/Glare</button>
            <button type="button" className={fx.chroma ? '' : 'ghost'} onClick={() => setFx((f) => ({ ...f, chroma: !f.chroma }))}>Aberración cromática</button>
            <button type="button" className={fx.vignette ? '' : 'ghost'} onClick={() => setFx((f) => ({ ...f, vignette: !f.vignette }))}>Viñeta</button>
            <button type="button" className={fx.color ? '' : 'ghost'} onClick={() => setFx((f) => ({ ...f, color: !f.color }))}>Corrección de color</button>
          </div>
        ) : null}
        <div className="studio-grid">
          <div className="studio-center">
            <div className="viewer-frame">
              <div className="viewer-tall"><AiriAvatar speaking={false} listening mood="idle" backdropImage={backdrop} initial3d cube model3d={exampleOn ? 'airi/model.glb' : villainOn ? '/api/files/download?path=_generados3d%2Fvillano-cyberpunk%2Fmodelo.glb' : dogOn ? '/api/files/download?path=_generados3d%2Fperro-rap-3d%2Fmodelo.glb' : showCurrentModel ? (currentModel?.url || '') : ''} animPlaying={playing} scrub={scrub} onAnimInfo={(n, d) => setAnimInfo({ name: n, dur: d })} matProps={appliedMat} engineMode={engineMode} fxStyle={fxStyle} ctlRef={vizRef} /></div>
              {fx.vignette ? <div className="vignette" aria-hidden="true" /> : null}
              {generating3d ? <div className="gen-overlay" role="status">⏳ Generando en el motor 3D…<span>el modelo aparecerá centrado sobre el Cubo inicial</span></div> : null}
            </div>
            <div className="timeline" aria-label="Línea de tiempo de animación">
              <button type="button" className="mini" onClick={() => { if (!playing) setScrub(null); setPlaying((p) => !p); }} title={playing ? 'Pausar' : 'Reproducir'} aria-label="Reproducir o pausar animación">{playing ? '⏸' : '▶'}</button>
              <input type="range" min={0} max={100} value={scrub != null ? Math.round(scrub * 100) : 0} disabled={!animInfo} onChange={(e) => { setPlaying(false); setScrub(Number(e.target.value) / 100); }} aria-label="Fotograma (scrub)" style={{ flex: 1 }} />
              <span className="hint" style={{ margin: 0 }}>{animInfo ? `${animInfo.name} · ${animInfo.dur.toFixed(1)}s` : 'Sin animación en el modelo actual'}</span>
            </div>
            <div className="viewer-actions">
              <label className="import-btn">Importar Imagen
                <input className="hidden-file" type="file" accept="image/*" aria-label="Importar imagen de fondo y referencia para el chat 3D" onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; setBackdropFile(f); setBackdrop(URL.createObjectURL(f)); void (async () => { try { const up = await api.upload([f], 'build3d'); const stored = up.files?.[0]?.stored; if (stored) { localStorage.setItem('myia-ref3d', JSON.stringify({ path: stored, name: f.name })); setRefName(f.name); void autoSendImageTo3D(stored, f); } } catch { /* la vista previa local sigue funcionando; el respaldo se activa al describirla en el chat */ } })(); }} /></label>
              <button type="button" className="ghost" onClick={limpiarModelo} title="Quita el modelo del visor y vuelve al cubo inicial (no borra archivos ni claves)">🧹 LIMPIAR</button>
              <button type="button" className={showCurrentModel && !exampleOn ? '' : 'ghost'} disabled={!currentModel} onClick={() => { const next = !showCurrentModel; setExampleOn(false); setDogOn(false); setVillainOn(false); setShowCurrentModel(next); setAnimInfo(null); setScrub(null); if (next && currentModel?.taskId) { setSelectedId(currentModel.taskId); localStorage.setItem('myia-base3d', currentModel.taskId); } else { setSelectedId(''); localStorage.removeItem('myia-base3d'); } }} title={showCurrentModel ? 'Volver al cubo inicial' : 'Mostrar en el visor el modelo generado actualmente'}>{showCurrentModel && !exampleOn ? '🧊 Ver cubo' : '⬡ Modelo actual'}</button>
              <button type="button" className={exampleOn ? '' : 'ghost'} onClick={() => { setExampleOn((v) => !v); setDogOn(false); setVillainOn(false); setShowCurrentModel(false); setAnimInfo(null); setScrub(null); }} title="Mostrar el ejemplo de personaje Airi">★ Ejemplo Airi</button>
              <button type="button" className={dogOn ? '' : 'ghost'} onClick={() => { setDogOn((v) => !v); setVillainOn(false); setExampleOn(false); setShowCurrentModel(false); setAnimInfo(null); setScrub(null); setPlaying(true); }} title="Mostrar el perro rapeo de ejemplo local (Blender): rig Armature + animación Rap_Beat_Loop en la timeline">🐶 Perro rapeo</button>
              <button type="button" className={villainOn ? '' : 'ghost'} onClick={() => { setVillainOn((v) => !v); setDogOn(false); setExampleOn(false); setShowCurrentModel(false); setAnimInfo(null); setScrub(null); setPlaying(true); }} title="Mostrar el Villano Cyberpunk (Alquimista) de respaldo local (Blender): gabardina, armadura neón, ojo cibernético, brazo mecánico y frasco; rig + Villain_Presentation">🦹 Villano Cyberpunk</button>
              <button type="button" className="ghost" onClick={() => void syncScene()} title="Guardar registro del modelo y subir el GLB a Supabase (myia-files) si hay service key">☁ Supabase</button>
          <button type="button" className="ghost" disabled={!currentModel} onClick={() => void downloadBedrock()} title="Paquete Minecraft Bedrock (.mcaddon) con entidad/textura desde los colores de este personaje (geometría Bedrock simplificada)">⛏ Bedrock</button>
              <button type="button" className="download-btn" onClick={() => void downloadViewerZip()}>⬇ Descargar .ZIP</button>
            </div>
            {studioMsg ? <p className="hint" style={{ marginTop: 8 }}>{studioMsg}</p> : null}
            {generating3d ? <p className="hint" style={{ marginTop: 8 }}>⏳ Generando modelo 3D… el motor está construyendo la geometría (sin avance parcial disponible)</p> : null}
            {exampleOn ? <p className="hint" style={{ marginTop: 8 }}>★ Ejemplo de calidad objetivo: <b>Airi</b> (`Cuerpo_Del_Chat_Airi/model_ligero.glb`) — malla GLB completa con textura realista, cuerpo entero y proporciones correctas. Así deben verse los personajes generados; al volver a pulsar ★ o LIMPIAR regresa tu modelo/cubo.</p> : null}
            {dogOn ? <p className="hint" style={{ marginTop: 8 }}>🐶 <b>Perro rapeo</b> (ejemplo local Blender, carpeta <b>Perro_Rap_3D</b>): hocico, orejas caídas, gorra hacia atrás, auriculares con micrófono, cadena dorada y cola sobre el rig <b>Armature_Rig</b> (13 huesos). La timeline reproduce <b>Rap_Beat_Loop</b>: cabeceo intenso, rebote de caderas y bombeo de brazos. Es geometría procedural local verificada (37 mallas · 12 materiales), no una reconstrucción IA; para IA con imagen usa prioridad Hunyuan3D/TRELLIS en el coordinador.</p> : null}
            {villainOn ? <p className="hint" style={{ marginTop: 8 }}>🦹 <b>Villano Cyberpunk (Alquimista)</b> (respaldo procedural local Blender, carpeta <b>villano-cyberpunk</b>): gabardina negra larga con cuello alto, armadura gris oscuro con circuitos neón verde <b>#22c55e</b> y morado <b>#a855f7</b>, ojo cibernético morado con placa metálica, brazo izquierdo mecánico plateado con garras y frasco brillante verde/morado en la mano derecha, sobre el rig <b>Armature</b> (13 huesos; botón Huesos). La timeline reproduce <b>Villain_Presentation</b>: alza el frasco hacia ti con el brazo robótico en tensión. Geometría procedural verificada (66 mallas · materiales emisivos neón), no una reconstrucción IA — con clave TRELLIS o Hunyuan+ZeroGPU, importar la imagen lo reconstruye directamente y el autorrig añade el esqueleto.</p> : null}
            {currentModel && showCurrentModel ? <p className="hint" style={{ marginTop: 8 }}>Modelo actual: <b>{currentModel.name}</b> · {currentModel.engine}{currentModel.formats?.length ? ` · ZIP: ${currentModel.formats.map((f: string) => `.${f.toLowerCase()}`).join(', ')}` : ' · descarga del proyecto en ZIP'}{stats ? ` · ${stats.meshes} mallas${Number.isFinite(stats.vertices) ? ` · ${stats.vertices} vértices` : ''}${Number.isFinite(stats.triangles) ? ` · ${stats.triangles} triángulos` : ''}${Number.isFinite(stats.materials) ? ` · ${stats.materials} materiales` : ''}${Number.isFinite(stats.textures) ? ` · ${stats.textures} texturas` : ''}${stats.skins ? ` · rig ${stats.joints} huesos` : ' · sin rig'}${stats.animations ? ` · ${stats.animations} animación(es)` : ''}` : ''}</p> : null}
            {versions.length > 1 && currentModel && showCurrentModel ? (
              <p className="hint">Versión: <select value={currentModel.taskId} onChange={(e) => selectVersion(e.target.value)} aria-label="Versión anterior del modelo" style={{ width: 'auto', display: 'inline-block', maxWidth: 330 }}>{versions.map((t) => <option key={t.id} value={t.id}>{String(t.result?.name || t.prompt || '').slice(0, 46)}</option>)}</select> (las ediciones del chat continúan desde la versión elegida)</p>
            ) : null}
            {refName ? <p className="hint">Referencia: {refName} — descríbela en el chat («convierte esta imagen en un gato 3D») y la usaré como referencia visual.</p> : null}
          </div>
          <aside className="studio-rail">
            <div className="outliner" aria-label="Coordinador de modelos: prioridad de ejecución">
              <div className="rail-title">Coordinador · Prioridad</div>
              <label>Reconstrucción 3D</label>
              <select value={priority.geometry} onChange={(e) => setPriorityGeo(e.target.value)} aria-label="Modelo prioritario de reconstrucción 3D">
                <option value="auto">Automático (runtime propio disponible)</option>
                <option value="hunyuan3d">Hunyuan3D-2.1 (Hugging Face; puede requerir PRO)</option>
                <option value="trellis">TRELLIS.2 (proveedor externo; puede tener coste)</option>
                <option value="blender">Blender local (solo editar/exportar)</option>
              </select>
              <label>Texturas / materiales</label>
              <select value={priority.texture} onChange={(e) => setPriorityTex(e.target.value)} aria-label="Prioridad de texturas y materiales">
                <option value="auto">Automático</option>
                <option value="blender">Blender local</option>
              </select>
              <p className="hint">El runtime propio recibe la instrucción y hasta 4 referencias; texto→3D depende de que lo admita. TRELLIS/Hunyuan externos requieren imagen y usan solo la primera; Hunyuan la envía a Hugging Face y puede requerir PRO. TRELLIS puede tener coste. Blender solo edita/exporta.</p>
            </div>
            <div className="outliner" aria-label="Outliner de la escena">
              <div className="rail-title">Outliner · Escena</div>
              <ul>
                {outlinerItems.slice(0, 18).map((it, i) => <li key={i}><span aria-hidden="true">{it.icon}</span> {it.label}</li>)}
                {outlinerItems.length > 18 ? <li className="hint" style={{ margin: 0 }}>… y {outlinerItems.length - 18} más</li> : null}
              </ul>
            </div>
            <div className="props" aria-label="Propiedades">
              <div className="props-tabs" role="tablist" aria-label="Propiedades (como Blender)">
                {[['render', '🎨 Render'], ['modifiers', '🧩 Modif.'], ['materials', '⬢ Materiales'], ['rigging', '🦴 Rigging'], ['physics', '🌊 Físicas']].map(([k, l]) => (
                  <button key={k} type="button" role="tab" aria-selected={propTab === k} className={propTab === k ? 'on' : 'ghost'} onClick={() => setPropTab(k)}>{l}</button>
                ))}
              </div>
              <div className="props-body">
                {propTab === 'render' ? (<>
                  <label>Motor (estilo)</label>
                  <select value={engineMode} onChange={(e) => { setEngineMode(e.target.value); vizRef.current?.setEngine?.(e.target.value); }} aria-label="Motor de renderizado">
                    <option value="eevee">EEVEE (tiempo real)</option>
                    <option value="cycles">Cycles (fotorrealista + tono ACES)</option>
                  </select>
                  <p className="hint">El render PNG se descarga con 📷 en la barra de vistas del visor.</p>
                </>) : null}
                {propTab === 'modifiers' ? (<>
                  <p className="hint" style={{ marginTop: 0 }}>Se aplican con el motor Blender local (reexporta el modelo):</p>
                  <div className="row" style={{ marginTop: 0 }}>
                    <button type="button" disabled={generating3d || !currentModel} onClick={() => void chatSilent('Agrega un modificador Subdivision a toda la malla')}>Subdivision Surface</button>
                    <button type="button" className="ghost" disabled={generating3d || !currentModel} onClick={() => void chatSilent('Agrega un espejo Mirror en X a la malla')}>Mirror</button>
                    <button type="button" className="ghost" disabled={generating3d || !currentModel} onClick={() => void chatSilent('Agrega una onda Wave a la malla')}>Ondas (Wave)</button>
                  </div>
                  <p className="hint">Boolean/Solidify/Multires avanzados: en Blender local (descarga el .py en Scripting).</p>
                </>) : null}
                {propTab === 'materials' ? (<>
                  <label>Color base (Principled)</label>
                  <input type="color" value={matState.color} onChange={(e) => setMatState((m) => ({ ...m, color: e.target.value }))} aria-label="Color base del material" />
                  <label>Rugosidad: {matState.rough.toFixed(2)}</label>
                  <input type="range" min={0} max={1} step={0.05} value={matState.rough} onChange={(e) => setMatState((m) => ({ ...m, rough: Number(e.target.value) }))} aria-label="Rugosidad" />
                  <label>Metalicidad: {matState.metal.toFixed(2)}</label>
                  <input type="range" min={0} max={1} step={0.05} value={matState.metal} onChange={(e) => setMatState((m) => ({ ...m, metal: Number(e.target.value) }))} aria-label="Metalicidad" />
                  <label>Emisión neón: {matState.emission.toFixed(1)}</label>
                  <input type="range" min={0} max={2} step={0.1} value={matState.emission} onChange={(e) => setMatState((m) => ({ ...m, emission: Number(e.target.value) }))} aria-label="Emisión neón" />
                  <button type="button" onClick={() => setAppliedMat({ ...matState })} disabled={!currentModel && !exampleOn && !dogOn && !villainOn}>Aplicar material</button>
                  <p className="hint">Dispersión/iridiscencia de Cycles y mapas PBR externos: en el visor web se aproximan con emisión/roughness; el cálculo completo va en Blender.</p>
                </>) : null}
                {propTab === 'rigging' ? (<>
                  <button type="button" className={bonesOn ? '' : 'ghost'} onClick={() => { const v = !bonesOn; setBonesOn(v); vizRef.current?.setBones?.(v); }}>🦴 Mostrar huesos</button>
                  <p className="hint">{stats?.boneNames?.length ? `Huesos: ${stats.boneNames.join(', ')}` : 'Sin rig en el modelo actual (los humanoides generados sí llevan rig).'}</p>
                  <div className="row" style={{ marginTop: 0 }}>
                    <button type="button" className="ghost" disabled={generating3d || !currentModel} onClick={() => void chatSilent('Haz que camine')}>Caminar</button>
                    <button type="button" className="ghost" disabled={generating3d || !currentModel} onClick={() => void chatSilent('Haz que mueva los brazos')}>Mover brazos</button>
                    <button type="button" className="ghost" disabled={generating3d || !currentModel} onClick={() => void chatSilent('Haz que salude con la mano')}>Saludar</button>
                  </div>
                  <p className="hint">Rig FK exportado en GLB/FBX; IK completo se prepara en Blender (descarga el .blend del ZIP).</p>
                </>) : null}
                {propTab === 'physics' ? (<>
                  <button type="button" className="ghost" disabled={generating3d || !currentModel} onClick={() => void chatSilent('Agrega una onda Wave a la malla')}>🌊 Ondas (Wave)</button>
                  <p className="hint">Telas/fluidos/humo/partículas se simulan y hornean en Blender local (motor de producción); aquí se aplica el modificador Wave real y el resto va en el .blend descargable.</p>
                </>) : null}
              </div>
            </div>
          </aside>
        </div>
        {ws === 'scripting' ? (
          <div className="panel" style={{ marginTop: 12 }}>
            <h3>Scripting · Python (bpy) para Blender 5.3</h3>
            <p className="hint">Edita el guion (los marcadores __MODEL_GLB__/__OUT_GLB__/__OUT_BLEND__ los pone el servidor), descárgalo o ejecútalo aquí contra tu modelo actual en Blender local.</p>
            <textarea className="script-box" value={scriptCode} onChange={(e) => setScriptCode(e.target.value)} rows={9} spellCheck={false} aria-label="Código Python bpy" />
            <div className="row" style={{ marginTop: 8 }}>
              <button type="button" onClick={() => void runBpy()} disabled={!currentModel || generating3d}>▶ Ejecutar en Blender local</button>
              <button type="button" className="ghost" onClick={downloadPy}>⬇ Descargar .py</button>
              <button type="button" className="ghost" onClick={() => { try { void navigator.clipboard.writeText(scriptCode); setStudioMsg('Guion copiado al portapapeles.'); } catch { setStudioMsg('No se pudo copiar (portapapeles no disponible).'); } }}>⧉ Copiar</button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ---------------- SESIÓN APP 3D · Aplicaciones y juegos 3D descargables ---------------- */
/* Marco tipo editor (Windsurf/VS Code) para las sesiones APP 3D e Inyectar Código:
   barra de menús + rail de iconos + bienvenida con tarjetas + recientes + barra de estado.
   Solo PRESENTACIÓN: las funciones existentes van dentro como children, intactas. */
function IdeShell({ pill, menu, rail, welcome, actions, recent, statusLeft, children }: {
  pill: string;
  menu: { label: string; targetId?: string; onClick?: () => void }[];
  rail: { icon: string; label: string; targetId?: string }[];
  welcome: string;
  actions: { icon: string; label: string; desc?: string; onClick: () => void; primary?: boolean }[];
  recent?: React.ReactNode;
  statusLeft?: React.ReactNode;
  children: React.ReactNode;
}) {
  const go = (id?: string) => { if (id) document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  return (
    <div className="ide-shell">
      <div className="ide-menu" role="menubar" aria-label="Menú del editor">
        <span className="ide-logo" aria-hidden="true">⬡</span>
        {menu.map((m) => <button key={m.label} type="button" className="ide-menubtn" onClick={() => { if (m.onClick) m.onClick(); else go(m.targetId); }}>{m.label}</button>)}
        <span className="ide-pill">{pill}</span>
        <span style={{ flex: 1 }} />
        <span className="ide-agent">Agent Editor</span>
        <span className="ide-up">MY_IA · v1.4.0</span>
      </div>
      <div className="ide-body">
        <nav className="ide-rail" aria-label="Accesos del editor">
          {rail.map((r) => <button key={r.label} type="button" className="ide-railbtn" title={r.label} aria-label={r.label} onClick={() => go(r.targetId)}>{r.icon}</button>)}
          <span style={{ flex: 1 }} />
          <button type="button" className="ide-railbtn" title="Ajustes (arriba a la derecha)" aria-label="Ajustes" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>⚙</button>
        </nav>
        <div className="ide-center">
          <div className="ide-welcome">
            <svg className="ide-mark" viewBox="0 0 120 60" aria-hidden="true"><defs><linearGradient id="ideGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#2ef2b3" /><stop offset="1" stopColor="#0aa896" /></linearGradient></defs><path d="M8 48 L28 12 L44 40 L60 10 L76 40 L92 12 L112 48" fill="none" stroke="url(#ideGrad)" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" /></svg>
            <h2>{welcome}</h2>
            <div className="ide-actions">
              {actions.map((a) => (
                <button key={a.label} type="button" className={`ide-action${a.primary ? ' primary' : ''}`} onClick={a.onClick}>
                  <span className="ide-action-icon" aria-hidden="true">{a.icon}</span>
                  <span>{a.label}</span>
                  {a.desc ? <small>{a.desc}</small> : null}
                </button>
              ))}
            </div>
            {recent ? <div className="ide-recent">{recent}</div> : null}
          </div>
          <div className="ide-content">{children}</div>
        </div>
      </div>
      <div className="ide-status">
        <span>{statusLeft}</span>
        <span style={{ flex: 1 }} />
        <span>MY_IA · Agent Editor</span>
      </div>
    </div>
  );
}

export function SessionApp3d({ onTask }: { onTask: () => void }) {
  const [name, setName] = useState('Mi app 3D');
  const [engine, setEngine] = useState('unity');
  const [genre, setGenre] = useState('aventura');
  const [players, setPlayers] = useState(1);
  const [controls, setControls] = useState<string[]>(['teclado+raton']);
  const [mc, setMc] = useState({ name: 'Aventuras MY_IA', creatureName: 'Guardián Sombrío', identifier: 'guardian_sombrio', health: 40, damage: 5, color: '#4080ff', hostile: true });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [recentProjects, setRecentProjects] = useState<any[]>([]);
  useEffect(() => { void (async () => { try { setRecentProjects(((await api.projects()) as any[]).filter((p) => p.sessionKind === 'app3d')); } catch { /* noop */ } })(); }, []);
  const scrollToId = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const toggleControl = (c: string) => setControls((s) => s.includes(c) ? s.filter((x) => x !== c) : [...s, c]);
  const create = async () => {
    setErr(''); setMsg('');
    try { const p = await api.createProject({ name, kind: 'game', engine, genre, controls, players, sessionKind: 'app3d' }); setMsg(`Proyecto creado: ${p.name} en tu carpeta Proyectos\\${p.folder}`); onTask(); }
    catch (e: any) { setErr(e.message); }
  };
  const skeleton = async (eng: string) => {
    setErr('');
    try { const b = await api.skeleton({ projectName: name, engine: eng, genre, controls, players }); saveBlob(b, `${name.replace(/[^a-z0-9]+/gi, '_')}-${eng}.zip`); setMsg('Esqueleto descargado (ZIP real).'); onTask(); }
    catch (e: any) { setErr(e.message); }
  };
  const minecraft = async (format?: string) => {
    setErr('');
    try { const b = await api.minecraft(format ? { ...mc, format } : mc); saveBlob(b, format === 'mcpack' ? `${mc.identifier}_rp.mcpack` : `${mc.identifier}.mcaddon`); setMsg(format === 'mcpack' ? 'Resource pack .mcpack descargado (solo RP).' : 'Complemento .mcaddon descargado. Ábrelo con Minecraft Bedrock instalado para importarlo.'); onTask(); }
    catch (e: any) { setErr(e.message); }
  };
  return (
    <IdeShell
      pill="📦 APP 3D"
      welcome="Welcome to APP 3D"
      menu={[
        { label: 'Archivo', targetId: 'app3d-form' },
        { label: 'Ver', targetId: 'app3d-mc' },
        { label: 'Ejecutar', onClick: () => void skeleton('unity') },
        { label: 'Terminal', targetId: 'app3d-mc' },
        { label: 'Ayuda', targetId: 'app3d-form' },
      ]}
      rail={[
        { icon: '🗂', label: 'Proyecto', targetId: 'app3d-form' },
        { icon: '⬡', label: 'Cuerpo 3D (arriba)', targetId: 'app3d-form' },
        { icon: '⛏', label: 'Minecraft Bedrock', targetId: 'app3d-mc' },
        { icon: '▦', label: 'Complemento', targetId: 'app3d-mc' },
        { icon: '▶', label: 'Esqueleto Unity', targetId: 'app3d-form' },
      ]}
      actions={[
        { icon: '＋', label: 'Nuevo proyecto', desc: 'Definir nombre, motor y controles', primary: true, onClick: () => scrollToId('app3d-form') },
        { icon: '⬇', label: 'Esqueleto Unity', desc: 'Proyecto .zip descargable', onClick: () => void skeleton('unity') },
        { icon: '🌐', label: 'Juego web', desc: 'HTML5 jugable (.zip)', onClick: () => void skeleton('web') },
        { icon: '▦', label: 'APP 3D Workspace', desc: 'Controles y jugadores abajo', onClick: () => scrollToId('app3d-form') },
        { icon: '📁', label: 'Abrir carpeta', desc: 'Tus proyectos en Proyectos', onClick: () => scrollToId('app3d-recent') },
      ]}
      recent={(
        <div id="app3d-recent">
          <div className="ide-recent-head"><span>Recent</span><button type="button" className="qwen-link" onClick={() => scrollToId('app3d-form')}>Open folder</button></div>
          <div className="ide-recent-box">
            {recentProjects.length ? recentProjects.slice(0, 5).map((p: any) => (
              <button key={p.id} type="button" className="ide-recent-row" onClick={() => { setName(p.name); if (p.engine) setEngine(p.engine); if (p.genre) setGenre(p.genre); scrollToId('app3d-form'); }}>
                <span>📦</span><b>{p.name}</b><small>{p.engine || ''} · {p.genre || ''} · {String(p.createdAt || '').slice(0, 10)}</small>
              </button>
            )) : <div className="ide-recent-empty"><span aria-hidden="true">🗂</span><span>Sin proyectos recientes</span></div>}
          </div>
        </div>
      )}
      statusLeft={<>{err ? '✕ 1' : '✕ 0'} · ⚠ 0 · {recentProjects.length} proyecto(s)</>}
    >
      <div className="panel" id="app3d-form">
        <div className="viewer-head"><h2>📦 APP 3D | Aplicaciones y juegos 3D</h2><FullBtn title="Ver APP 3D en toda la pantalla" /></div>
        <p>Aquí construyes la app o juego 3D descargable; los modelos tridimensionales se crean en <b>⬡ Cuerpo 3D</b> (visor + chat). Unity 6 y Blender se usan si están detectados (Inyectar Código).</p>
        {err ? <div className="err">{err}</div> : null}{msg ? <div className="notice">{msg}</div> : null}
        <div className="grid2">
          <div>
            <label>Nombre de la app / juego</label><input value={name} onChange={(e) => setName(e.target.value)} />
            <label>Motor / destino</label><select value={engine} onChange={(e) => setEngine(e.target.value)}><option value="unity">Unity 6 (6000.6.12f1)</option><option value="web">Web (HTML5 jugable)</option><option value="android">Android APK (plantilla Gradle)</option></select>
            <label>Género</label><select value={genre} onChange={(e) => setGenre(e.target.value)}>{['aventura', 'rpg', 'estrategia', 'supervivencia', 'terror', 'fantasia', '2d', '3d', 'mundo-abierto', 'mascotas', 'criaturas', 'multijugador'].map((g) => <option key={g} value={g}>{g}</option>)}</select>
          </div>
          <div>
            <label>Controles</label>
            <div className="chips">{['teclado', 'raton', 'teclado+raton', 'mando', 'tactil', 'personalizado'].map((c) => <button type="button" key={c} className={`chip ${controls.includes(c) ? 'on' : ''}`} onClick={() => toggleControl(c)}>{c}</button>)}</div>
            <label>Jugadores</label>
            <div className="chips">{[1, 2, 4].map((n) => <button type="button" key={n} className={`chip ${players === n ? 'on' : ''}`} onClick={() => setPlayers(n)}>{n === 1 ? '1 jugador' : n === 2 ? '2 jugadores' : '4 jugadores (si el diseño lo permite)'}</button>)}</div>
            <div className="notice">Multijugador en red requiere la infraestructura/servidor del juego; el esqueleto local es 1–4 en el mismo equipo. La compatibilidad 32/64 bits se verifica según el motor al exportar (Unity → Windows x64).</div>
          </div>
        </div>
        <div className="row" style={{ marginTop: 8 }}>
          <button type="button" onClick={() => void create()}>Crear proyecto</button>
          <button type="button" className="ghost" onClick={() => void skeleton('unity')}>⬇ Esqueleto Unity (.zip)</button>
          <button type="button" className="ghost" onClick={() => void skeleton('web')}>⬇ Juego web jugable (.zip)</button>
          <button type="button" className="ghost" onClick={() => void skeleton('android')}>⬇ Proyecto Android APK (.zip)</button>
        </div>
      </div>
      <div className="panel" style={{ marginTop: 14 }} id="app3d-mc">
        <h2>⛏️ Complemento Minecraft Bedrock (.mcaddon real)</h2>
        <div className="grid2">
          <div>
            <label>Nombre del addon</label><input value={mc.name} onChange={(e) => setMc({ ...mc, name: e.target.value })} />
            <label>Nombre de la criatura</label><input value={mc.creatureName} onChange={(e) => setMc({ ...mc, creatureName: e.target.value })} />
            <label>Identificador (a_z, 0-9, _)</label><input value={mc.identifier} onChange={(e) => setMc({ ...mc, identifier: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') })} />
          </div>
          <div>
            <label>Salud (HP)</label><input type="number" min={1} max={500} value={mc.health} onChange={(e) => setMc({ ...mc, health: Number(e.target.value) })} />
            <label>Daño de ataque</label><input type="number" min={0} max={100} value={mc.damage} onChange={(e) => setMc({ ...mc, damage: Number(e.target.value) })} />
            <label>Color de textura (hex)</label><input value={mc.color} onChange={(e) => setMc({ ...mc, color: e.target.value })} />
            <label>Comportamiento</label><select value={mc.hostile ? 'hostil' : 'pacifica'} onChange={(e) => setMc({ ...mc, hostile: e.target.value === 'hostil' })}><option value="hostil">Hostil (ataca)</option><option value="pacifica">Pacífica (deambula)</option></select>
          </div>
        </div>
        <button type="button" style={{ marginTop: 10 }} onClick={() => void minecraft()}>⬇ Generar y descargar .mcaddon</button>{' '}
        <button type="button" className="ghost" onClick={() => void minecraft('mcpack')}>⬇ Solo .mcpack (RP)</button>
        <p className="hint">Incluye BP+RP con manifiestos validados, entidad, huevo de aparición, receta, textura PNG generada y README. No se modifica ningún mundo: para trabajar sobre un mundo tuyo, haz primero una copia.</p>
      </div>
    </IdeShell>
  );
}

/* ---------------- SESIÓN CUERPO MINECRAFT · Personajes y paquetes Bedrock ---------------- */
export function SessionMinecraft({ onTask }: { onTask: () => void }) {
  const [mc, setMc] = useState({ name: 'Aventuras MY_IA', creatureName: 'Guardián Sombrío', identifier: 'guardian_sombrio', health: 40, damage: 5, color: '#4080ff', hostile: true });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastModel, setLastModel] = useState<any>(null);
  const [showCurrentModel, setShowCurrentModel] = useState(false);
  useEffect(() => {
    let alive = true;
    const poll = async () => { try { const tasks = await api.tasks(); const done = (tasks as any[]).find((t) => t.type === 'generate-3d' && ['build', 'minecraft'].includes(t.sessionKind) && t.status === 'completed' && t.result?.url); if (alive && done) setLastModel({ taskId: done.id, url: done.result.url, name: done.result.name || done.prompt }); } catch { /* noop */ } };
    void poll();
    const iv = setInterval(() => void poll(), 4000);
    return () => { alive = false; clearInterval(iv); };
  }, []);
  const addon = async (format?: string) => {
    setErr(''); setMsg(''); setBusy(true);
    try { const b = await api.minecraft(format ? { ...mc, format } : mc); saveBlob(b, format === 'mcpack' ? `${mc.identifier}_rp.mcpack` : `${mc.identifier}.mcaddon`); setMsg(format === 'mcpack' ? 'Resource pack .mcpack descargado (solo RP). Ábrelo con Minecraft Bedrock para importarlo.' : 'Complemento .mcaddon descargado (BP+RP validados). Tu mundo original no se ha modificado.'); onTask(); }
    catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };
  const bedrockFromModel = async () => {
    if (!lastModel?.taskId) return;
    setErr(''); setMsg('');
    try { saveBlob(await api.bedrock3d(lastModel.taskId), 'MYIA_personaje.mcaddon'); setMsg('Paquete Bedrock de este personaje descargado (.mcaddon).'); onTask(); }
    catch (e: any) { setErr(e.message); }
  };
  return (
    <div className="minecraft-session">
      <div className="panel minecraft-panel">
        <div className="viewer-head"><h2>🧊 Cuerpo Minecraft | Personajes Bedrock</h2><FullBtn title="Ver Cuerpo Minecraft en toda la pantalla" /></div>
        {err ? <div className="err">{err}</div> : null}{msg ? <div className="notice">{msg}</div> : null}
        {busy ? <div className="notice"><div className="progressline"><i className="progress-indeterminate" /></div>Generando y validando el paquete Bedrock…</div> : null}
        <div className="minecraft-workspace">
          <div className="minecraft-viewer">
            <div className="minecraft-viewport viewer-tall">
              <AiriAvatar speaking={false} mood="idle" initial3d cube model3d={showCurrentModel ? lastModel?.url || '' : ''} matProps={!showCurrentModel ? { color: mc.color, rough: 0.8, metal: 0, emission: 0 } : null} />
            </div>
            <div className="timeline" aria-label="Vista y controles del personaje">
              <span className="hint">◇ Escena Bedrock · {showCurrentModel && lastModel ? lastModel.name : mc.creatureName}</span>
              <span className="hint">Perspectiva</span>
            </div>
            <div className="viewer-actions">
              <button type="button" className={showCurrentModel ? '' : 'ghost'} disabled={!lastModel} onClick={() => setShowCurrentModel((v) => !v)} title={showCurrentModel ? 'Volver al cubo Bedrock' : 'Mostrar el modelo 3D generado'}>{showCurrentModel ? '🧊 Ver cubo' : '⬡ Modelo actual'}</button>
              <button type="button" className="ghost" disabled={!lastModel} onClick={() => void bedrockFromModel()}>⛏ Exportar personaje actual</button>
              <button type="button" className="download-btn" disabled={busy} onClick={() => void addon()}>⬇ Generar .mcaddon</button>
            </div>
          </div>
          <aside className="minecraft-rail">
            <div className="outliner">
              <div className="rail-title">Outliner · Bedrock</div>
              <ul>
                <li>🎬 {mc.name}</li>
                <li>⬡ {mc.creatureName}</li>
                <li>● Textura · {mc.color}</li>
                <li>⚙ {mc.hostile ? 'Hostil' : 'Pacífica'}</li>
                {showCurrentModel && lastModel ? <li>📦 Modelo · {lastModel.name}</li> : <li>◇ Cubo Bedrock inicial</li>}
              </ul>
            </div>
            <div className="outliner minecraft-properties">
              <div className="rail-title">Propiedades · Criatura</div>
              <label>Nombre del addon</label><input value={mc.name} onChange={(e) => setMc({ ...mc, name: e.target.value })} />
              <label>Nombre de la criatura</label><input value={mc.creatureName} onChange={(e) => setMc({ ...mc, creatureName: e.target.value })} />
              <label>Identificador</label><input value={mc.identifier} onChange={(e) => setMc({ ...mc, identifier: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') })} />
              <label>Salud (HP)</label><input type="number" min={1} max={500} value={mc.health} onChange={(e) => setMc({ ...mc, health: Number(e.target.value) })} />
              <label>Daño de ataque</label><input type="number" min={0} max={100} value={mc.damage} onChange={(e) => setMc({ ...mc, damage: Number(e.target.value) })} />
              <label>Color de textura (hex)</label><input value={mc.color} onChange={(e) => setMc({ ...mc, color: e.target.value })} />
              <label>Comportamiento</label><select value={mc.hostile ? 'hostile' : 'pacifica'} onChange={(e) => setMc({ ...mc, hostile: e.target.value === 'hostile' })}><option value="hostile">Hostil (ataca)</option><option value="pacifica">Pacífica (deambula)</option></select>
              <p className="hint">El paquete incluye BP+RP validados, entidad, huevo de aparición, receta y textura. No modifica mundos existentes.</p>
            </div>
          </aside>
        </div>
        <div className="minecraft-export">
          <button type="button" className="ghost" disabled={busy} onClick={() => void addon('mcpack')}>⬇ Descargar solo .mcpack (RP)</button>
          <span className="hint">{lastModel ? `Modelo disponible: ${lastModel.name}.` : 'Sin modelo 3D generado; se exportará el personaje Bedrock configurado.'}</span>
        </div>
      </div>
    </div>
  );
}

/* ---------------- SESIÓN 2 · Media (editor con pistas) ---------------- */
type Clip = { id: string; name: string; url: string; kind: 'image' | 'video'; subtitle: string; seconds: number; stored?: string; fxName?: string; ttsUrl?: string; musicUrl?: string; musicName?: string };
const FX_PRESETS: Record<string, { label: string; css: string; rate?: number }> = {
  none: { label: 'Sin efecto', css: '' },
  cine: { label: 'Cinematográfico', css: 'contrast(1.18) saturate(0.85) sepia(0.25) brightness(0.96)' },
  glow: { label: 'Espada de Energía · Glow', css: 'drop-shadow(0 0 14px rgba(34,211,238,.85)) drop-shadow(0 0 30px rgba(244,114,182,.45)) saturate(1.25)' },
  neon: { label: 'Neón Cyber', css: 'saturate(1.7) contrast(1.15) hue-rotate(12deg)' },
  bw: { label: 'Blanco y negro', css: 'grayscale(1) contrast(1.1)' },
  slow: { label: 'Cámara lenta AI', css: 'saturate(1.05) brightness(1.02)', rate: 0.5 },
};
export function SessionMedia({ onTask }: { onTask: () => void }) {
  const [clips, setClips] = useState<Clip[]>([]);
  const [sel, setSel] = useState(0);
  const [prompt, setPrompt] = useState('');
  const [kind, setKind] = useState<'image' | 'video'>('image');
  const [aspect, setAspect] = useState('16:9');
  const [dur, setDur] = useState(6);
  const [filter, setFilter] = useState({ b: 100, c: 100, s: 100 });
  const [fx, setFx] = useState('none');
  const [tab, setTab] = useState('medios');
  const [search, setSearch] = useState('');
  const [upscale, setUpscale] = useState(false);
  const [stab, setStab] = useState(0);
  const [volume, setVolume] = useState(80);
  const [transition, setTransition] = useState('fade');
  const [beforeAfter, setBeforeAfter] = useState(false);
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const current = clips[sel];
  const preset = FX_PRESETS[fx] || FX_PRESETS.none;
  const cssFilter = beforeAfter ? '' : `brightness(${filter.b}%) contrast(${filter.c}%) saturate(${filter.s}%) ${preset.css}`;
  const totalSec = clips.reduce((a, c) => a + (c.seconds || 5), 0) || 1;

  useEffect(() => { const v = videoRef.current; if (v) { v.volume = volume / 100; if (preset.rate) v.playbackRate = preset.rate; else v.playbackRate = 1; } }, [volume, preset.rate, sel, current?.kind]);

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return; setErr('');
    let storedMap: Record<string, string> = {};
    try { const up = await api.upload(files); up.files.forEach((f: any, i: number) => { storedMap[Array.from(files)[i].name] = f.stored; }); setMsg(`Subidos al backend: ${up.files.length} archivo(s).`); onTask(); }
    catch (e: any) { setMsg(`Guardado solo en esta sesión (backend no responde: ${e.message})`); }
    const news: Clip[] = Array.from(files).map((f, i) => ({ id: `${Date.now()}-${i}`, name: f.name, url: URL.createObjectURL(f), kind: f.type.startsWith('video') ? 'video' : 'image', subtitle: '', seconds: 5, stored: storedMap[f.name] }));
    setClips((c) => [...c, ...news]); setSel(clips.length);
  };
  const generate = async (overridePrompt?: string, overrideKind?: 'image' | 'video') => {
    setErr(''); setMsg('');
    try {
      const r: any = await api.mediaGenerate({ kind: overrideKind || kind, prompt: overridePrompt || prompt, params: { aspect, durationSeconds: dur } });
      onTask();
      if (r.error) { setMsg(r.error); return; }
      if (r.url) { const u = r.url.startsWith('http') ? r.url : `${api.base}${r.url}`; setClips((c) => [...c, { id: `gen-${Date.now()}`, name: `Generado ${overrideKind || kind}${r.provider ? ` · ${r.provider}` : ''}`, url: u, kind: overrideKind || kind, subtitle: overridePrompt || prompt, seconds: dur }]); setMsg('Generación recibida de tu servidor de inferencia.'); }
    } catch (e: any) { setErr(e.message); }
  };
  const makeVoice = async () => {
    if (!current) return;
    const text = current.subtitle || current.name;
    const blob = await api.ttsBlob(text, undefined);
    if (!blob) { setMsg('Kokoro no disponible: se usó la voz del navegador en su lugar (no se generó WAV).'); await speak(text); return; }
    const url = URL.createObjectURL(blob);
    setClips(clips.map((c, i) => i === sel ? { ...c, ttsUrl: url } : c));
    setMsg(`Voz de Airi generada para «${current.name}» (pista A1).`);
  };
  const addMusic = (files: FileList | null) => {
    const f = files?.[0]; if (!f || !current) return;
    setClips(clips.map((c, i) => i === sel ? { ...c, musicUrl: URL.createObjectURL(f), musicName: f.name } : c));
    setMsg(`Música asignada a «${current.name}»: ${f.name}`);
  };
  const applyFx = (key: string) => {
    setFx(key);
    if (current) setClips(clips.map((c, i) => i === sel ? { ...c, fxName: FX_PRESETS[key].label } : c));
  };
  const srt = () => {
    let t = 0; const fmt = (s: number) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = Math.floor(s % 60), ms = Math.round((s - Math.floor(s)) * 1000); const p = (n: number, l = 2) => String(n).padStart(l, '0'); return `${p(h)}:${p(m)}:${p(ss)},${p(ms, 3)}`; };
    return clips.map((c, i) => `${i + 1}\n${fmt(t)} --> ${fmt((t += c.seconds || 5))}\n${c.subtitle || c.name}\n`).join('\n');
  };
  const downloadEdited = async () => {
    if (!current || current.kind !== 'image') return;
    const img = new Image(); img.crossOrigin = 'anonymous';
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = current.url; });
    const scale = upscale ? 2 : 1;
    const crop = stab / 200; // estabilización = recorte central (zoom) exportado
    const sw = img.naturalWidth * (1 - crop), sh = img.naturalHeight * (1 - crop);
    const cv = document.createElement('canvas'); cv.width = Math.round(sw * scale); cv.height = Math.round(sh * scale);
    const ctx = cv.getContext('2d')!; ctx.filter = `brightness(${filter.b}%) contrast(${filter.c}%) saturate(${filter.s}%) ${preset.css.replace(/drop-shadow\([^)]*\)/g, '')}`;
    ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, 0, 0, cv.width, cv.height);
    cv.toBlob((b) => b && saveBlob(b, `editada-${current.name.replace(/\.[^.]+$/, '')}.png`), 'image/png');
  };
  const zipAll = async () => {
    const zip = new JSZip();
    for (const c of clips) {
      try { zip.file(c.name, await (await fetch(c.url)).blob()); } catch { /* URL remota sin CORS */ }
      if (c.ttsUrl) { try { zip.file(`voz-${c.name}.wav`, await (await fetch(c.ttsUrl)).blob()); } catch { /* noop */ } }
      if (c.musicUrl) { try { zip.file(`musica-${c.musicName || c.name}`, await (await fetch(c.musicUrl)).blob()); } catch { /* noop */ } }
    }
    zip.file('subtitulos.srt', srt());
    zip.file('README_EDICION.txt', `MY_IA · Paquete multimedia\nEfecto: ${preset.label}\nUpscale exportación: ${upscale ? '2x (canvas)' : 'no'}\nEstabilización/recorte: ${stab}%\nTransición vista previa: ${transition}\nNota: el render final a MP4 con upscale/estabilización de vídeo requiere el proveedor de vídeo (LTX) o un editor externo; este ZIP lleva los assets, subtítulos y audios reales.`);
    saveBlob(await zip.generateAsync({ type: 'blob' }), 'MY_IA_media.zip');
  };
  const visibleClips = clips.filter((c) => c.name.toLowerCase().includes(search.toLowerCase()));
  const trackRow = (label: string, blocks: { clip: Clip; text: string; color: string }[]) => (
    <div className="trackrow"><span>{label}</span><div className="tracklane">
      {blocks.length === 0 ? <span style={{ padding: '6px 10px' }}>—</span> : blocks.map((b) => (
        <div key={b.clip.id + label} className={`block ${clips[sel]?.id === b.clip.id ? 'sel' : ''}`} style={{ width: `${((b.clip.seconds || 5) / totalSec) * 100}%`, background: b.color }} onClick={() => setSel(clips.indexOf(b.clip))} title={b.clip.name}>{b.text}</div>
      ))}
    </div></div>
  );

  return (
    <div>
      <div className="panel media-panel">
        <div className="viewer-head"><h2>🎬 Editor y Reproductor Multimedia AI · Sesión 2</h2><FullBtn title="Ver el Editor Multimedia en toda la pantalla" /></div>
        {err ? <div className="err">{err}</div> : null}{msg ? <div className="notice">{msg}</div> : null}
        <div className="mediagrid">
          <div>
            <div className="tooltabs">
              {[['medios', '📁 Medios'], ['ai', '✨ AI Tools'], ['fx', '🎚️ Efectos'], ['texto', 'T Texto'], ['audio', '🎵 Audio'], ['trans', 'Transiciones']].map(([k, l]) => (
                <button key={k} type="button" className={tab === k ? '' : 'ghost'} onClick={() => setTab(k)}>{l}</button>
              ))}
            </div>
            {tab === 'medios' && <>
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="🔎 Buscar recursos…" />
              {visibleClips.length === 0 ? <p className="meta">Sin clips. Importa imágenes/vídeos abajo.</p> : (
                <div className="cards" style={{ gridTemplateColumns: '1fr', marginTop: 8 }}>{visibleClips.map((c) => { const i = clips.indexOf(c); return (
                  <div key={c.id} className={`card ${i === sel ? 'on' : ''}`} onClick={() => setSel(i)} style={{ cursor: 'pointer', padding: 8 }}>
                    <b>{c.name}</b><div className="meta">{c.kind === 'video' ? 'Vídeo' : 'Imagen'} · {c.seconds}s{c.fxName ? ` · ${c.fxName}` : ''}</div>
                    {c.kind === 'image' ? <img src={c.url} alt="" style={{ width: '100%', height: 72, objectFit: 'cover', borderRadius: 8, marginTop: 4 }} /> : null}
                  </div>); })}
                </div>)}
            </>}
            {tab === 'ai' && <div>
              <label className="switchrow"><input type="checkbox" checked={upscale} onChange={(e) => setUpscale(e.target.checked)} /> Upscaling 2× al exportar imagen (canvas)</label>
              <label className="switchrow"><input type="checkbox" disabled /> Motion Tracking — requiere proveedor de visión (no activo)</label>
              <label>Estabilización / recorte al exportar — {stab}%</label><input type="range" min={0} max={40} value={stab} onChange={(e) => setStab(Number(e.target.value))} />
              <label className="switchrow"><input type="checkbox" disabled /> Suavizado de fotogramas — requiere proveedor de vídeo</label>
              <button type="button" style={{ marginTop: 8 }} onClick={() => void generate(current ? `Versión mejorada de: ${current.subtitle || current.name}, alta calidad, iluminación cinematográfica` : prompt, current?.kind)}>✨ Mejorar con AI</button>
              <p className="hint">«Mejorar con AI» genera una variante con tu proveedor FLUX/LTX si hay clave en .env; si no, queda needs-provider.</p>
            </div>}
            {tab === 'fx' && <div>
              {Object.entries(FX_PRESETS).map(([k, v]) => (
                <button key={k} type="button" className={fx === k ? '' : 'ghost'} style={{ display: 'block', width: '100%', marginBottom: 6, textAlign: 'left' }} onClick={() => applyFx(k)}>{v.label}{v.rate ? ' · 0,5×' : ''}</button>
              ))}
              <p className="hint">El efecto se ve en la vista previa y se aplica al exportar imagen. «Cámara lenta» cambia la velocidad del reproductor de vídeo (0,5×).</p>
            </div>}
            {tab === 'texto' && current && <div>
              <label>Subtítulo del clip seleccionado</label>
              <input value={current.subtitle} onChange={(e) => setClips(clips.map((c, i) => i === sel ? { ...c, subtitle: e.target.value } : c))} placeholder="Subtítulo…" />
              <p className="hint">Aparece en la pista T1 y en subtitulos.srt con la duración del clip.</p>
            </div>}
            {tab === 'audio' && <div>
              <button type="button" onClick={() => void makeVoice()}>🎙️ Voz de Airi para este clip (Kokoro)</button>
              <label style={{ marginTop: 10 }}>Música para este clip</label>
              <input type="file" accept="audio/*" onChange={(e) => addMusic(e.target.files)} />
              <label>Volumen del reproductor — {volume}%</label><input type="range" min={0} max={100} value={volume} onChange={(e) => setVolume(Number(e.target.value))} />
              {current?.ttsUrl ? <audio src={current.ttsUrl} controls style={{ width: '100%', marginTop: 8 }} /> : null}
            </div>}
            {tab === 'trans' && <div>
              <label>Transición al cambiar de clip (vista previa)</label>
              <select value={transition} onChange={(e) => setTransition(e.target.value)}><option value="fade">Fundido</option><option value="zoom">Zoom suave</option><option value="none">Corte directo</option></select>
              <p className="hint">Efecto de previsualización; el render final a MP4 lo hace el proveedor de vídeo.</p>
            </div>}
          </div>

          <div>
            <div className="row" style={{ marginBottom: 8 }}>
              <b style={{ flex: '0 0 auto' }}>Vista previa {current?.kind === 'video' ? '· Vídeo (controles reales)' : current ? '· Imagen' : ''}</b><span style={{ flex: 1 }} />
              <select value={aspect} onChange={(e) => setAspect(e.target.value)} style={{ flex: '0 0 110px' }}>{['1:1', '16:9', '9:16', '4:3'].map((a) => <option key={a}>{a}</option>)}</select>
              <button type="button" className="mini ghost" onClick={() => setBeforeAfter((v) => !v)}>{beforeAfter ? 'Después' : 'Antes / Después'}</button>
            </div>
            <div className="media-stage" style={{ aspectRatio: aspect.replace(':', ' / ') }}>
              {!current ? <p style={{ color: 'var(--muted)' }}>Importa o genera un archivo para previsualizarlo aquí.</p>
                : current.kind === 'image'
                  ? <img key={current.id} src={current.url} alt={current.name} className={transition === 'fade' ? 'fadein' : ''} style={{ filter: cssFilter, transform: transition === 'zoom' ? 'scale(1.03)' : undefined }} />
                  : <video key={current.id} ref={videoRef} src={current.url} controls playsInline className={transition === 'fade' ? 'fadein' : ''} style={{ filter: preset.css || undefined }} />}
            </div>
            <h3>Generar con IA (FLUX / LTX vía tu proveedor en .env)</h3>
            <div className="row">
              <input value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={kind === 'image' ? 'Describe la imagen… (FLUX.1-schnell)' : 'Describe el clip… (LTX-2.3)'} />
              <select value={kind} onChange={(e) => setKind(e.target.value as any)} style={{ flex: '0 0 130px' }}><option value="image">Imagen</option><option value="video">Vídeo</option></select>
              {kind === 'video' ? <><label style={{ flex: '0 0 auto', margin: 0 }}>6/8/10 s</label><select value={dur} onChange={(e) => setDur(Number(e.target.value))} style={{ flex: '0 0 90px' }}>{[6, 8, 10].map((n) => <option key={n} value={n}>{n} s</option>)}</select></> : null}
              <button type="button" onClick={() => void generate()}>Generar</button>
            </div>
            <label style={{ marginTop: 10 }}>Importar imagen / vídeo</label>
            <input type="file" accept="image/*,video/*" multiple onChange={(e) => void addFiles(e.target.files)} />
            <p className="hint">Sin clave de proveedor (`FAL_KEY` u otro en .env) la generación queda «needs-provider». El editor (filtros, voz, subtítulos, ZIP) funciona ya con tus archivos.</p>
          </div>

          <div>
            <h3 style={{ marginTop: 2 }}>Propiedades</h3>
            {current ? <div className="kv"><dt>Clip</dt><dd>{current.name}</dd><dt>Tipo</dt><dd>{current.kind}</dd><dt>Efecto</dt><dd>{current.fxName || preset.label}</dd><dt>Upscale</dt><dd>{upscale ? '2× exportación' : 'No'}</dd><dt>Recorte</dt><dd>{stab}%</dd></div> : <p className="meta">Selecciona un clip.</p>}
            {current?.kind === 'image' && <>
              <label>Brillo {filter.b}%</label><input type="range" min={40} max={170} value={filter.b} onChange={(e) => setFilter({ ...filter, b: Number(e.target.value) })} />
              <label>Contraste {filter.c}%</label><input type="range" min={40} max={200} value={filter.c} onChange={(e) => setFilter({ ...filter, c: Number(e.target.value) })} />
              <label>Saturación {filter.s}%</label><input type="range" min={0} max={250} value={filter.s} onChange={(e) => setFilter({ ...filter, s: Number(e.target.value) })} />
              <div className="row" style={{ marginTop: 10 }}><button type="button" onClick={() => void downloadEdited()}>⬇ Exportar imagen</button><button type="button" className="ghost" onClick={() => { setFilter({ b: 100, c: 100, s: 100 }); applyFx('none'); }}>Restablecer</button></div>
            </>}
            <p className="hint">Upscale 2× y estabilización por recorte se aplican de verdad en la exportación PNG (canvas). Motion Tracking/Suavizado quedan desactivados hasta tener proveedor de visión/vídeo.</p>
          </div>
        </div>
      </div>

      <div className="panel media-timeline" style={{ marginTop: 14 }}>
        <h2>🎞️ Línea de tiempo</h2>
        {clips.length === 0 ? <p>Sin clips todavía.</p> : <>
          {trackRow('T1 · Text/Subtítulos', clips.map((c) => ({ clip: c, text: `T ${c.subtitle || c.name}`, color: '#155e75' })))}
          {trackRow('FX · AI Effects', clips.map((c) => ({ clip: c, text: c.fxName || 'Sin efecto', color: '#7c2d52' })))}
          {trackRow('V2 · Vídeo AI Overlay', clips.filter((c) => c.kind === 'image').map((c) => ({ clip: c, text: c.name, color: '#334155' })))}
          {trackRow('V1 · Vídeo Base', clips.filter((c) => c.kind === 'video').map((c) => ({ clip: c, text: c.name, color: '#1d4ed8' })))}
          {trackRow('A1 · Audio AI Voice', clips.filter((c) => c.ttsUrl).map((c) => ({ clip: c, text: `Voz Airi: ${c.subtitle || c.name}`, color: '#065f46' })))}
          {trackRow('A2 · Audio Música', clips.filter((c) => c.musicUrl).map((c) => ({ clip: c, text: c.musicName || 'Música', color: '#14532d' })))}
          <h3>Editar clips</h3>
          {clips.map((c, i) => (
            <div className="row" key={c.id} style={{ marginBottom: 8, alignItems: 'center' }}>
              <b style={{ flex: '0 0 170px' }}>{String(i + 1).padStart(2, '0')}. {c.name}</b>
              <input value={c.subtitle} placeholder="Subtítulo de este clip…" onChange={(e) => setClips(clips.map((x, j) => j === i ? { ...x, subtitle: e.target.value } : x))} />
              <input type="number" min={1} max={600} value={c.seconds} style={{ flex: '0 0 80px' }} onChange={(e) => setClips(clips.map((x, j) => j === i ? { ...x, seconds: Number(e.target.value) } : x))} title="Duración (s) para el .srt" />
              <button type="button" className="mini ghost" disabled={i === 0} onClick={() => { const a = [...clips]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; setClips(a); setSel(i - 1); }}>↑</button>
              <button type="button" className="mini danger" onClick={() => { setClips(clips.filter((_, j) => j !== i)); setSel(Math.max(0, sel - 1)); }}>Quitar</button>
            </div>))}
          <div className="row" style={{ marginTop: 10 }}>
            <button type="button" onClick={() => saveBlob(new Blob([srt()], { type: 'text/plain' }), 'subtitulos.srt')}>⬇ subtitulos.srt</button>
            <button type="button" onClick={() => void zipAll()}>⬇ Descargar Vídeo/Imagen (ZIP)</button>
          </div>
        </>}
      </div>
    </div>
  );
}

/* ---------------- SESIÓN 3 · Electricidad (plano por piezas PCB) ---------------- */
type Comp = { name: string; type: string; detail: string; notes: string };
function mulberry(seed: number) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function blueprintSVG(title: string, comps: Comp[], view?: { x: number; y: number; w: number; h: number }, opts: { style?: string; cut?: boolean; bridges?: boolean; layer?: string } = {}) {
  const W = 1400, H = 900, pcb = opts.style === 'pcb';
  const layer = opts.layer || 'all';
  const traces: string[] = [];
  if (pcb) {
    const rnd = mulberry(title.length * 977 + comps.length * 131);
    for (let i = 0; i < 90; i++) {
      let x = Math.round(rnd() * W / 35) * 35, y = Math.round(rnd() * H / 35) * 35;
      let d = `M ${x} ${y}`; const segs = 2 + Math.floor(rnd() * 4);
      for (let s = 0; s < segs; s++) { if (rnd() > 0.5) x += Math.round((rnd() - 0.5) * 420 / 35) * 35; else y += Math.round((rnd() - 0.5) * 260 / 35) * 35; d += ` L ${x} ${y}`; }
      traces.push(`<path d="${d}" stroke="#c9a227" stroke-width="5" fill="none" opacity="0.85"/><circle cx="${x}" cy="${y}" r="7" fill="#e5c158"/>`);
    }
    for (const [hx, hy] of [[60, 60], [W - 60, 60], [60, H - 60], [W - 60, H - 60]] as const) traces.push(`<circle cx="${hx}" cy="${hy}" r="26" fill="none" stroke="#e5c158" stroke-width="9"/>`);
  }
  const items = comps.map((c, i) => {
    const perRow = 3; const col = i % perRow, row = Math.floor(i / perRow);
    const x = 70 + col * 430, y = 140 + row * 190;
    const fill = pcb ? '#04331c' : '#0b2f66', stroke = pcb ? '#2f9e63' : '#22d3ee';
    const showBox = layer !== 'texto';
    const showText = layer !== 'circuito';
    return `<g>
${showBox ? `<rect x="${x}" y="${y}" width="380" height="150" rx="14" fill="${fill}" stroke="${stroke}" stroke-width="3"/>` : ''}
${opts.bridges !== false && i > 0 ? `<path d="M ${x - 50} ${y + 75} H ${x}" stroke="#f472b6" stroke-width="4" fill="none"/><circle cx="${x - 50}" cy="${y + 75}" r="7" fill="#f472b6"/>` : ''}
${showBox ? `<circle cx="${x + 380}" cy="${y + 75}" r="7" fill="${pcb ? '#e5c158' : '#22d3ee'}"/>` : ''}
${showText ? `<text x="${x + 18}" y="${y + 36}" fill="#7dd3fc" font-family="monospace" font-size="15">[T${Math.floor(i / perRow) + 1}-${(i % perRow) + 1}] PIEZA ${String(i + 1).padStart(2, '0')} · ${esc(c.type.toUpperCase())}</text>
<text x="${x + 18}" y="${y + 74}" fill="#ffffff" font-family="sans-serif" font-size="24" font-weight="bold">${esc(c.name)}</text>
<text x="${x + 18}" y="${y + 106}" fill="#bae6fd" font-family="sans-serif" font-size="17">${esc(c.detail)}</text>
<text x="${x + 18}" y="${y + 132}" fill="#93c5fd" font-family="sans-serif" font-size="14">${esc(c.notes)}</text>` : ''}
</g>`;
  }).join('\n');
  const grid: string[] = [];
  const gc = pcb ? '#0a4a28' : '#123a75';
  for (let x = 0; x <= W; x += 70) grid.push(`<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke="${gc}"/>`);
  for (let y = 0; y <= H; y += 70) grid.push(`<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="${gc}"/>`);
  const vb = view ? `${view.x} ${view.y} ${view.w} ${view.h}` : `0 0 ${W} ${H}`;
  const cutRect = opts.cut && view ? `<rect x="${view.x + 14}" y="${view.y + 14}" width="${view.w - 28}" height="${view.h - 28}" fill="none" stroke="#f472b6" stroke-width="5" stroke-dasharray="18 10"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="${pcb ? '#05331a' : '#06245c'}"/>${grid.join('')}${layer !== 'texto' ? traces.join('') : ''}
<text x="48" y="66" fill="#ffffff" font-family="sans-serif" font-size="38" font-weight="bold">MY_IA · ${esc(title)}</text>
<text x="48" y="100" fill="#7dd3fc" font-family="sans-serif" font-size="18">${pcb ? 'Plano PCB por piezas — pistas de cobre · diseño por software, NO validado físicamente.' : 'Plano por piezas numeradas — diseño por software, NO validado físicamente.'}</text>
${items}${cutRect}
<text x="48" y="${H - 24}" fill="#93c5fd" font-family="sans-serif" font-size="15">Uniones rosas = continuidad entre piezas. Imprime cada pieza y únelas por la cuadrícula marcada.</text></svg>`;
}
async function svgToPng(svg: string, scale = 2): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  const img = new Image();
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
  const cv = document.createElement('canvas'); cv.width = img.naturalWidth * scale; cv.height = img.naturalHeight * scale;
  cv.getContext('2d')!.drawImage(img, 0, 0, cv.width, cv.height);
  URL.revokeObjectURL(url);
  return await new Promise((res) => cv.toBlob((b) => res(b!), 'image/png'));
}
function dxfPieces(title: string, cols: number, rows: number, tileMm: number) {
  const L: string[] = ['0', 'SECTION', '2', 'ENTITIES'];
  const line = (x1: number, y1: number, x2: number, y2: number) => L.push('0', 'LINE', '8', 'CUT', '10', String(x1), '20', String(y1), '30', '0', '11', String(x2), '21', String(y2), '31', '0');
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = c * tileMm, y = (rows - 1 - r) * tileMm;
    line(x, y, x + tileMm, y); line(x + tileMm, y, x + tileMm, y + tileMm); line(x + tileMm, y + tileMm, x, y + tileMm); line(x, y + tileMm, x, y);
    L.push('0', 'TEXT', '8', 'LABEL', '10', String(x + 4), '20', String(y + 6), '30', '0', '40', '8', '1', `PLANO ${String(r * cols + c + 1).padStart(2, '0')} ${title}`);
  }
  L.push('0', 'ENDSEC', '0', 'EOF');
  return L.join('\n');
}

export function SessionElectrical({ onTask }: { onTask: () => void }) {
  const [title, setTitle] = useState('Invento eléctrico');
  const [cols, setCols] = useState(3); const [rows, setRows] = useState(5); // 3x5 = 15 piezas, como en la referencia
  const [tileMm, setTileMm] = useState(100);
  const [style, setStyle] = useState<'pcb' | 'tech'>('pcb');
  const [cut, setCut] = useState(true);
  const [bridges, setBridges] = useState(true);
  const [layer, setLayer] = useState('all');
  const [imported, setImported] = useState<{ url: string; file: File } | null>(null);
  const [comps, setComps] = useState<Comp[]>([
    { name: 'Fuente de alimentación', type: 'fuente', detail: '12 V CC (valor del usuario)', notes: 'Verificar polaridad + / −' },
    { name: 'Resistencia limitadora', type: 'resistencia', detail: 'Valor a calcular (Ω)', notes: 'P = V · I' },
    { name: 'LED indicador', type: 'salida', detail: '2,0 V típ. (según fabricante)', notes: 'Ánodo al + tras la resistencia' },
    { name: 'Interruptor', type: 'control', detail: 'SPST', notes: 'Corriente máx. según placa' },
  ]);
  const [calcIn, setCalcIn] = useState({ voltage: '', current: '', resistance: '' });
  const TEMPLATES: Record<string, { title: string; comps: Comp[] }> = {
    'placa-pc': { title: 'Placa base (concepto)', comps: [
      { name: 'Regulador de tensión', type: 'fuente', detail: 'Valor del usuario (V)', notes: 'Verificar disipación y protecciones' },
      { name: 'Conector de alimentación', type: 'control', detail: 'Según diseño (A máx.)', notes: 'Polaridad y calibre' },
      { name: 'Circuito de señal', type: 'sensor', detail: 'Interfaz a definir', notes: 'Separar masas analógicas/digitales' },
      { name: 'Salida principal', type: 'salida', detail: 'Según aplicación', notes: 'Protección contra cortos' } ] },
    'placa-celular': { title: 'Placa electrónica (concepto)', comps: [
      { name: 'Batería / entrada de carga', type: 'fuente', detail: 'Valor del usuario (V/A)', notes: 'Nunca cargar sin circuito de protección adecuado' },
      { name: 'Gestor de energía (concepto)', type: 'proteccion', detail: 'A definir', notes: 'Validar temperatura' },
      { name: 'Sensor / módulo', type: 'sensor', detail: 'A definir', notes: 'Compatibilidad de niveles (3.3/5 V)' },
      { name: 'Carga / salida', type: 'salida', detail: 'A definir', notes: 'Corriente máx. según diseño' } ] },
    robot: { title: 'Robot (concepto)', comps: [
      { name: 'Fuente y protección', type: 'fuente', detail: 'Valor del usuario', notes: 'Fusible acorde a la corriente real' },
      { name: 'Controlador de motores', type: 'control', detail: 'A definir', notes: 'Puente H / drivers según motor' },
      { name: 'Motores', type: 'salida', detail: 'Según actuador', notes: 'Picos de arranque' },
      { name: 'Sensores', type: 'sensor', detail: 'A definir', notes: 'Alimentación estable y desacoplo' } ] },
    luces: { title: 'Luces navideñas programables', comps: [
      { name: 'Fuente LED', type: 'fuente', detail: 'Valor del usuario (V)', notes: 'Limitar corriente por rama' },
      { name: 'Controlador (microcontrolador)', type: 'control', detail: 'Placa a definir', notes: 'Nivel lógico 3.3/5 V' },
      { name: 'Tira / puntos LED', type: 'salida', detail: 'Según diseño', notes: 'Resistencias de limitación' },
      { name: 'Protección', type: 'proteccion', detail: 'Fusible según consumo', notes: 'No conectar a red sin aislamiento' } ] },
    parlante: { title: 'Parlante (concepto)', comps: [
      { name: 'Amplificador de audio', type: 'salida', detail: 'Potencia del usuario (W)', notes: 'Disipación térmica' },
      { name: 'Altavoz', type: 'salida', detail: 'Impedancia del usuario (Ω)', notes: 'P = V·I sobre la carga real' },
      { name: 'Fuente', type: 'fuente', detail: 'Valor del usuario', notes: 'Filtrado y desacoplo' },
      { name: 'Entrada de señal', type: 'sensor', detail: 'Nivel de línea', notes: 'Evitar saturación' } ] },
    audifonos: { title: 'Audífonos Bluetooth (concepto)', comps: [
      { name: 'Batería y carga', type: 'fuente', detail: 'Valor del usuario', notes: 'Circuito de carga adecuado, nunca directo' },
      { name: 'Módulo Bluetooth/audio', type: 'sensor', detail: 'A definir', notes: 'Antena y eventos' },
      { name: 'Drivers de audio', type: 'salida', detail: 'Según diseño', notes: 'Impedancia y potencia' },
      { name: 'Controles', type: 'control', detail: 'Botones/táctil', notes: 'Debounce en firmware' } ] },
    'control-remoto': { title: 'Control remoto (concepto)', comps: [
      { name: 'Batería', type: 'fuente', detail: 'Valor del usuario', notes: 'Polaridad' },
      { name: 'Microcontrolador', type: 'control', detail: 'A definir', notes: 'Consumo en reposo' },
      { name: 'Emisor IR/RF', type: 'salida', detail: 'Según protocolo', notes: 'Corriente del LED/driver' },
      { name: 'Teclado', type: 'sensor', detail: 'Matriz a definir', notes: 'Lectura estable' } ] },
    'tv-aux': { title: 'Telev+. / dispositivo auxiliar (concepto)', comps: [
      { name: 'Fuente externa', type: 'fuente', detail: 'Valor del usuario', notes: 'Nunca abrir fuentes de red sin cualificación' },
      { name: 'Procesamiento/control', type: 'control', detail: 'A definir', notes: 'Interfaces documentadas' },
      { name: 'Salida AV/HDMI (concepto)', type: 'salida', detail: 'Según estándar', notes: 'Compatibilidad eléctrica' },
      { name: 'Protecciones', type: 'proteccion', detail: 'Fusibles/ESD', notes: 'Revisar antes de conectar' } ] },
    electrodomestico: { title: 'Electrodoméstico (concepto, sin red)', comps: [
      { name: 'Alimentación aislada', type: 'fuente', detail: 'Baja tensión de trabajo', notes: 'Aislamiento reforzado para red: solo personal cualificado' },
      { name: 'Control', type: 'control', detail: 'A definir', notes: 'Separación potencia/señal' },
      { name: 'Carga', type: 'salida', detail: 'Según diseño', notes: 'Corriente y temperatura reales' },
      { name: 'Protecciones', type: 'proteccion', detail: 'Fusible/térmica', notes: 'Verificación previa a energizar' } ] },
    automatizacion: { title: 'Automatización del hogar (concepto)', comps: [
      { name: 'Fuente baja tensión', type: 'fuente', detail: 'Valor del usuario', notes: 'Margen de corriente' },
      { name: 'Relés / drivers', type: 'control', detail: 'Según carga', notes: 'Cargas de red: relé certificado y aislamiento' },
      { name: 'Sensores', type: 'sensor', detail: 'A definir', notes: 'Calibración' },
      { name: 'Actuadores', type: 'salida', detail: 'A definir', notes: 'Protección por rama' } ] },
  };
  const PASOS_EXTRA: Comp[] = [
    { name: 'Protección (fusible)', type: 'proteccion', detail: 'Según la corriente real del usuario', notes: 'Antes de energizar' },
    { name: 'Verificación de conexiones', type: 'cableado', detail: 'Continuidad y polaridad', notes: 'Sin tensión durante el montaje' },
    { name: 'Medición de consumo', type: 'sensor', detail: 'Medir V e I reales', notes: 'Solo con instrumento adecuado' },
    { name: 'Puesta en marcha controlada', type: 'control', detail: 'Carga limitada al inicio', notes: 'Observar temperatura' },
  ];
  const aplicarPlantilla = (key: string) => { const t = TEMPLATES[key]; if (!t) return; setTitle(t.title); setComps(t.comps.map((c) => ({ ...c }))); };
  const pasoSiguiente = () => {
    const next = PASOS_EXTRA.find((p) => !comps.some((c) => c.name === p.name));
    if (!next) { setErr('Ya están todos los pasos de verificación en el plano.'); return; }
    setErr(''); setComps([...comps, { ...next }]);
  };
  const [calcOut, setCalcOut] = useState<any>(null); const [err, setErr] = useState('');
  const [selTile, setSelTile] = useState(0); const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState(false);
  const calcRef = useRef<HTMLDivElement>(null);

  const tiles = useMemo(() => {
    const W = 1400, H = 900, out: { n: number; col: number; row: number; view: { x: number; y: number; w: number; h: number } }[] = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push({ n: out.length + 1, col: c, row: r, view: { x: (c * W) / cols, y: (r * H) / rows, w: W / cols, h: H / rows } });
    return out;
  }, [cols, rows]);
  const svgOpts = { style, cut, bridges, layer };
  const fullSvg = useMemo(() => blueprintSVG(title, comps, undefined, svgOpts), [title, comps, style, cut, bridges, layer]);
  const tileSvgs = useMemo(() => tiles.map((t) => blueprintSVG(title, comps, t.view, svgOpts)), [tiles, title, comps, style, cut, bridges, layer]); // memoizado: no recalcular 15+ SVG por tecla

  const doCalc = async (scroll = false) => {
    setErr('');
    if (scroll) calcRef.current?.scrollIntoView({ behavior: 'smooth' });
    try { setCalcOut(await api.electricalCalc({ voltage: calcIn.voltage === '' ? undefined : Number(calcIn.voltage), current: calcIn.current === '' ? undefined : Number(calcIn.current), resistance: calcIn.resistance === '' ? undefined : Number(calcIn.resistance) })); onTask(); }
    catch (e: any) { setCalcOut(null); setErr(e.message); }
  };
  const exportZip = async () => {
    setBusy(true);
    try {
      const zip = new JSZip();
      zip.file('plano-completo.svg', fullSvg);
      zip.file('plano-completo.png', await svgToPng(fullSvg, 2));
      for (const t of tiles) {
        const svg = blueprintSVG(title, comps, t.view, svgOpts);
        zip.file(`plano-${String(t.n).padStart(2, '0')}.svg`, svg);
        zip.file(`plano-${String(t.n).padStart(2, '0')}.png`, await svgToPng(svg, 2));
      }
      zip.file('piezas-cnc.dxf', dxfPieces(title, cols, rows, tileMm));
      if (imported) zip.file(`importado-${imported.file.name}`, imported.file);
      const csv = 'Pieza;Componente;Tipo;Detalle;Notas\n' + comps.map((c, i) => `${String(i + 1).padStart(2, '0')};${c.name};${c.type};${c.detail};${c.notes}`).join('\n');
      zip.file('lista-materiales.csv', csv);
      zip.file('memoria-tecnica.md', `# ${title}\n\nGenerado por MY_IA (Sesión Electricidad). Estilo: ${style}. Cuadrícula: ${cols}x${rows} (${cols * rows} piezas). Pieza: ${tileMm} mm (escala 1:1 en DXF).\n\n## Cálculo\n${calcOut ? Object.entries(calcOut).filter(([k]) => !['formulas', 'warnings'].includes(k)).map(([k, v]) => `- ${k}: ${v as any}`).join('\n') : 'Sin cálculo: introduce al menos dos valores (V, A u Ω). MY_IA no inventa valores.'}\n\n## Fórmulas\nP = V · I · V = I · R · I = V / R · R = V / I\n\n## Seguridad\n- Diseño generado por software: NO validado físicamente.\n- Verifica calibre de cables, protecciones y puesta a tierra.\n- No conectes a red eléctrica sin personal cualificado.\n\n## Componentes\n${comps.map((c, i) => `${i + 1}. ${c.name} — ${c.detail} (${c.notes})`).join('\n')}`);
      saveBlob(await zip.generateAsync({ type: 'blob' }), `${title.replace(/[^a-z0-9]+/gi, '_')}-plano.zip`);
      onTask();
    } finally { setBusy(false); }
  };

  return (
    <div className="panel">
      <div className="viewer-head"><h2>⚡ Electricidad | Generador de Planos y Piezas</h2><FullBtn title="Ver Electricidad en toda la pantalla" /></div>
      <div className="row" style={{ margin: '8px 0' }}>
        <span className="pill">{calcIn.voltage ? `Tensión: ${calcIn.voltage} V` : 'Tensión: — (tuya)'}</span>
        <span className="pill">{calcOut ? `Potencia: ${calcOut.power_W} W` : 'Potencia: —'}</span>
        <span className="pill ok">✓ Corte: Mosaico {cols}×{rows} / {cols * rows} piezas</span>
        <span className="pill">Escala 1:1 · pieza {tileMm} mm</span>
      </div>
      <p>Numerado, en cuadrícula y unible en PowerPoint/impresión. Seguridad primero: sin tus valores reales no hay cálculo, y ningún plano de MY_IA está validado físicamente.</p>
      {err ? <div className="err">{err}</div> : null}
      <div className="elecgrid">
        <div>
          <div className="grid2">
            <div>
              <label>Título del invento</label><input value={title} onChange={(e) => setTitle(e.target.value)} />
              <label>Configurar grid (columnas × filas)</label>
              <div className="row"><select value={cols} onChange={(e) => setCols(Number(e.target.value))}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} columnas</option>)}</select>
                <select value={rows} onChange={(e) => setRows(Number(e.target.value))}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} filas</option>)}</select></div>
              <label>Escala 1:1 · tamaño de pieza (mm, para CNC)</label>
              <input type="number" min={10} max={2000} value={tileMm} onChange={(e) => setTileMm(Math.max(10, Number(e.target.value) || 100))} />
              <label>Estilo de plano</label>
              <div className="chips"><button type="button" className={`chip ${style === 'pcb' ? 'on' : ''}`} onClick={() => setStyle('pcb')}>PCB · pistas de cobre</button><button type="button" className={`chip ${style === 'tech' ? 'on' : ''}`} onClick={() => setStyle('tech')}>Plano técnico</button></div>
              <label>Importar plano / esquema (imagen o SVG)</label>
              <input type="file" accept="image/*,.svg" onChange={(e) => { const f = e.target.files?.[0]; if (f) setImported({ url: URL.createObjectURL(f), file: f }); }} />
              {imported ? <p className="hint">Importado: {imported.file.name} — se corta en la cuadrícula y viaja en el ZIP.</p> : null}
            </div>
            <div ref={calcRef}>
              <h3 style={{ marginTop: 4 }}>Voltaje / Potencia (sin inventar valores)</h3>
              <div className="row">
                <div><label>Tensión V</label><input inputMode="decimal" value={calcIn.voltage} onChange={(e) => setCalcIn({ ...calcIn, voltage: e.target.value })} placeholder="ej. 12" /></div>
                <div><label>Corriente A</label><input inputMode="decimal" value={calcIn.current} onChange={(e) => setCalcIn({ ...calcIn, current: e.target.value })} placeholder="ej. 0.5" /></div>
                <div><label>Resistencia Ω</label><input inputMode="decimal" value={calcIn.resistance} onChange={(e) => setCalcIn({ ...calcIn, resistance: e.target.value })} placeholder="ej. 24" /></div>
              </div>
              <button type="button" style={{ marginTop: 10 }} onClick={() => void doCalc()}>Simular carga / Calcular (P = V · I)</button>
              {calcOut ? <pre>{JSON.stringify(calcOut, null, 2)}</pre> : <p className="hint">Introduce al menos dos valores. Verás fórmulas, unidades y supuestos.</p>}
            </div>
          </div>
          <label>Plantilla de invento / hardware</label>
          <div className="row">
            <select defaultValue="" onChange={(e) => aplicarPlantilla(e.target.value)} aria-label="Plantilla de invento">
              <option value="" disabled>Elige una plantilla…</option>
              {Object.entries(TEMPLATES).map(([k, t]) => <option key={k} value={k}>{t.title}</option>)}
            </select>
            <button type="button" className="ghost" onClick={pasoSiguiente}>➕ Generar paso siguiente</button>
          </div>
          <p className="hint">Las plantillas son diseños **conceptuales** (no placas fabricadas ni verificadas): rellena los valores reales de tu proyecto y valida alimentación, señales, temperatura y protecciones antes de montar.</p>
          <h3>Componentes (piezas del plano)</h3>
          {comps.map((c, i) => (
            <div className="card" key={i} style={{ marginBottom: 8 }}>
              <b>Pieza {String(i + 1).padStart(2, '0')}</b>
              <div className="row"><input value={c.name} onChange={(e) => setComps(comps.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} placeholder="Nombre" />
                <select value={c.type} style={{ flex: '0 0 150px' }} onChange={(e) => setComps(comps.map((x, j) => j === i ? { ...x, type: e.target.value } : x))}>{['fuente', 'resistencia', 'motor', 'sensor', 'control', 'salida', 'proteccion', 'cableado'].map((t) => <option key={t}>{t}</option>)}</select></div>
              <div className="row"><input value={c.detail} onChange={(e) => setComps(comps.map((x, j) => j === i ? { ...x, detail: e.target.value } : x))} placeholder="Detalle/valores (del usuario)" />
                <input value={c.notes} onChange={(e) => setComps(comps.map((x, j) => j === i ? { ...x, notes: e.target.value } : x))} placeholder="Notas / conexión" /></div>
              <button type="button" className="mini danger" style={{ marginTop: 6 }} onClick={() => setComps(comps.filter((_, j) => j !== i))}>Quitar pieza</button>
            </div>
          ))}
          <button type="button" className="ghost" onClick={() => setComps([...comps, { name: 'Nuevo componente', type: 'sensor', detail: '', notes: '' }])}>+ Añadir pieza</button>
        </div>
        <div className="elec-tools">
          <button type="button" onClick={() => void doCalc(true)}>⚡ Voltaje/<br />Potencia</button>
          <button type="button" className="ghost" onClick={() => { setCols(3); setRows(5); }}>🧩 Dividir Piezas<br />(3×5)</button>
          <button type="button" className={cut ? '' : 'ghost'} onClick={() => setCut((v) => !v)}>✂️ Líneas de Corte</button>
          <button type="button" className={bridges ? '' : 'ghost'} onClick={() => setBridges((v) => !v)}>🔗 Puentes/<br />Cableado</button>
          <button type="button" className={layer !== 'all' ? '' : 'ghost'} onClick={() => setLayer(layer === 'all' ? 'circuito' : layer === 'circuito' ? 'texto' : 'all')}>👁 Vista 3D/<br />Capas: {layer === 'all' ? 'Todas' : layer === 'circuito' ? 'Circuito' : 'Texto'}</button>
        </div>
      </div>

      <h3>Capa 1: {style === 'pcb' ? 'Líneas de Circuito (PCB)' : 'Plano técnico'} · {cols * rows} cuadraditos separados — pulsa uno para ampliar</h3>
      <div className="blueprint-grid" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
        {tiles.map((t, i) => (
          <div key={t.n} className={`tile card ${i === selTile ? 'on' : ''}`} onClick={() => setSelTile(i)}>
            <b>Plano {String(t.n).padStart(2, '0')}</b>
            {imported ? <div className="tileimg" style={{ backgroundImage: `url(${imported.url})`, backgroundSize: `${cols * 100}% ${rows * 100}%`, backgroundPosition: `${cols > 1 ? (t.col / (cols - 1)) * 100 : 50}% ${rows > 1 ? (t.row / (rows - 1)) * 100 : 50}%` }} /> : <div dangerouslySetInnerHTML={{ __html: tileSvgs[i] }} />}
          </div>))}
      </div>
      <h3>Vista ampliada · Plano {String((selTile ?? 0) + 1).padStart(2, '0')} (zoom {zoom.toFixed(1)}×)</h3>
      <input type="range" min={1} max={3} step={0.1} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} style={{ width: 220 }} aria-label="Zoom del plano" />
      <div className="zoomwrap"><div style={{ width: `${zoom * 100}%`, minWidth: 320 }} dangerouslySetInnerHTML={{ __html: tileSvgs[selTile] || fullSvg }} /></div>
      {!imported && <><h3>Plano completo</h3><div className="zoomwrap"><div dangerouslySetInnerHTML={{ __html: fullSvg }} /></div></>}
      {imported && <><h3>Plano importado completo (con cuadrícula {cols}×{rows})</h3><div className="zoomwrap" style={{ position: 'relative' }}><img src={imported.url} alt="Plano importado" style={{ width: '100%', display: 'block' }} /><div style={{ position: 'absolute', inset: 0, backgroundImage: `linear-gradient(to right, rgba(244,114,182,.8) 2px, transparent 2px), linear-gradient(to bottom, rgba(244,114,182,.8) 2px, transparent 2px)`, backgroundSize: `${100 / cols}% ${100 / rows}%` }} /></div></>}
      <div className="row" style={{ marginTop: 12 }}>
        <button type="button" disabled={busy} onClick={() => void exportZip()}>{busy ? 'Generando…' : '⬇ Descargar Planos y Piezas (ZIP)'}</button>
        <button type="button" className="ghost" onClick={() => saveBlob(new Blob([dxfPieces(title, cols, rows, tileMm)], { type: 'application/dxf' }), 'piezas-cnc.dxf')}>✂️ Generar Piezas CNC (.dxf)</button>
        {!imported ? <button type="button" className="ghost" onClick={async () => saveBlob(await svgToPng(fullSvg, 2), 'plano-completo.png')}>⬇ Plano completo PNG</button> : null}
      </div>
      <div className="warn">⚠️ Seguridad: este plano es un diseño por software, no una validación física. Antes de montar: verifica protecciones (fusible/magnetotérmico), calibre de cables, polaridad y puesta a tierra. Nada de 230 V sin cualificación y sin energía durante el montaje.</div>
    </div>
  );
}

/* ---------------- SESIÓN 4 · Inyectar código (drivers reales) ---------------- */
export function SessionInject({ onTask }: { onTask: () => void }) {
  const [tools, setTools] = useState<any>(null);
  const [log, setLog] = useState('[--:--:--] Pulsa «Redetectar Equipo» para inspeccionar herramientas y puertos COM reales.');
  const [autoScroll, setAutoScroll] = useState(true);
  const [compiling, setCompiling] = useState(false);
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [voltage, setVoltage] = useState('no medido');
  const [driverFiles, setDriverFiles] = useState<{ name: string; size: number; url: string }[]>([]);
  const [board, setBoard] = useState('Arduino Uno');
  const [title, setTitle] = useState('Mi invento');
  const [sensorType, setSensorType] = useState('analógico');
  const [ledPin, setLedPin] = useState('13'); const [sensorPin, setSensorPin] = useState('A0');
  const [code, setCode] = useState('// Genera un sketch o escribe tu código aquí.\nvoid setup() {}\nvoid loop() {}\n');
  const [serialStatus, setSerialStatus] = useState('Web Serial: sin conectar');
  const serialRef = useRef<any>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const bridge = (window as any).myiaBridge;

  const logLine = (msg: string) => { const t = new Date().toTimeString().slice(0, 8); setLog((l) => (l ? l + '\n' : '') + `[${t}] ${msg}`); };
  useEffect(() => { if (autoScroll && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [log, autoScroll]);

  const detect = async (first = false) => {
    if (!first) logLine('>> Redetectando equipo y herramientas…');
    try {
      const t = bridge?.detectTools ? await bridge.detectTools() : await api.tools(!first);
      setTools(t);
      logLine(`>> Herramientas: Unity ${t.unity?.available ? 'detectado' : 'NO'} · Blender ${t.blender?.available ? t.blender.version || 'detectado' : 'NO'} · VS ${t.visualStudio?.available ? 'sí' : 'NO'} · PlatformIO ${t.platformio?.available ? 'sí' : 'NO'} · arduino-cli ${t.arduinoCli?.available ? 'sí' : 'NO'}`);
      logLine(`>> Puertos COM: ${t.comPorts?.length ? t.comPorts.join(' | ') : 'ninguno detectado'}`);
    } catch (e: any) { logLine(`Error detectando: ${e.message}`); }
  };
  useEffect(() => { void detect(true); /* eslint-disable-next-line */ }, []);

  const testConnection = async () => {
    const t0 = performance.now();
    try { await api.health(); const ms = Math.round(performance.now() - t0); setPingMs(ms); logLine(`>> PING OK — backend local respondió en ${ms} ms`); }
    catch (e: any) { setPingMs(null); logLine(`>> PING sin respuesta del backend: ${e.message}`); }
  };

  const generate = async () => {
    try { const r = await api.arduino({ board, title, ledPin, sensorPin, sensorType }); setCode(r.content); logLine(`Sketch generado: ${r.filename} · Placa ${board} — confirma voltaje (Uno 5V · ESP32 3.3V) antes de conectar.`); onTask(); }
    catch (e: any) { logLine(e.message); }
  };

  const connectSerial = async () => {
    const nav: any = navigator;
    if (!nav.serial) { setSerialStatus('Web Serial no disponible en este navegador (usa Chrome/Edge o la app de escritorio).'); logLine('Web Serial no disponible en este navegador.'); return; }
    try {
      const port = await nav.serial.requestPort();
      await port.open({ baudRate: 115200 });
      serialRef.current = port;
      setSerialStatus('Web Serial conectado a 115200 baudios. Leyendo…');
      logLine('>> CONEXIÓN ESTABLECIDA — puerto serie (115200 bps). Monitoreando…');
      const reader = port.readable.getReader();
      (async () => {
        const dec = new TextDecoder(); let buf = '';
        for (;;) {
          const { value, done } = await reader.read(); if (done) break;
          buf += dec.decode(value, { stream: true });
          if (buf.includes('\n')) {
            const line = buf.trim(); buf = '';
            const m = line.match(/(\d+[.,]\d+)\s*V\b/);
            if (m) setVoltage(m[1].replace(',', '.') + ' V (del equipo)');
            logLine('[device] ' + line);
          }
        }
      })().catch(() => setSerialStatus('Lectura serial terminada.'));
    } catch (e: any) { setSerialStatus(`Web Serial: ${e.message}`); logLine(`Web Serial: ${e.message}`); }
  };

  const compile = async () => {
    if (!bridge?.compile) { logLine('Compilar desde aquí requiere el puente de escritorio (Electron) con PlatformIO/arduino-cli instalados. En la web: usa «pio run» en tu carpeta del proyecto tras generarlo. Nada se carga a una placa sin confirmación.'); return; }
    setCompiling(true); logLine('>> Compilando vía puente local (se pedirá confirmación)…');
    try { const r = await bridge.compile({ board, code }); logLine(String(r.output || JSON.stringify(r)).slice(0, 3000)); }
    catch (e: any) { logLine(`Compilación: ${e.message}`); }
    finally { setCompiling(false); }
  };

  const loadDrivers = async (files: FileList | null) => {
    if (!files?.length) return;
    const news = Array.from(files).map((f) => ({ name: f.name, size: f.size, url: URL.createObjectURL(f) }));
    setDriverFiles((d) => [...d, ...news]);
    news.forEach((f) => logLine(`Driver/firmware cargado (pendiente de verificar firma y destino): ${f.name} (${Math.round(f.size / 1024)} KB)`));
    try { await api.upload(files); logLine('Archivos guardados también en Proyectos\\_uploads vía backend.'); } catch { /* quedan en sesión */ }
  };
  const driverZip = async () => {
    const zip = new JSZip();
    zip.file('sketch.ino', code);
    zip.file('herramientas.json', JSON.stringify(tools || { nota: 'sin detectar todavía' }, null, 2));
    zip.file('README_DRIVERS.txt', `MY_IA · Paquete de Inyección\nPlaca: ${board}\nVoltaje a confirmar: ${/esp/i.test(board) ? 'ESP32 = 3.3 V' : 'Arduino = 5 V (Uno/Nano)'}\n\n1) Verifica origen y firma de cada driver/firmware antes de instalar.\n2) Haz respaldo del firmware actual si la placa lo permite.\n3) Compila con PlatformIO (pio run) o arduino-cli compile --fqbn <tu placa>.\n4) Carga SOLO tras confirmar modelo, voltaje y puerto COM.\n\nArchivos .BIN/Driver adjuntos: ${driverFiles.map((f) => f.name).join(', ') || '(ninguno)'}\nHerramientas detectadas: ${tools ? `Unity(${tools.unity?.available}) Blender(${tools.blender?.available}) PlatformIO(${tools.platformio?.available}) arduino-cli(${tools.arduinoCli?.available}) COMs:${(tools.comPorts || []).join(',')}` : 'sin detectar'}`);
    for (const f of driverFiles) { try { zip.file(f.name, await (await fetch(f.url)).blob()); } catch { /* noop */ } }
    saveBlob(await zip.generateAsync({ type: 'blob' }), 'MY_IA_paquete_drivers.zip');
    logLine('Paquete de drivers descargado (.zip con sketch, herramientas.json, drivers cargados y README).');
  };

  const modules: { name: string; state: string; ok: boolean }[] = tools ? [
    { name: 'Unity 6 (editor)', state: tools.unity?.available ? 'Detectado' : 'No detectado', ok: !!tools.unity?.available },
    { name: 'Blender 5.3', state: tools.blender?.available ? `Detectado ${tools.blender.version || ''}` : 'No detectado', ok: !!tools.blender?.available },
    { name: 'Visual Studio', state: tools.visualStudio?.available ? 'Detectado' : 'No detectado', ok: !!tools.visualStudio?.available },
    { name: 'PlatformIO (pio)', state: tools.platformio?.available ? 'Instalado' : 'Pendiente — no instalado', ok: !!tools.platformio?.available },
    { name: 'arduino-cli', state: tools.arduinoCli?.available ? 'Instalado' : 'Pendiente — no instalado', ok: !!tools.arduinoCli?.available },
  ] : [];
  const readyCount = modules.filter((m) => m.ok).length + driverFiles.length;
  const com0 = tools?.comPorts?.[0];

  const goInject = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <IdeShell
      pill="‹/› Inyectar Código"
      welcome="Welcome to Inyectar Código"
      menu={[
        { label: 'Archivo', targetId: 'inject-codegen' },
        { label: 'Ver', targetId: 'inject-android' },
        { label: 'Ejecutar', onClick: () => void compile() },
        { label: 'Terminal', targetId: 'inject-console' },
        { label: 'Ayuda', targetId: 'inject-main' },
      ]}
      rail={[
        { icon: '🗂', label: 'Equipo', targetId: 'inject-main' },
        { icon: '⌨', label: 'Código', targetId: 'inject-codegen' },
        { icon: '⬢', label: 'Drivers', targetId: 'inject-main' },
        { icon: '📱', label: 'Android', targetId: 'inject-android' },
        { icon: '▶', label: 'Terminal', targetId: 'inject-console' },
      ]}
      actions={[
        { icon: '↻', label: 'Redetectar equipo', desc: 'Herramientas y puertos COM reales', primary: true, onClick: () => void detect() },
        { icon: '⌁', label: 'Probar conexión', desc: 'Ping al backend local', onClick: () => void testConnection() },
        { icon: '🔌', label: 'Web Serial', desc: 'Conectar placa (Chrome/Edge)', onClick: () => void connectSerial() },
        { icon: '⌨', label: 'Generar sketch', desc: 'Arduino / ESP32', onClick: () => { goInject('inject-codegen'); void generate(); } },
        { icon: '⬇', label: 'Paquete de drivers', desc: 'ZIP con sketch y herramientas', onClick: () => void driverZip() },
        { icon: '📱', label: 'Android', desc: 'Dispositivos ADB (solo lectura)', onClick: () => goInject('inject-android') },
      ]}
      recent={modules.length ? (
        <div><div className="ide-recent-head"><span>Equipo detectado</span></div>
          <div className="ide-recent-box">{modules.map((m) => (
            <div key={m.name} className="ide-recent-row static"><span>{m.ok ? '☑' : '☐'}</span><b>{m.name}</b><small>{m.state}</small></div>
          ))}</div>
        </div>
      ) : undefined}
      statusLeft={<>{bridge ? '● Puente local' : '○ Puente web'} · {pingMs !== null ? `⌁ ${pingMs} ms` : '⌁ sin ping'} · ⎇ {com0 || 'sin puerto'}</>}
    >
    <div className="inject-session">
      <div className="panel inject-main" id="inject-main">
        <div className="inject-head">
          <h2>‹/› Inyectar Código | Conexión de Equipo e Instalación de Drivers</h2>
          <button type="button" className="ghost" onClick={() => void detect()}>↻ Redetectar Equipo</button>
          <button type="button" className="ghost" onClick={() => void testConnection()}>🔍 Probar Conexión</button>
          <FullBtn title="Ver Inyectar Código en toda la pantalla" />
        </div>
        <div className="statusrow">
          <span className={`pill ${bridge ? 'ok' : 'warn'}`}>● {bridge ? 'PUENTE LOCAL ACTIVO' : 'PUENTE: solo escritorio'}</span>
          <span className={`pill ${pingMs !== null ? 'ok' : 'warn'}`}>⌁ {pingMs !== null ? `Backend: ${pingMs} ms` : 'Ping: sin medir'}</span>
          <span className="pill">⎇ Puerto: {com0 || '—'}</span>
          <span className="pill">⚡ Voltaje USB: {voltage}</span>
          <span className="pill">{serialStatus}</span>
        </div>
        <div className="injectgrid">
          <div>
            <svg className="chip-illus" viewBox="0 0 520 260" role="img" aria-label="Placa electrónica y enlace USB">
              <defs>
                <radialGradient id="injectGlow" cx="52%" cy="48%" r="65%"><stop offset="0" stopColor="#0d4c55" /><stop offset="1" stopColor="#03121d" /></radialGradient>
                <linearGradient id="injectBoard" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="#0c5260" /><stop offset="1" stopColor="#08283c" /></linearGradient>
                <filter id="injectNeon"><feGaussianBlur stdDeviation="3" result="blur" /><feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
              </defs>
              <rect width="520" height="260" rx="12" fill="url(#injectGlow)" />
              <g fill="none" stroke="#26cbd0" strokeWidth="2" opacity=".8" filter="url(#injectNeon)">
                <path d="M0 204h72l28-28h44l24-24" /><path d="M0 222h89l41-42h27l29-30" />
                <path d="M213 91 151 42h-31M208 109 137 60H95M291 94l73-57h48M305 116l78-54h62" />
                <path d="M285 178l68 49h47M306 164l79 58h79M163 132h-51l-35-35H42" />
              </g>
              <g fill="#4ef4dc" filter="url(#injectNeon)">
                <circle cx="42" cy="97" r="4" /><circle cx="120" cy="42" r="4" /><circle cx="95" cy="60" r="4" />
                <circle cx="412" cy="37" r="4" /><circle cx="445" cy="62" r="4" /><circle cx="400" cy="227" r="4" />
                <circle cx="122" cy="176" r="4" /><circle cx="74" cy="204" r="4" />
              </g>
              <path d="m105 142 122-71 150 83-122 73z" fill="url(#injectBoard)" stroke="#4fe9e5" strokeWidth="2.5" />
              <path d="m131 143 96-55 105 58-97 56z" fill="none" stroke="#32d2d2" strokeWidth="1.5" opacity=".8" />
              <path d="m170 140 57-34 61 34-57 34z" fill="#0c3d53" stroke="#72fff0" strokeWidth="2" />
              <path d="m189 140 38-22 41 22-38 22z" fill="#0c6370" stroke="#58fff0" strokeWidth="2" />
              <g stroke="#74fff0" strokeWidth="2">
                <path d="m169 133-18-11m23 22-22 0m93-47 0-19m15 26 19-11m-81 70-12 14m73-6 15 13" />
              </g>
              <g fill="none" stroke="#54f3df" strokeWidth="2" filter="url(#injectNeon)">
                <path d="M0 197h75l30-18h37l28-16" />
                <path d="M352 102h70l27-23h71" />
                <rect x="404" y="66" width="93" height="94" rx="8" fill="#082b39" />
                <path d="M420 86h60v49h-60zm10 61h40" />
                <path d="M432 96h36v27h-36z" />
              </g>
              <path d="M0 197h30v18H0" fill="#073b49" stroke="#5af5de" strokeWidth="2" />
              <text x="454" y="184" fill="#8ed8d2" fontFamily="system-ui, sans-serif" fontSize="10" textAnchor="middle">{com0 ? 'PUERTO DETECTADO' : 'SIN PUERTO DETECTADO'}</text>
            </svg>
            <div className="card" style={{ marginTop: 10 }}>
              <b>Módulos y drivers</b>
              {modules.length === 0 ? <p className="meta">Detectando…</p> : modules.map((m) => (
                <div key={m.name} style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '7px 0' }}>
                  <span>{m.ok ? '☑' : '☐'}</span><span style={{ flex: 1 }}>{m.name}</span>
                  <span className={`pill ${m.ok ? 'ok' : 'warn'}`}>{m.state}</span>
                </div>))}
              {driverFiles.map((f, i) => (
                <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '7px 0' }}>
                  <span>☐</span><span style={{ flex: 1 }}>{f.name} ({Math.round(f.size / 1024)} KB)</span><span className="pill warn">Pendiente de verificar</span>
                </div>))}
              {compiling ? <div style={{ marginTop: 8 }}><div className="progressline"><i style={{ width: '65%' }} /></div><span className="meta">Compilando vía puente… (sin cargar nada a la placa)</span></div> : null}
              <p className="meta" style={{ marginTop: 8 }}>Módulos listos: {readyCount} · Drivers verificados: 0 (MY_IA no firma drivers; verifica origen/firma tú antes de instalar)</p>
            </div>
          </div>
          <div className="inject-console" id="inject-console">
            <b className="console-title">Terminal de Consola · Inyección de Código / Log de Drivers</b>
            <div className="log" ref={logRef} style={{ height: 280, marginTop: 8 }}>{log}</div>
            <div className="row" style={{ marginTop: 8 }}>
              <button type="button" className="mini ghost" onClick={() => setLog('')}>🗑 Clear Log</button>
              <label className="switchrow" style={{ flex: '0 0 auto' }}><input type="checkbox" checked={autoScroll} onChange={(e) => setAutoScroll(e.target.checked)} /> Auto-scroll</label>
              <span style={{ flex: 1 }} />
              <button type="button" className="mini ghost" onClick={async () => { try { await navigator.clipboard.writeText(log); logLine('Log copiado al portapapeles.'); } catch { logLine('No se pudo copiar (permiso del navegador).'); } }}>⧉ Copiar Log</button>
            </div>
            {bridge ? <div className="row" style={{ marginTop: 8 }}>
              <button type="button" className="ghost" onClick={async () => { const r = await bridge.launchTool('unity'); logLine(JSON.stringify(r)); }}>Abrir Unity (confirmación)</button>
              <button type="button" className="ghost" onClick={async () => { const r = await bridge.launchTool('blender'); logLine(JSON.stringify(r)); }}>Abrir Blender (confirmación)</button>
              <button type="button" className="ghost" onClick={() => void connectSerial()}>Conectar Web Serial</button>
            </div> : <div className="row" style={{ marginTop: 8 }}><button type="button" className="ghost" onClick={() => void connectSerial()}>Conectar Web Serial (Chrome/Edge)</button><p className="hint" style={{ flex: '1 1 200px' }}>En la app instalada el puente puede lanzar Unity/Blender tras tu confirmación, listar COM y compilar. Nunca se carga firmware sin confirmar modelo, voltaje y respaldo cuando sea posible.</p></div>}
          </div>
        </div>
        <div className="row inject-actions" style={{ marginTop: 12 }}>
          <label style={{ flex: '1 1 220px', textTransform: 'none', letterSpacing: 0 }}>📁 Cargar archivo .BIN / Driver
            <input type="file" multiple accept=".bin,.hex,.zip,.ino,.txt,.elf" onChange={(e) => void loadDrivers(e.target.files)} /></label>
          <button type="button" disabled={compiling} onClick={() => void compile()}>⚡ Inyectar Código / Flashear (compilar con confirmación)</button>
          <button type="button" className="ghost" onClick={() => void driverZip()}>⬇ Descargar Paquete de Drivers (.ZIP)</button>
        </div>
        <p className="hint">«Flashear» compila con el puente de escritorio; la carga física a la placa se hace tras verificar puerto/modelo/voltaje en la herramienta (PlatformIO/arduino-cli), nunca de forma automática sin confirmación. Los datos de voltaje se muestran solo si el equipo los envía por serie.</p>
      </div>

      <div className="panel" style={{ marginTop: 14 }} id="inject-android">
        <h2>📱 Android / AOSP — detección de dispositivo (solo lectura)</h2>
        {!tools ? <p>Detectando…</p> : <>
          <div className="statusrow">
            <span className={`pill ${tools.android?.adb?.available ? 'ok' : 'warn'}`}>ADB: {tools.android?.adb?.available ? `detectado ${tools.android.adb.version || ''}` : 'no detectado'}</span>
            <span className={`pill ${tools.android?.fastboot?.available ? 'ok' : 'warn'}`}>Fastboot: {tools.android?.fastboot?.available ? 'detectado' : 'no detectado'}</span>
            <span className="pill">Dispositivos: {tools.android?.devices?.length || 0}</span>
          </div>
          {tools.android?.devices?.length ? tools.android.devices.map((d: any) => (
            <div className="card" key={d.serial}><b>{d.manufacturer || 'Fabricante ?'} · {d.model || 'Modelo ?'}</b>
              <div className="meta">Serie: {d.serial} · Estado ADB: {d.state}</div>
              {d.state === 'device' ? <div className="grid2">
                {([
                  ['Nombre', d.name], ['Marca', d.brand], ['Dispositivo', d.device], ['Procesador', d.processor],
                  ['Android', d.android], ['Nivel API', d.apiLevel], ['Arquitectura', d.arch], ['Kernel', d.kernel],
                  ['Resolución', d.resolution], ['RAM total', formatBytes(d.ramTotalBytes)], ['RAM disponible', formatBytes(d.ramAvailableBytes)],
                  ['Almacenamiento /data', formatBytes(d.storageTotalBytes)], ['Disponible /data', formatBytes(d.storageAvailableBytes)],
                ] as [string, string | undefined][]).filter(([, value]) => Boolean(value)).map(([label, value]) => (
                  <div className="meta" key={label}><b>{label}:</b> {value}</div>
                ))}
              </div> : <p className="meta">ADB muestra el dispositivo como «{d.state}». Autorízalo en la pantalla del teléfono para leer sus especificaciones; no se ejecutaron comandos shell.</p>}
            </div>
          )) : <p className="meta">{tools.android?.adb?.available ? 'No hay teléfonos ADB conectados. Conecta el dispositivo por USB, activa «Depuración USB» y pulsa «Redetectar Equipo».' : 'ADB no está instalado o no se encuentra en PATH; la detección de Android queda pendiente.'}</p>}
          <p className="hint">Diagnóstico local y de solo lectura (`adb devices -l`, `getprop`, `uname`, `/proc/meminfo`, `wm size`, `df`). No desbloquea bootloaders, no borra datos, no flashea ni instala nada. Sin ADB disponible no se inventan especificaciones. Compilar AOSP/ROM requiere Linux, un checkout grande y compatibilidad exacta del dispositivo; MY_AI aún no genera ni instala una ROM.</p>
        </>}
      </div>

      <div className="panel" style={{ marginTop: 14 }} id="inject-codegen">
        <h2>⌨️ Generador de código (Arduino / ESP32)</h2>
        <div className="grid2">
          <div><label>Placa</label><select value={board} onChange={(e) => setBoard(e.target.value)}><option>Arduino Uno</option><option>Arduino Nano</option><option>ESP32</option><option>ESP8266</option><option>Microcontrolador genérico</option></select>
            <label>Título</label><input value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <div><label>Sensor / entrada</label><select value={sensorType} onChange={(e) => setSensorType(e.target.value)}><option>analógico</option><option>digital</option><option>temperatura (DHT)</option><option>distancia (HC-SR04)</option><option>movimiento (PIR)</option></select>
            <div className="row"><div><label>Pin LED</label><input value={ledPin} onChange={(e) => setLedPin(e.target.value)} /></div><div><label>Pin sensor</label><input value={sensorPin} onChange={(e) => setSensorPin(e.target.value)} /></div></div></div>
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <button type="button" onClick={() => void generate()}>Generar sketch</button>
          <button type="button" className="ghost" onClick={() => saveBlob(new Blob([code], { type: 'text/plain' }), `${title.replace(/[^a-z0-9]+/gi, '_') || 'sketch'}.ino`)}>⬇ Descargar .ino</button>
        </div>
        <label>Editor</label>
        <textarea value={code} onChange={(e) => setCode(e.target.value)} rows={16} spellCheck={false} style={{ fontFamily: 'Consolas, monospace', fontSize: 13 }} />
        <div className="warn">⚠️ Antes de programar: confirma modelo y voltaje (Uno 5 V, ESP32 3,3 V). No instales drivers sin verificar origen/firma. Haz respaldo del firmware anterior cuando la placa lo permita. Los datos de voltaje/temperatura mostrados proceden del dispositivo real, nunca se inventan.</div>
      </div>
    </div>
    </IdeShell>
  );
}

/* ---------------- MODELOS IA · panel de administración ---------------- */
const STATUS_LABEL: Record<string, string> = { available: 'Disponible', ready: 'Listo (sin probar)', disabled: 'Desactivado', 'config-pending': 'Configuración pendiente', error: 'Error', connecting: 'Conectando…' };
export function SessionModels({ onTask }: { onTask: () => void }) {
  const [states, setStates] = useState<any[]>([]);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [provider, setProvider] = useState('fal');
  const [key, setKey] = useState('');
  const [tts, setTts] = useState<any>(null);

  const load = async () => {
    try { setStates(await api.modelsStates()); } catch (e: any) { setErr(e.message); }
    try { const c = await api.config(); setTts(c.providersDetail?.tts); } catch { /* noop */ }
  };
  useEffect(() => { void load(); }, []);

  const test = async (id: string) => {
    setBusy(id); setErr(''); setMsg('');
    try { const r: any = await api.testModel(id); setStates(r.states); setMsg(r.result.ok ? `Conexión OK (${r.result.latencyMs} ms vía ${r.result.providerLabel || r.result.provider})` : `Sin conexión: ${r.result.error}`); }
    catch (e: any) { setErr(e.message); }
    finally { setBusy(''); onTask(); }
  };
  const toggle = async (st: any) => {
    if (st.enabled && !confirm(`¿Desactivar ${st.name}? No recibirá trabajos nuevos; los que estén en curso se conservan y no se interrumpen.`)) return;
    setBusy(st.id); setErr('');
    try { const r: any = await api.setModelEnabled(st.id, !st.enabled); setMsg(r.running > 0 ? `${st.name} ${!st.enabled ? 'activado' : 'desactivado'} · ${r.running} tarea(s) en curso conservadas` : `${st.name} ${!st.enabled ? 'activado' : 'desactivado'}`); await load(); }
    catch (e: any) { setErr(e.message); }
    finally { setBusy(''); onTask(); }
  };
  const saveKey = async () => {
    if (!key.trim()) { setErr('Escribe la clave primero.'); return; }
    if (!confirm(`Guardar la clave de ${provider} SOLO en el .env de este equipo (backend local)? No se mostrará completa en la interfaz ni se subirá a GitHub.`)) return;
    setErr(''); setMsg('');
    try { await api.saveProviderKey(provider, key.trim()); setKey(''); setMsg('Clave guardada en el servidor (configurada; no se muestra). Ahora pulsa «Probar conexión» en el modelo correspondiente.'); await load(); }
    catch (e: any) { setErr(e.message); }
  };
  const removeKey = async () => {
    if (!confirm(`¿Quitar la clave de ${provider} del .env local?`)) return;
    try { await api.deleteProviderKey(provider); setMsg('Clave eliminada del .env local.'); await load(); } catch (e: any) { setErr(e.message); }
  };

  return (
    <div>
      <div className="panel">
        <div className="viewer-head"><h2>🧠 Modelos de inteligencia artificial</h2><FullBtn title="Ver Modelos IA en toda la pantalla" /></div>
        <p>Los 4 modelos del coordinador. Cada estado viene de una comprobación real contra el proveedor (botón «Probar conexión»); sin clave en el servidor el estado es «Configuración pendiente» y Airi deja los trabajos en cola sin inventar resultados. La configuración se guarda en el backend y es la misma para web y escritorio.</p>
        {err ? <div className="err">{err}</div> : null}{msg ? <div className="notice">{msg}</div> : null}
        <div className="cards">
          {states.map((s) => (
            <div className="card" key={s.id}>
              <div style={{ fontSize: 30 }}>{s.icon}</div>
              <b>{s.name}</b>
              <div className="meta">{s.fn}</div>
              <div className="meta" style={{ marginTop: 6 }}>
                Proveedor: <b style={{ display: 'inline', color: 'var(--text)' }}>{s.providerLabel || 'sin configurar'}</b>{s.model ? <><br />Modelo: {s.model}</> : null}
                <br />Ejecución: {s.execution_mode === 'local_cpu' ? 'Local (CPU de este PC)' : s.execution_mode === 'local_checkpoint' ? 'Local en disco (sin motor SDXL todavía)' : s.execution_mode === 'lora_addon' ? 'Complemento local (necesita checkpoint SDXL + motor)' : 'Externa (proveedor / GPU remota)'}
                <br />Local en disco: {s.local ? `${s.local.folder} · ${s.local.gb} GB · ${s.local.license || '—'}` : 'no detectado'}
                {s.lastTest ? <><br />Última prueba: {new Date(s.lastTest.at).toLocaleString('es-ES')}{s.lastTest.latencyMs != null ? ` · ${s.lastTest.latencyMs} ms` : ''}</> : null}
              </div>
              <div style={{ margin: '8px 0' }}>
                <span className={`pill ${s.status === 'available' ? 'ok' : s.status === 'error' ? 'warn' : ''}`}>{busy === s.id ? '● Conectando…' : `● ${STATUS_LABEL[s.status] || s.status}`}</span>
                <span className={`pill ${s.enabled ? 'ok' : ''}`}>{s.enabled ? 'Activado' : 'Desactivado'}</span>
              </div>
              {s.lastTest?.error ? <div className="err" style={{ margin: '6px 0' }}>{s.lastTest.error}</div> : null}
              <div className="row">
                <button type="button" className="mini" disabled={busy === s.id} onClick={() => void test(s.id)}>{busy === s.id ? 'Probando…' : 'Probar conexión'}</button>
                <button type="button" className={`mini ${s.enabled ? 'danger' : ''}`} disabled={busy === s.id} onClick={() => void toggle(s)}>{s.enabled ? 'Desactivar' : 'Activar'}</button>
              </div>
            </div>
          ))}
        </div>
        {states.length === 0 ? <p className="meta">Cargando estados desde el backend…</p> : null}
        <h3>Voz de Airi · Kokoro-82M (local)</h3>
        <div className="card">
          <b>🎙️ Kokoro TTS</b>
          <div className="meta">{tts ? tts.label : 'Cargando…'} · Misma voz en las 4 sesiones. En este PC corre en CPU (Python 3.12 aislado vía uv, sin tocar tu Python 3.15).</div>
          <div className="row" style={{ marginTop: 8 }}>
            <button type="button" className="mini" onClick={() => void speak('Hola, mi señor. Soy Airi, su asistente de MY_IA.', 'ef_dora')}>🔊 Probar voz</button>
            <span className="meta">Si Kokoro no está instalado, habla la voz femenina del navegador y la UI lo etiqueta.</span>
          </div>
        </div>
      </div>

      <div className="panel" style={{ marginTop: 14 }}>
        <h2>🔑 Claves de proveedores (solo en este equipo)</h2>
        <p>Formulario seguro: la clave se envía únicamente a tu backend local del Setup y se guarda en `D:\My_AI\.env` (fuera de git). La interfaz **nunca** la vuelve a mostrar; solo verás «configurada». Nunca la pegues en el chat.</p>
        <div className="row">
          <select value={provider} onChange={(e) => setProvider(e.target.value)} style={{ flex: '0 0 230px' }} aria-label="Proveedor">
            <option value="fal">fal.ai — FAL_KEY (FLUX · LTX · TRELLIS)</option>
            <option value="openrouter">OpenRouter — OPENROUTER_API_KEY (Qwen)</option>
            <option value="deepinfra">DeepInfra — DEEPINFRA_API_KEY</option>
            <option value="replicate">Replicate — REPLICATE_API_TOKEN</option>
            <option value="runware">Runware — RUNWARE_API_KEY (TRELLIS barato)</option>
            <option value="together">Together — TOGETHER_API_KEY</option>
          </select>
          <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Pega aquí la clave (solo viaja a tu backend local)" autoComplete="off" />
          <button type="button" onClick={() => void saveKey()}>Guardar clave</button>
          <button type="button" className="ghost" onClick={() => void removeKey()}>Quitar clave</button>
        </div>
        <p className="hint">Sin contratar nada: crear la cuenta/clave en cada proveedor es tu paso (altas gratuitas, pago solo por uso generado). Servidor propio: rellena `LLM_BASE_URL`/`IMAGE_API_URL`/… en `.env` y tendrá prioridad sobre los proveedores alojados.</p>
      </div>

      <div className="panel" style={{ marginTop: 14 }}>
        <h2>🤝 Coordinador de agentes</h2>
        <p>Airi analiza cada petición y asigna solo los modelos necesarios (ej.: videojuego con personaje 3D → Qwen programa, TRELLIS genera el recurso, FLUX prepara texturas). Cada tarea lleva agente, modelo, prioridad (P1–P3), reintentos y estado en **Tareas** (con Cancelar/Reintentar). Los modelos desactivados no reciben trabajos nuevos.</p>
      </div>
    </div>
  );
}
