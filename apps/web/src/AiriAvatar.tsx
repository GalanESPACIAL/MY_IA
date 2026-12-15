import { useEffect, useRef, useState } from 'react';

/**
 * Airi en 3D (three.js + GLTFLoader, carga DIFERIDA: primero el póster).
 * El GLB actual es una malla estática sin rig (0 skins, 0 clips — verificado):
 * se anima el cuerpo entero (flotar/respirar/mirar al cursor/inclinarse al hablar).
 * Si el GLB se reemplaza por uno rigged, los clips Idle/Wave/Talk/Greet/Listen
 * se reproducen automáticamente por nombre. Incluye rejilla/ejes y controles
 * Rotar · Mover · Zoom · Restablecer, como en el visor de referencia.
 */
export default function AiriAvatar({ speaking = false, listening = false, mood = 'idle', backdropImage = '', initial3d = false, compact = false, cube = false, model3d = '' }: { speaking?: boolean; listening?: boolean; mood?: string; backdropImage?: string; initial3d?: boolean; compact?: boolean; cube?: boolean; model3d?: string }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({ speaking, listening, mood, mouseX: 0, mouseY: 0 });
  const apiRef = useRef<any>({});
  const [use3d, setUse3d] = useState(initial3d);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [autoRotate, setAutoRotate] = useState(false);
  const [moveMode, setMoveMode] = useState(false);
  const [showBones, setShowBones] = useState(false); // inspección del esqueleto (BoneHelper) en el visor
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
  useEffect(() => { if (apiRef.current.boneLines) apiRef.current.boneLines.lines.visible = showBones; }, [showBones, loaded]);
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
        const CAM0 = cube ? new THREE.Vector3(3.0, 2.35, 3.4) : new THREE.Vector3(0, 1.1, 4.2); // visor: vista elevada estilo Blender
        camera.position.copy(CAM0);
        scene.add(new THREE.AmbientLight(0xffffff, 1.6));
        const key = new THREE.DirectionalLight(0x8affd1, 2.2); key.position.set(2, 3, 4); scene.add(key);
        const rim = new THREE.DirectionalLight(0x19e3c2, 1.1); rim.position.set(-3, 1.5, -2); scene.add(rim);
        // Rejilla + ejes X/Y/Z SOLO en el visor grande (en el chat compacto no van: avatar limpio)
        // Ejes gruesos (cilindro + cono de flecha) con etiqueta de texto flotante en la punta,
        // en azul-verde neón: X cian a la derecha, Y verde arriba, Z azul hacia el frente.
        if (!compact) {
          const grid = new THREE.GridHelper(9, 18, 0x2a7f8c, 0x16424d);
          grid.position.y = -0.02; scene.add(grid);
          const makeLabel = (text: string, css: string) => {
            const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256;
            const ctx = cv.getContext('2d')!;
            ctx.font = '900 150px Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.lineWidth = 16; ctx.strokeStyle = 'rgba(2,10,18,0.9)'; ctx.strokeText(text, 128, 134);
            ctx.fillStyle = css; ctx.fillText(text, 128, 134);
            const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
            const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
            spr.scale.set(0.44, 0.44, 1); spr.renderOrder = 10;
            return spr;
          };
          const makeAxis = (dir: any, color: number, css: string, label: string) => {
            const g = new THREE.Group();
            const len = 1.5;
            const up = new THREE.Vector3(0, 1, 0);
            const quat = new THREE.Quaternion().setFromUnitVectors(up, dir.clone().normalize());
            const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, len, 10), new THREE.MeshBasicMaterial({ color }));
            shaft.quaternion.copy(quat); shaft.position.copy(dir.clone().multiplyScalar(len / 2)); g.add(shaft);
            const tip = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.3, 18), new THREE.MeshBasicMaterial({ color }));
            tip.quaternion.copy(quat); tip.position.copy(dir.clone().multiplyScalar(len + 0.13)); g.add(tip);
            const tag = makeLabel(label, css); tag.position.copy(dir.clone().multiplyScalar(len + 0.34)); if (label === 'Z') { tag.position.y += 0.3; tag.scale.set(0.3, 0.3, 1); } g.add(tag);
            return g;
          };
          const axes = new THREE.Group();
          axes.add(makeAxis(new THREE.Vector3(1, 0, 0), 0x00cfff, '#38d6ff', 'X'));
          axes.add(makeAxis(new THREE.Vector3(0, 1, 0), 0x00ff9d, '#37f07d', 'Y'));
          axes.add(makeAxis(new THREE.Vector3(0, 0, 1), 0x2f7bff, '#4da3ff', 'Z'));
          scene.add(axes);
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
        if (model3d) {
          // Modelo 3D real generado (GLB del motor Blender/TRELLIS): sustituye al cubo en el visor.
          gltf = await loader.loadAsync(model3d);
        } else if (cube) {
          // Escena del Visor tipo Blender (escena por defecto) en azul-verde neón:
          // cubo sólido sombreado turquesa con bordes neón #00f0ff sobre la rejilla,
          // ejes del suelo, cámara wireframe a la izquierda y luz arriba a la derecha.
          const geo = new THREE.BoxGeometry(0.95, 0.95, 0.95);
          const grp = new THREE.Group();
          const face = (c: number) => new THREE.MeshBasicMaterial({ color: c });
          // orden de materiales BoxGeometry: +x, -x, +y (arriba, clara), -y, +z (frontal), -z
          grp.add(new THREE.Mesh(geo, [face(0x0e7f9e), face(0x0a6d8c), face(0x37e0d4), face(0x074b63), face(0x14b8c4), face(0x0b93a8)]));
          grp.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x00f0ff })));
          // Líneas de ejes por el suelo (como X/Y de Blender, aquí X cian y Z azul) cruzando toda la rejilla
          const floorLine = (w: number, d: number, c: number) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.012, d), new THREE.MeshBasicMaterial({ color: c })); m.position.y = 0.008; return m; };
          scene.add(floorLine(9, 0.035, 0x00cfff));
          scene.add(floorLine(0.035, 9, 0x2f7bff));
          // Cámara de la escena (wireframe: pirámide + rectángulo), a la izquierda mirando al cubo
          const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
          const A = V(0.42, 0, 0), B = V(-0.3, 0.2, 0.28), C = V(-0.3, 0.2, -0.28), D = V(-0.3, -0.2, -0.28), E = V(-0.3, -0.2, 0.28);
          const camObj = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([B, C, C, D, D, E, E, B, A, B, A, C, A, D, A, E]), new THREE.LineBasicMaterial({ color: 0x19e3c2, transparent: true, opacity: 0.9 }));
          camObj.position.set(-1.3, 0.32, 0.7); camObj.rotation.y = 0.42; camObj.scale.setScalar(1.25); scene.add(camObj);
          // Luz de la escena (icono: anillo con 8 rayos y bombilla), arriba a la derecha
          const lightObj = new THREE.Group(); lightObj.position.set(0.2, 2.0, -1.4); lightObj.scale.setScalar(1.25);
          lightObj.add(new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.012, 8, 32), new THREE.MeshBasicMaterial({ color: 0x00f0ff })));
          const rayPts: any[] = [];
          for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; rayPts.push(V(Math.cos(a) * 0.18, Math.sin(a) * 0.18, 0), V(Math.cos(a) * 0.27, Math.sin(a) * 0.27, 0)); }
          lightObj.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(rayPts), new THREE.LineBasicMaterial({ color: 0x00e5ff })));
          lightObj.add(new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 12), new THREE.MeshBasicMaterial({ color: 0x7dfcff })));
          lightObj.rotation.set(0.4, -0.4, 0); scene.add(lightObj);
          gltf = { scene: grp, animations: [] };
        } else {
          gltf = await loader.loadAsync('airi/model.glb');
        }
        if (disposed) return;
        const model = gltf.scene;
        const box = new THREE.Box3().setFromObject(model);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const scale = (model3d ? 2.15 : 2.35) / Math.max(size.y || 1, 0.001); // encuadre automático al tamaño del modelo
        model.scale.setScalar(scale);
        model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
        if (cube && !model3d) { model.scale.setScalar(1.0); model.position.set(0, 0.48, 0); model.rotation.y = -0.55; }
        const group = new THREE.Group(); group.add(model); scene.add(group);
        try {
          const bones: any[] = [];
          model.traverse((o: any) => { if (o.isBone) bones.push(o); });
          if (bones.length) {
            const pairs: any[] = [];
            bones.forEach((b: any) => { const kids = (b.children || []).filter((c: any) => c.isBone); if (kids.length) kids.forEach((k: any) => pairs.push([b, k])); else pairs.push([b, null]); });
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pairs.length * 6), 3));
            const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x37f07d, transparent: true, opacity: 0.95, depthTest: false }));
            lines.renderOrder = 20; lines.visible = false; lines.frustumCulled = false;
            scene.add(lines);
            apiRef.current.boneLines = { lines, pairs };
          }
        } catch { /* sin huesos que inspeccionar */ }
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
          camera.lookAt(0, cube ? 0.55 : 1.08, 0);
          const bl = apiRef.current.boneLines;
          if (bl?.lines?.visible) {
            const arr = bl.lines.geometry.attributes.position;
            bl.pairs.forEach((pr: any, idx: number) => {
              const wp = new THREE.Vector3(); pr[0].getWorldPosition(wp);
              arr.setXYZ(idx * 2, wp.x, wp.y, wp.z);
              if (pr[1]) { const w2 = new THREE.Vector3(); pr[1].getWorldPosition(w2); arr.setXYZ(idx * 2 + 1, w2.x, w2.y, w2.z); }
              else arr.setXYZ(idx * 2 + 1, wp.x, wp.y + 0.09, wp.z);
            });
            arr.needsUpdate = true;
          }
          renderer.render(scene, camera);
          renderedOnce = true;
        };
        tick();
        setLoaded(true);
        const ro = new ResizeObserver(() => { const nw = el.clientWidth, nh = el.clientHeight; if (nw && nh) { camera.aspect = nw / nh; camera.updateProjectionMatrix(); renderer.setSize(nw, nh); renderer.render(scene, camera); } }); // setSize limpia el lienzo: redibujar siempre al redimensionar
        ro.observe(el);
        apiRef.current.ro = ro;
      } catch (e: any) {
        if (!disposed) setError(`No se pudo cargar el 3D (${e?.message || 'error'}). Se muestra el retrato.`);
      }
    })();
    return () => { disposed = true; cancelAnimationFrame(raf); clearTimeout(idleTimer); apiRef.current.ro?.disconnect(); apiRef.current.cleanupDrag?.(); if (mountRef.current) mountRef.current.innerHTML = ''; };
  }, [use3d, model3d]);

  return (
    <div className="airi-3d viewerwrap">
      {!use3d || !loaded ? <img className={`airi-poster ${compact ? 'airi-compact-media' : ''}`} src="airi/poster.jpg" alt="Airi — asistente de MY_IA" /> : null}
      {use3d ? <div ref={mountRef} className={`airi-canvas ${loaded ? 'on' : ''} ${compact ? 'airi-compact-media' : ''}`} aria-hidden={!loaded} /> : null}
      {use3d && loaded && !compact ? (
        <div className="viewer-tools">
          <button type="button" className={`vtool ${autoRotate ? 'on' : ''}`} onClick={() => setAutoRotate((v) => !v)} title="Rotar automáticamente" aria-label="Rotar"><span className="vtool-ico">⟳</span><span>Rotar</span></button>
          <button type="button" className={`vtool ${moveMode ? 'on' : ''}`} onClick={() => setMoveMode((v) => !v)} title="Arrastra sobre el visor para mover" aria-label="Mover"><span className="vtool-ico">✥</span><span>Mover</span></button>
          <button type="button" className="vtool" onClick={() => apiRef.current.zoomBy?.(0.85)} title="Acercar (Restablecer vuelve a la vista inicial)" aria-label="Zoom"><span className="vtool-ico">⊕</span><span>Zoom</span></button>
          <button type="button" className="vtool" onClick={() => apiRef.current.zoomBy?.(1.18)} title="Alejar (encoger la vista)" aria-label="Encoger"><span className="vtool-ico">⊖</span><span>Encoger</span></button>
          <button type="button" className="vtool" onClick={() => apiRef.current.resetView?.()} title="Restablecer vista" aria-label="Restablecer"><span className="vtool-ico">↺</span><span>Restablecer</span></button>
          <button type="button" className={`vtool ${showBones ? 'on' : ''}`} onClick={() => setShowBones((v) => !v)} title="Mostrar u ocultar el esqueleto del modelo" aria-label="Mostrar esqueleto"><span className="vtool-ico">🦴</span><span>Huesos</span></button>
        </div>
      ) : null}
      {cube && !compact ? null : (
        <div className="airi-3d-bar">
          <span>{compact ? (loaded ? 'Airi 3D' : use3d ? 'Cargando…' : 'Airi') : loaded ? 'Airi 3D · rejilla/ejes · cuerpo entero' : use3d ? 'Cargando cuerpo 3D…' : 'Retrato de Airi'}</span>
          <button type="button" className="mini" onClick={() => { setUse3d((v) => !v); setLoaded(false); setError(''); }}>{use3d ? (compact ? 'Foto' : 'Ver retrato') : (compact ? 'Cuerpo 3D' : 'Cargar cuerpo 3D')}</button>
        </div>
      )}
      {error ? <div className="warn">{error}</div> : null}
    </div>
  );
}
