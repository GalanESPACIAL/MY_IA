import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createThreeDInferenceInput, imageMimeFromPath } from '../src/build3d-request.mjs';

const png = (name = 'referencia.png') => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]),
});

test('image-to-3D input keeps user instructions and every reference for a custom runtime', () => {
  const input = createThreeDInferenceInput({
    prompt: 'Reconstruye el robot blanco y azul.',
    references: [png(), png('vista-lateral.png')],
  });

  assert.equal(input.params.operation, 'image-to-3d');
  assert.equal(input.params.outputFormat, 'glb');
  assert.equal(input.params.referenceCount, 2);
  assert.equal(input.referenceImages.length, 2);
  assert.equal(input.imageUrl, input.referenceImages[0].dataUrl);
  assert.match(input.prompt, /Conserva silueta, proporciones/);
  assert.match(input.prompt, /Reconstruye el robot blanco y azul\./);
  assert.match(input.params.referencePolicy, /do not merge unrelated subjects/);
});

test('text-to-3D input works without an image and carries explicit operation metadata', () => {
  const input = createThreeDInferenceInput({ prompt: 'Inventa un robot explorador azul.' });

  assert.equal(input.params.operation, 'text-to-3d');
  assert.equal(input.imageUrl, '');
  assert.deepEqual(input.referenceImages, []);
  assert.match(input.prompt, /Diseña un objeto o personaje tridimensional nuevo/);
  assert.match(input.prompt, /Inventa un robot explorador azul\./);
});

test('reference paths and image payloads are bounded and validated', () => {
  assert.equal(imageMimeFromPath('personaje.JPEG'), 'image/jpeg');
  assert.throws(() => imageMimeFromPath('personaje.heic'), /PNG, JPG, WEBP o GIF/);
  assert.throws(() => createThreeDInferenceInput({ prompt: 'Crear', references: Array(5).fill(png()) }), /hasta 4/);
  assert.throws(() => createThreeDInferenceInput({ prompt: 'Crear', references: [{ ...png(), buffer: Buffer.from('not an image') }] }), /no coincide/);

  const oversized = Buffer.alloc(9 * 1024 * 1024 + 1);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(oversized);
  assert.throws(() => createThreeDInferenceInput({ prompt: 'Crear', references: [{ ...png(), buffer: oversized }] }), /9 MB/);
});

test('custom inference adapter forwards prompt and multiple reference images to its configured endpoint', async (t) => {
  let received;
  const mock = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      received = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ url: 'http://127.0.0.1/model.glb' }));
    });
  });
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
  const previousUrl = process.env.THREE_D_API_URL;
  process.env.THREE_D_API_URL = `http://127.0.0.1:${mock.address().port}`;
  t.after(async () => {
    if (previousUrl === undefined) delete process.env.THREE_D_API_URL;
    else process.env.THREE_D_API_URL = previousUrl;
    await new Promise((resolve) => mock.close(resolve));
  });

  const providers = await import(`../src/providers.mjs?mock=${Date.now()}`);
  const input = createThreeDInferenceInput({
    prompt: 'Haz un modelo fiel al robot de referencia.',
    references: [png(), png('vista-trasera.png')],
  });
  const result = await providers.generateThreeD(input, [{ name: 'custom', label: 'Motor de prueba local' }]);

  assert.equal(result.url, 'http://127.0.0.1/model.glb');
  assert.equal(result.provider, 'custom');
  assert.match(received.prompt, /Haz un modelo fiel al robot de referencia\./);
  assert.equal(received.params.operation, 'image-to-3d');
  assert.equal(received.referenceImages.length, 2);
  assert.equal(received.imageUrl, received.referenceImages[0].dataUrl);
});
