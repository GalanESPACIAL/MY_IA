const normalize = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const MODEL_ROLES = {
  gemma: 'Razonamiento y revisión',
  llm: 'Programación y síntesis',
  image: 'Imágenes y texturas',
  video: 'Vídeo y animación visual',
  threeD: 'Reconstrucción 3D',
  hunyuan3d: 'Reconstrucción 3D especializada',
};

function isRelevant(sessionKind, text, hasImages, id) {
  const asksCode = /\b(codigo|programa|programar|script|funcion|logica|comportamiento|firmware|shader|plugin|addon)\b/.test(text);
  const asks3d = /\b(3d|tridimensional|malla|modelo|personaje|criatura|cuerpo|rig|rigging|huesos|esqueleto|animar|animacion|caminar|saludar)\b/.test(text);
  const asksImage = /\b(imagen|textura|texturas|material|materiales|skin|piel|icono|sprite|fondo|ilustracion|color)\b/.test(text);
  const asksVideo = /\b(video|clip|cinematica|fotogramas|animacion)\b/.test(text);
  const asksComplex = asksCode || asks3d || asksImage || asksVideo;

  if (id === 'gemma') return text.length > 80 && asksComplex;
  if (id === 'llm') {
    const asksMinecraft = /\b(minecraft|bedrock|mcpack|mcaddon|addon|criatura|textura|comportamiento)\b/.test(text);
    const asksApp = /\b(juego|videojuego|app|proyecto|unity|android)\b/.test(text);
    const asksElectrical = /\b(circuito|electrico|electrica|plano|voltaje|corriente|resistencia)\b/.test(text);
    const asksDevice = /\b(arduino|esp32|firmware|placa|puerto|driver)\b/.test(text);
    return asksCode
      || (sessionKind === 'minecraft' && asksMinecraft)
      || (sessionKind === 'app3d' && asksApp)
      || (sessionKind === 'electrical' && asksElectrical)
      || (sessionKind === 'inject' && asksDevice)
      || (sessionKind === 'micra' && (asks3d || asksImage || asksVideo));
  }
  if (id === 'threeD' || id === 'hunyuan3d') {
    return (sessionKind === 'build' && (hasImages || asks3d))
      || (['minecraft', 'micra', 'app3d'].includes(sessionKind) && asks3d);
  }
  if (id === 'image') {
    return (sessionKind === 'media' && !asksVideo)
      || (['minecraft', 'micra', 'app3d'].includes(sessionKind) && asksImage);
  }
  if (id === 'video') return asksVideo && ['media', 'micra', 'app3d', 'build', 'minecraft'].includes(sessionKind);
  return false;
}

export function planCollaboration({ sessionKind = 'chat', prompt = '', hasImages = false, modelStates = [], tools = {} } = {}) {
  const kind = String(sessionKind || 'chat').toLowerCase();
  const text = normalize(prompt);
  const byId = new Map(modelStates.map((state) => [state.id, state]));
  const specialists = [];
  const isGreeting = /^(hola|buenas|gracias|ok|hey)[.! ]*$/.test(text);

  const nemotron = byId.get('nemotron');
  const coordinator = !isGreeting && nemotron?.enabled
    ? { id: 'nemotron', name: nemotron.name, status: 'available', via: nemotron.configured ? 'api-externa' : 'reglas' }
    : !isGreeting && byId.get('gemma')?.configured && byId.get('gemma')?.enabled
    ? { id: 'gemma', name: byId.get('gemma').name, status: 'available' }
    : !isGreeting && byId.get('llm')?.configured && byId.get('llm')?.enabled
      ? { id: 'llm', name: byId.get('llm').name, status: 'available' }
      : { id: 'airi-local', name: 'Airi local', status: 'available' };

  for (const [id, role] of Object.entries(MODEL_ROLES)) {
    if (!isRelevant(kind, text, hasImages, id)) continue;
    const state = byId.get(id);
    if (!state) continue;
    const status = !state.enabled ? 'disabled' : state.configured ? 'available' : 'needs-provider';
    specialists.push({
      id,
      role,
      model: state.name,
      provider: state.providerLabel || null,
      status,
      reason: status === 'needs-provider'
        ? 'Modelo pertinente, pero no hay proveedor/runtime configurado en este Setup.'
        : status === 'disabled' ? 'Modelo pertinente, desactivado en el panel.' : 'Proveedor configurado en el Setup.',
    });
  }

  const localTools = [];
  const addTool = (id, role, available, reason) => localTools.push({
    id, role, status: available ? 'available' : 'needs-provider', reason,
  });
  if (kind === 'build' && (hasImages || /\b(3d|tridimensional|malla|modelo|personaje|cuerpo|rig|huesos|animacion)\b/.test(text))) {
    addTool('blender-local', 'Edición estructural y exportación Blender (no generación IA)', Boolean(tools.blender), tools.blender ? 'Blender detectado; procesa mallas existentes, no genera personajes.' : 'Blender no detectado en este equipo.');
  }
  if (kind === 'minecraft') {
    addTool('minecraft-bedrock', 'Generación y validación BP/RP', true, 'Generador Bedrock integrado.');
  }
  if (kind === 'app3d') addTool('project-builder', 'Esqueleto de proyecto', true, 'Generador de proyectos integrado.');
  if (kind === 'electrical') addTool('electrical-tools', 'Cálculo y validación eléctrica', true, 'Herramientas locales; los datos físicos no se inventan.');
  if (kind === 'inject') addTool('device-tools', 'Generación de firmware y detección local', true, 'El generador local está disponible; la carga a una placa siempre requiere confirmación explícita.');
  if (kind === 'media') addTool('media-editor', 'Edición y empaquetado multimedia', true, 'Editor local integrado.');
  if (kind === 'micra') addTool('micra-workspace', 'Taller general coordinado', true, 'Enrutamiento global por intención; no hay una herramienta MICRA específica registrada.');

  return {
    sessionKind: kind,
    coordinator,
    specialists,
    localTools,
    hasImages: Boolean(hasImages),
    note: 'Solo se ejecutan las rutas disponibles para esta petición; los modelos sin proveedor quedan identificados como pendientes.',
  };
}
