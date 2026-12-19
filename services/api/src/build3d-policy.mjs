const unavailable = (reason) => ({ kind: 'unavailable', reason });

export function isProceduralBuildGeneration(task) {
  const engine = String(task?.result?.engine || task?.result?.providerLabel || '');
  return task?.sessionKind === 'build'
    && task?.params?.mode === 'generate'
    && (task?.provider === 'blender-local' || /Blender local \(geometría procedural\)/i.test(engine));
}

export function resolveBuild3DRoute({
  mode = 'generate',
  geometry = 'auto',
  hasImage = false,
  selfHostedRuntimeAvailable = false,
  trellisProviderAvailable = false,
  blenderAvailable = false,
} = {}) {
  if (mode === 'edit') {
    if (geometry === 'hunyuan3d' || geometry === 'trellis') {
      return unavailable('Los motores 3D seleccionados generan desde una referencia, pero no editan de forma localizada esta malla. Elige Blender local para una edición estructural compatible.');
    }
    return blenderAvailable
      ? { kind: 'blender-edit' }
      : unavailable('Blender local no está disponible para editar o exportar este modelo.');
  }

  if (geometry === 'hunyuan3d') {
    return hasImage
      ? { kind: 'hunyuan-remote' }
      : unavailable('Hunyuan3D remoto necesita una imagen y la envía al Space externo de Tencent.');
  }

  if (geometry === 'trellis') {
    if (!hasImage) return unavailable('TRELLIS.2 requiere una imagen de referencia; la generación desde texto no está conectada.');
    return trellisProviderAvailable
      ? { kind: 'trellis-remote' }
      : unavailable('TRELLIS.2 no tiene un proveedor configurado. No se llamó a servicios externos ni se generó una figura de reemplazo.');
  }

  if (geometry === 'blender') {
    return unavailable('Blender local sirve para editar y exportar mallas existentes; no se usa para inventar personajes 3D.');
  }

  if (selfHostedRuntimeAvailable) return { kind: 'self-hosted' };
  return unavailable(hasImage
    ? 'No hay un runtime IA 3D local o propio disponible. Los pesos descargados no se ejecutan sin su runtime y hardware compatibles; Blender no se usará como sustituto procedural.'
    : 'No hay un runtime IA 3D de texto disponible. TRELLIS.2 requiere imagen; Hunyuan local no tiene su runtime instalado. Blender no se usará como generador procedural.');
}
