import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGlbStats } from '../src/glb-stats.mjs';

function glbFixture(gltf) {
  let json = Buffer.from(JSON.stringify(gltf));
  const padding = (4 - (json.length % 4)) % 4;
  if (padding) json = Buffer.concat([json, Buffer.alloc(padding, 0x20)]);
  const buffer = Buffer.alloc(20 + json.length);
  buffer.write('glTF', 0, 'ascii');
  buffer.writeUInt32LE(2, 4);
  buffer.writeUInt32LE(buffer.length, 8);
  buffer.writeUInt32LE(json.length, 12);
  buffer.write('JSON', 16, 'ascii');
  json.copy(buffer, 20);
  return buffer;
}

test('reports actual vertices, triangles, materials, texture and rig counts in a GLB', () => {
  const stats = parseGlbStats(glbFixture({
    accessors: [{ count: 4 }, { count: 6 }],
    meshes: [{ name: 'Body', primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    materials: [{ name: 'Skin' }],
    textures: [{}],
    images: [{}],
    nodes: [{ name: 'hips' }],
    skins: [{ joints: [0] }],
    animations: [{ name: 'Walk' }],
  }));
  assert.equal(stats.vertices, 4);
  assert.equal(stats.triangles, 2);
  assert.equal(stats.materials, 1);
  assert.equal(stats.textures, 1);
  assert.equal(stats.joints, 1);
  assert.deepEqual(stats.animationNames, ['Walk']);
});

test('counts non-indexed triangles and triangle strips', () => {
  const stats = parseGlbStats(glbFixture({
    accessors: [{ count: 6 }, { count: 5 }],
    meshes: [{ primitives: [
      { attributes: { POSITION: 0 } },
      { attributes: { POSITION: 1 }, mode: 5 },
    ] }],
  }));
  assert.equal(stats.vertices, 11);
  assert.equal(stats.triangles, 5);
});

test('rejects invalid or geometry-empty GLBs for caller-side validation', () => {
  assert.equal(parseGlbStats(Buffer.from('not a GLB')), null);
  const stats = parseGlbStats(glbFixture({ meshes: [{ primitives: [] }] }));
  assert.equal(stats.meshes, 1);
  assert.equal(stats.vertices, 0);
  assert.equal(stats.triangles, 0);
});
