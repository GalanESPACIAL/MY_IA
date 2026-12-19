import test from 'node:test';
import assert from 'node:assert/strict';
import { isProceduralBuildGeneration, resolveBuild3DRoute } from '../src/build3d-policy.mjs';

test('procedural Blender generations are not accepted as image-reconstruction projects', () => {
  assert.equal(isProceduralBuildGeneration({
    sessionKind: 'build', provider: 'blender-local', params: { mode: 'generate' },
  }), true);
  assert.equal(isProceduralBuildGeneration({
    sessionKind: 'build', provider: 'blender-local', params: { mode: 'edit' },
  }), false);
  assert.equal(isProceduralBuildGeneration({
    sessionKind: 'build', provider: 'hunyuan3d', params: { mode: 'generate' },
  }), false);
});

test('automatic generation never substitutes procedural Blender for an AI model', () => {
  const route = resolveBuild3DRoute({ mode: 'generate', geometry: 'auto', hasImage: true, blenderAvailable: true });
  assert.equal(route.kind, 'unavailable');
  assert.match(route.reason, /runtime IA 3D local o propio/);
});

test('automatic selection does not spend on configured remote TRELLIS providers', () => {
  const route = resolveBuild3DRoute({ mode: 'generate', geometry: 'auto', hasImage: true, trellisProviderAvailable: true });
  assert.equal(route.kind, 'unavailable');
  assert.match(route.reason, /runtime IA 3D local o propio/);
});

test('text-only automatic generation reports the missing text-to-3D runtime', () => {
  const route = resolveBuild3DRoute({ mode: 'generate', geometry: 'auto', hasImage: false, blenderAvailable: true });
  assert.equal(route.kind, 'unavailable');
  assert.match(route.reason, /runtime IA 3D de texto/);
});

test('configured self-hosted inference is eligible for automatic selection', () => {
  assert.deepEqual(
    resolveBuild3DRoute({ mode: 'generate', geometry: 'auto', selfHostedRuntimeAvailable: true }),
    { kind: 'self-hosted' },
  );
});

test('configured self-hosted inference can receive text-only generation requests', () => {
  assert.deepEqual(
    resolveBuild3DRoute({ mode: 'generate', geometry: 'auto', hasImage: false, selfHostedRuntimeAvailable: true }),
    { kind: 'self-hosted' },
  );
});

test('TRELLIS requires both an explicit choice, an image, and a configured provider', () => {
  assert.equal(resolveBuild3DRoute({ geometry: 'trellis', hasImage: true, trellisProviderAvailable: true }).kind, 'trellis-remote');
  assert.match(resolveBuild3DRoute({ geometry: 'trellis', hasImage: false, trellisProviderAvailable: true }).reason, /requiere una imagen/);
  assert.match(resolveBuild3DRoute({ geometry: 'trellis', hasImage: true }).reason, /no tiene un proveedor configurado/);
});

test('Hunyuan external inference requires explicit selection and a reference image', () => {
  assert.equal(resolveBuild3DRoute({ geometry: 'hunyuan3d', hasImage: true }).kind, 'hunyuan-remote');
  assert.match(resolveBuild3DRoute({ geometry: 'hunyuan3d', hasImage: false }).reason, /necesita una imagen/);
});

test('Blender remains available for supported edits, not new character generation', () => {
  assert.equal(resolveBuild3DRoute({ mode: 'edit', geometry: 'auto', blenderAvailable: true }).kind, 'blender-edit');
  assert.match(resolveBuild3DRoute({ mode: 'generate', geometry: 'blender', blenderAvailable: true }).reason, /no se usa para inventar/);
});

test('remote reconstruction engines do not silently become local mesh editors', () => {
  const route = resolveBuild3DRoute({ mode: 'edit', geometry: 'trellis', hasImage: true, blenderAvailable: true });
  assert.equal(route.kind, 'unavailable');
  assert.match(route.reason, /no editan de forma localizada/);
});
