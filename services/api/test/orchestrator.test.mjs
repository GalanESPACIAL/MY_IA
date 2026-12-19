import test from 'node:test';
import assert from 'node:assert/strict';
import { planCollaboration } from '../src/orchestrator.mjs';

const models = [
  { id: 'gemma', name: 'Gemma', configured: false, enabled: false },
  { id: 'llm', name: 'Qwen', configured: true, enabled: true, providerLabel: 'Servidor local' },
  { id: 'image', name: 'FLUX', configured: true, enabled: true, providerLabel: 'fal.ai' },
  { id: 'video', name: 'LTX', configured: true, enabled: true, providerLabel: 'fal.ai' },
  { id: 'threeD', name: 'TRELLIS', configured: false, enabled: true },
  { id: 'hunyuan3d', name: 'Hunyuan', configured: false, enabled: true },
];

test('selects only relevant specialists for an image-to-3D request', () => {
  const plan = planCollaboration({ sessionKind: 'build', prompt: 'Convierte esta imagen en un cuerpo 3D', hasImages: true, modelStates: models, tools: { blender: true } });
  assert.equal(plan.coordinator.id, 'llm');
  assert.deepEqual(plan.specialists.map((s) => s.id), ['threeD', 'hunyuan3d']);
  assert.equal(plan.specialists.find((s) => s.id === 'threeD').status, 'needs-provider');
  assert.equal(plan.localTools[0].status, 'available');
  assert.match(plan.localTools[0].role, /no generación IA/);
  assert.match(plan.localTools[0].reason, /no genera personajes/);
});

test('routes Minecraft textures and behavior to distinct capabilities', () => {
  const plan = planCollaboration({ sessionKind: 'minecraft', prompt: 'Crea una textura y comportamiento para una criatura', modelStates: models });
  assert.deepEqual(plan.specialists.map((s) => s.id), ['llm', 'image', 'threeD', 'hunyuan3d']);
  assert.equal(plan.localTools[0].id, 'minecraft-bedrock');
});

test('does not select image/video/3D specialists for a greeting', () => {
  const plan = planCollaboration({ sessionKind: 'chat', prompt: 'Hola', modelStates: models });
  assert.equal(plan.coordinator.id, 'airi-local');
  assert.deepEqual(plan.specialists, []);
});

test('does not select Minecraft models for a greeting in that session', () => {
  const plan = planCollaboration({ sessionKind: 'minecraft', prompt: 'Hola', modelStates: models });
  assert.deepEqual(plan.specialists, []);
});

test('does not assign specialists to an unrelated long message', () => {
  const plan = planCollaboration({ sessionKind: 'chat', prompt: 'Quiero comentar una idea general sobre la organización de la semana y compartir un pensamiento que tuve ayer.', modelStates: models });
  assert.deepEqual(plan.specialists, []);
});

test('supports MICRA as a generic route without inventing a dedicated engine', () => {
  const plan = planCollaboration({ sessionKind: 'micra', prompt: 'Programa un personaje 3D', modelStates: models });
  assert.deepEqual(plan.specialists.map((s) => s.id), ['llm', 'threeD', 'hunyuan3d']);
  assert.equal(plan.localTools[0].status, 'available');
  assert.match(plan.localTools[0].reason, /no hay una herramienta MICRA específica/);
});
