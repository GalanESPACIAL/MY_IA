import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { MyIAClient } = require('../../../Proyectos/my_ia_client.js');

test('requires a Supabase user session and never uses the publishable key as the bearer token', () => {
  assert.throws(
    () => new MyIAClient({ supabaseUrl: 'https://example.supabase.co', anonKey: 'publishable', apiKey: 'model-key' }),
    /accessToken/,
  );
  const client = new MyIAClient({
    supabaseUrl: 'https://example.supabase.co',
    anonKey: 'publishable',
    accessToken: 'user-session-token',
    apiKey: 'model-key',
  });
  assert.equal(client.headers().apikey, 'publishable');
  assert.equal(client.headers().Authorization, 'Bearer user-session-token');
});
