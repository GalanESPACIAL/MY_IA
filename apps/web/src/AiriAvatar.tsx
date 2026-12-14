import { useEffect, useRef, useState } from 'react';

/**
 * Airi en 3D (three.js + GLTFLoader, carga DIFERIDA: primero el póster).
 * El GLB actual es una malla estática sin rig (0 skins, 0 clips — verificado):
 * se anima el cuerpo entero (flotar/respirar/mirar al cursor/inclinarse al hablar).
 * Si el GLB se reemplaza por uno rigged, los clips Idle/Wave/Talk/Greet/Listen
 * se reproducen automáticamente por nombre. Incluye rejilla/ejes y controles
 * Rotar · Mover · Zoom · Restablecer, como en el visor de referencia.
 */
export default function AiriAvatar({ speaking = false, listening = false, mood = 'idle', backdropImage = '', initial3d = false, compact = false, cube = false }: { speaking?: boolean; listening?: boolean; mood?: string; backdropImage?: string; initial3d?: boolean; compact?: boolean; cube?: boolean }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({ speaking, listening, mood, mouseX: 0, mouseY: 0 });
  const apiRef = useRef<any>({});
  const [use3d, setUse3d] = useState(initial3d);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [autoRotate, setAutoRotate] = useState(false);
  const [moveMode, setMoveMode] = useState(false);
  stateRef.current = { ...stateRef.current, speaking, listening, mood };

  useEffect(() => {
    let lastThrottle = 0;
    const onMove = (e: MouseEvent) => {
      const now = Date.now();
      if (now - lastThrottle < 100) return; // máx. 10 actualizaciones/s del seguimiento (suficiente y sin despertar la GPU sin parar)
      lastThrottle = now;
      stateRef.current.mouseX = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      stateRef.current.mouseY = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      (stateRef.current as any).lastMove = now;
    };
    window.addEventListener('pointermove', onMove);
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  useEffect(() => { apiRef.current.autoRotate = autoRotate; }, [autoRotate]);
  useEffect(() => { apiRef.current.moveMode = moveMode; }, [moveMode]);
  useEffect(() => { apiRef.current.backdropImage = backdropImage; if (backdropImage && apiRef.current.setBackdrop) apiRef.current.setBackdrop(backdropImage); }, [backdropImage]);

  useEffect(() => {
    if (!use3d || !mountRef.current) return;
    let disposed = false;
    let raf = 0;
    let idleTimer: any = null;
    (async () => {
      // En el chat compacto se difiere la carga del GLB (108 MB) a un momento idle:
      // la app abre rápida con el retrato y el cuerpo 3D aparece unos segundos después.
      if (compact) {
        await new Promise((r) => {
          if ('requestIdleCallback' in window) window.requestIdleCallback(() => r(undefined), { timeout: 2500 });
          else setTimeout(r, 1800);
        });
        if (disposed) return;
      }
      try {
        const THREE = await import('three');
        const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
        if (disposed || !mountRef.current) return;
        const el = mountRef.current;
        const w = el.clientWidth || 300, h = el.clientHeight || 380;
        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
        renderer.setSize(w, h); renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
        el.appendChild(renderer.domElement);
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(38, w / h, 0.1, 100);
        const CAM0 = new THREE.Vector3(0, 1.1, 4.2);
        camera.position.copy(CAM0);
        scene.add(new THREE.AmbientLight(0xffffff, 1.6));
        const key = new THREE.DirectionalLight(0x8affd1, 2.2); key.position.set(2, 3, 4); scene.add(key);
        const rim = new THREE.DirectionalLight(0x19e3c2, 1.1); rim.position.set(-3, 1.5, -2); scene.add(rim);
        // Rejilla + ejes X/Y/Z SOLO en el visor grande (en el chat compacto no van: avatar limpio)
        if (!compact) {
          const grid = new THREE.GridHelper(9, 18, 0x2a7f8c, 0x16424d);
          grid.position.y = -0.02; scene.add(grid);
          scene.add(new THREE.AxesHelper(2.6));
        }
        // Fondo: imagen importada por el usuario (plano detrás del modelo)
        let backdrop: any = null;
        const setBackdrop = (src: string) => {
          if (backdrop) { scene.remove(backdrop); backdrop.geometry?.dispose(); backdrop.material?.dispose(); backdrop = null; }
          if (!src) return;
          new THREE.TextureLoader().load(src, (tex: any) => {
            if (disposed) return;
            tex.colorSpace = THREE.SRGBColorSpace;
            backdrop = new THREE.Mesh(new THREE.PlaneGeometry(7.5, 4.6), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.92 }));
            backdrop.position.set(0, 1.5, -1.8); scene.add(backdrop);
          });
        };
        apiRef.current.setBackdrop = setBackdrop;
        if (apiRef.current.backdropImage) setBackdrop(apiRef.current.backdropImage);
        const loader = new GLTFLoader();
        let gltf: any;
        if (cube) {
          // Escena del Visor (referencia): cubo neón sobre la rejilla, no la figura de Airi.
          const geo = new THREE.BoxGeometry(1.25, 1.25, 1.25);
          const grp = new THREE.Group();
          grp.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x0d4a3a, transparent: true, opacity: 0.55 })));
          grp.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x19e3c2 })));
          grp.add(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.62, 0.62, 0.62)), new THREE.LineBasicMaterial({ color: 0x00e68a })));
          gltf = { scene: grp, animations: [] };
        } else {
          gltf = await loader.loadAsync('airi/model.glb');
        }
        if (disposed) return;
        const model = gltf.scene;
        const box = new THREE.Box3().setFromObject(model);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const scale = 2.35 / Math.max(size.y || 1, 0.001);
        model.scale.setScalar(scale);
        model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
        if (cube) { model.scale.setScalar(1.0); model.position.set(0, 0.63, 0); }
        const group = new THREE.Group(); group.add(model); scene.add(group);
        const baseY = 0;
        apiRef.current.zoomBy = (f: number) => { camera.position.z = Math.min(9, Math.max(2.2, camera.position.z * f)); };
        apiRef.current.resetView = () => { camera.position.copy(CAM0); group.position.set(0, baseY, 0); apiRef.current.moveOffset = { x: 0, y: 0 }; };
        apiRef.current.moveOffset = { x: 0, y: 0 };
        // Mover: arrastrar desplaza el modelo cuando el modo está activo
        let dragging = false, lastX = 0, lastY = 0;
        const onDown = (e: PointerEvent) => { if (!apiRef.current.moveMode) return; dragging = true; lastX = e.clientX; lastY = e.clientY; };
        const onDrag = (e: PointerEvent) => { if (!dragging) return; apiRef.current.moveOffset.x += (e.clientX - lastX) * 0.005; apiRef.current.moveOffset.y -= (e.clientY - lastY) * 0.005; lastX = e.clientX; lastY = e.clientY; };
        const onUp = () => { dragging = false; };
        el.addEventListener('pointerdown', onDown); window.addEventListener('pointermove', onDrag); window.addEventListener('pointerup', onUp);
        apiRef.current.cleanupDrag = () => { el.removeEventListener('pointerdown', onDown); window.removeEventListener('pointermove', onDrag); window.removeEventListener('pointerup', onUp); };
        const mixer = new THREE.AnimationMixer(model);
        const actions: Record<string, any> = {};
        (gltf.animations || []).forEach((clip: any) => { actions[String(clip.name || '').toLowerCase()] = mixer.clipAction(clip); });
        const playClip = (names: string[]) => { for (const n of names) { const a = actions[n]; if (a && !a.isRunning()) { a.reset().fadeIn(0.3).play(); return a; } } return null; };
        const idle = playClip(['idle', 'idle_loop', 'breathing']) || (gltf.animations?.[0] ? mixer.clipAction(gltf.animations[0]) : null);
        idle?.play?.();
        let greeted = false;
        const clock = new THREE.Clock();
        let lastRenderMs = 0;
        let renderedOnce = false;
        const tick = () => {
          if (disposed) return;
          const s = stateRef.current;
          // Sin lag en reposo: tras 2 s sin actividad el bucle se DETIENE (rechequeo cada 500 ms, coste ~0)
          // y al volver a mover el ratón / hablar / rotar se reanuda solo.
          const activeNow = s.speaking || apiRef.current.autoRotate || apiRef.current.moveMode || dragging || Date.now() - ((s as any).lastMove || 0) < 2000;
          if ((!activeNow || document.hidden) && renderedOnce) {
            idleTimer = setTimeout(() => { if (!disposed) raf = requestAnimationFrame(tick); }, 500);
            return;
          }
          raf = requestAnimationFrame(tick);
          const nowMs = performance.now();
          if (nowMs - lastRenderMs < 50) return; // máx. ~20 fps: el movimiento sutil no necesita 60 (ahorra CPU/GPU)
          lastRenderMs = nowMs;
          const dt = Math.min(0.1, clock.getDelta());
          const t = clock.elapsedTime;
          if (s.mood === 'greet' && !greeted) { greeted = true; playClip(['wave', 'greet', 'hello', 'saludar']); setTimeout(() => { greeted = false; }, 3500); }
          if (s.speaking) playClip(['talk', 'speaking', 'hablar']);
          mixer.update(dt);
          const bobSpeed = s.speaking ? 7 : s.listening ? 1.4 : 2;
          const mo = apiRef.current.moveOffset || { x: 0, y: 0 };
          group.position.set(mo.x, baseY + Math.sin(t * bobSpeed) * (s.speaking ? 0.025 : 0.045) + mo.y, 0);
          if (apiRef.current.autoRotate) group.rotation.y += dt * 0.7;
          else group.rotation.y = s.mouseX * 0.45 + Math.sin(t * 0.6) * 0.05;
          group.rotation.x = s.mouseY * 0.12 + (s.speaking ? Math.sin(t * 7) * 0.02 : 0);
          group.rotation.z = s.listening ? 0.06 : Math.sin(t * 1.1) * 0.015;
          camera.lookAt(0, 1.08, 0);
          renderer.render(scene, camera);
          renderedOnce = true;
        };
        tick();
        setLoaded(true);
        const ro = new ResizeObserver(() => { const nw = el.clientWidth, nh = el.clientHeight; if (nw && nh) { camera.aspect = nw / nh; camera.updateProjectionMatrix(); renderer.setSize(nw, nh); } });
        ro.observe(el);
        apiRef.current.ro = ro;
      } catch (e: any) {
        if (!disposed) setError(`No se pudo cargar el 3D (${e?.message || 'error'}). Se muestra el retrato.`);
      }
    })();
    return () => { disposed = true; cancelAnimationFrame(raf); clearTimeout(idleTimer); apiRef.current.ro?.disconnect(); apiRef.current.cleanupDrag?.(); if (mountRef.current) mountRef.current.innerHTML = ''; };
  }, [use3d]);

  return (
    <div className="airi-3d viewerwrap">
      {!use3d || !loaded ? <img className={`airi-poster ${compact ? 'airi-compact-media' : ''}`} src="airi/poster.jpg" alt="Airi — asistente de MY_IA" /> : null}
      {use3d ? <div ref={mountRef} className={`airi-canvas ${loaded ? 'on' : ''} ${compact ? 'airi-compact-media' : ''}`} aria-hidden={!loaded} /> : null}
      {use3d && loaded && !compact ? (
        <div className="viewer-tools">
          <button type="button" className={`mini ${autoRotate ? '' : 'ghost'}`} onClick={() => setAutoRotate((v) => !v)} title="Rotar automáticamente">⟳ Rotar</button>
          <button type="button" className={`mini ${moveMode ? '' : 'ghost'}`} onClick={() => setMoveMode((v) => !v)} title="Arrastra sobre el visor para mover a Airi">✥ Mover</button>
          <button type="button" className="mini ghost" onClick={() => apiRef.current.zoomBy?.(0.85)} title="Acercar">⊕ Zoom</button>
          <button type="button" className="mini ghost" onClick={() => apiRef.current.zoomBy?.(1.18)} title="Alejar">⊖ Zoom</button>
          <button type="button" className="mini ghost" onClick={() => apiRef.current.resetView?.()} title="Restablecer vista">↺ Restablecer</button>
        </div>
      ) : null}
      <div className="airi-3d-bar">
        <span>{compact ? (loaded ? 'Airi 3D' : use3d ? 'Cargando…' : 'Airi') : cube ? (loaded ? 'Escena 3D · rejilla/ejes' : 'Cargando escena…') : loaded ? 'Airi 3D · rejilla/ejes · cuerpo entero' : use3d ? 'Cargando cuerpo 3D…' : 'Retrato de Airi'}</span>
        <button type="button" className="mini" onClick={() => { setUse3d((v) => !v); setLoaded(false); setError(''); }}>{use3d ? (compact ? 'Foto' : 'Ver retrato') : (compact ? 'Cuerpo 3D' : 'Cargar cuerpo 3D')}</button>
      </div>
      {error ? <div className="warn">{error}</div> : null}
    </div>
  );
}
