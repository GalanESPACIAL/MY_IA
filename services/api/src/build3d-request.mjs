const MAX_REFERENCES = 4;
export const MAX_THREE_D_REFERENCE_BYTES = 9 * 1024 * 1024;
const MIME_BY_EXTENSION = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

export function imageMimeFromPath(filePath) {
  const extension = String(filePath).slice(String(filePath).lastIndexOf('.')).toLowerCase();
  const mimeType = MIME_BY_EXTENSION[extension];
  if (!mimeType) throw new Error('Formato de referencia no compatible. Usa PNG, JPG, WEBP o GIF.');
  return mimeType;
}

function hasExpectedSignature(buffer, mimeType) {
  if (mimeType === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (mimeType === 'image/jpeg') return buffer.length >= 3 && buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255;
  if (mimeType === 'image/webp') return buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
  if (mimeType === 'image/gif') return ['GIF87a', 'GIF89a'].includes(buffer.toString('ascii', 0, 6));
  return false;
}

function reconstructionGuidance(referenceCount) {
  const referenceInstruction = referenceCount
    ? 'Reconstruye en 3D el sujeto de la referencia. Conserva silueta, proporciones, rasgos, vestuario, accesorios, paleta, materiales y estilo visual. Completa solo las superficies ocultas de manera coherente. Si hay varias referencias del mismo sujeto, úsalas como vistas; si muestran sujetos distintos, toma la primera como objetivo y no mezcles sus identidades.'
    : 'Diseña un objeto o personaje tridimensional nuevo siguiendo la instrucción del usuario; no generes una imagen plana como sustituto de la malla.';
  return `${referenceInstruction} Devuelve geometría 3D real en GLB y materiales/texturas si el motor los produce. No afirmes que existe rig, animación o similitud visual verificada si no se ha generado y comprobado.`;
}

export function createThreeDInferenceInput({ prompt, references = [] } = {}) {
  const userPrompt = String(prompt || '').trim();
  if (!userPrompt) throw new Error('La instrucción 3D está vacía.');
  if (!Array.isArray(references) || references.length > MAX_REFERENCES) {
    throw new Error(`Se admiten hasta ${MAX_REFERENCES} referencias por generación.`);
  }

  const encodedReferences = references.map((reference) => {
    const mimeType = String(reference?.mimeType || '').toLowerCase();
    const buffer = reference?.buffer;
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new Error('Una referencia de imagen está vacía o no es válida.');
    if (!Object.values(MIME_BY_EXTENSION).includes(mimeType)) throw new Error('Formato de referencia no compatible. Usa PNG, JPG, WEBP o GIF.');
    if (buffer.length > MAX_THREE_D_REFERENCE_BYTES) throw new Error('Cada imagen de referencia debe pesar 9 MB o menos.');
    if (!hasExpectedSignature(buffer, mimeType)) throw new Error('El contenido de una referencia no coincide con su formato de imagen.');
    return {
      name: String(reference.name || 'referencia').slice(0, 160),
      mimeType,
      dataUrl: `data:${mimeType};base64,${buffer.toString('base64')}`,
    };
  });
  const guidance = reconstructionGuidance(encodedReferences.length);
  const operation = encodedReferences.length ? 'image-to-3d' : 'text-to-3d';
  const referencePolicy = encodedReferences.length > 1
    ? 'multi-reference; first is primary; do not merge unrelated subjects'
    : encodedReferences.length === 1 ? 'single-reference' : 'none';

  return {
    prompt: `${guidance}\n\nInstrucción del usuario (prioritaria):\n${userPrompt}`,
    imageUrl: encodedReferences[0]?.dataUrl || '',
    referenceImages: encodedReferences,
    params: {
      operation,
      outputFormat: 'glb',
      referenceCount: encodedReferences.length,
      referencePolicy,
      guidance,
    },
  };
}
