export function parseGlbStats(buf) {
  try {
    if (!Buffer.isBuffer(buf) || buf.length < 20 || buf.toString('ascii', 0, 4) !== 'glTF' || buf.readUInt32LE(4) !== 2) return null;
    const declaredLength = buf.readUInt32LE(8);
    const jsonLength = buf.readUInt32LE(12);
    if (declaredLength > buf.length || 20 + jsonLength > declaredLength || buf.toString('ascii', 16, 20) !== 'JSON') return null;
    const gltf = JSON.parse(buf.toString('utf8', 20, 20 + jsonLength));
    const boneNames = [];
    for (const skin of gltf.skins || []) for (const jointIndex of (skin.joints || []).slice(0, 16)) {
      const name = gltf.nodes?.[jointIndex]?.name;
      if (name) boneNames.push(name);
    }
    let vertices = 0, triangles = 0;
    for (const mesh of gltf.meshes || []) for (const primitive of mesh.primitives || []) {
      const vertexCount = Number(gltf.accessors?.[primitive.attributes?.POSITION]?.count || 0);
      vertices += vertexCount;
      const indexCount = Number(gltf.accessors?.[primitive.indices]?.count || vertexCount);
      const mode = primitive.mode ?? 4;
      if (mode === 4) triangles += Math.floor(indexCount / 3);
      else if (mode === 5 || mode === 6) triangles += Math.max(0, indexCount - 2);
    }
    return {
      meshes: (gltf.meshes || []).length,
      vertices,
      triangles,
      materials: (gltf.materials || []).length,
      textures: (gltf.textures || []).length,
      skins: (gltf.skins || []).length,
      joints: (gltf.skins || []).reduce((count, skin) => count + (skin.joints || []).length, 0),
      animations: (gltf.animations || []).length,
      animationNames: (gltf.animations || []).map((animation) => animation.name || 'Animación'),
      images: (gltf.images || []).length,
      meshNames: (gltf.meshes || []).slice(0, 14).map((mesh) => mesh.name || 'Malla'),
      materialNames: (gltf.materials || []).slice(0, 10).map((material) => material.name || 'Material'),
      boneNames,
    };
  } catch {
    return null;
  }
}
