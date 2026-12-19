import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const migration = fs.readFileSync(new URL('../../../supabase/migrations/0004_private_model_jobs.sql', import.meta.url), 'utf8');

test('Supabase model configuration is admin-only and inference jobs are user-owned', () => {
  assert.match(migration, /revoke all on table public\.my_ia_inference_jobs from public, anon, authenticated/i);
  assert.match(migration, /create policy "myia jobs owner insert"[\s\S]*owner_id = auth\.uid\(\) and status = 'pending'/i);
  assert.match(migration, /create policy "myia jobs owner read"[\s\S]*owner_id = auth\.uid\(\)/i);
  assert.match(migration, /create policy "myia models authenticated read"[\s\S]*public\.myia_is_admin\(\)/i);
  assert.match(migration, /create policy "myia heartbeat authenticated read"[\s\S]*public\.myia_is_admin\(\)/i);
  assert.match(migration, /alter publication supabase_realtime drop table public\.my_ia_models/i);
  assert.match(migration, /grant select \(model_id, display_name, category, is_active, execution_mode, has_api_key, status_text, updated_at\)/i);
  assert.doesNotMatch(migration, /grant select \([^)]*api_key_sha256/i);
  assert.match(migration, /with check \(realtime\.topic\(\) = 'myia-control' and public\.myia_is_admin\(\)\)/i);
  assert.match(migration, /if not public\.myia_is_admin\(\) then raise exception/i);
});
