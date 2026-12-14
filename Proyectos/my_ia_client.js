/**
 * MY_IA Client SDK (JavaScript) — para tus proyectos futuros.
 *
 * Uso:
 *   const { MyIAClient } = require('./my_ia_client.js'); // o globalThis.MyIAClient en navegador
 *   const client = new MyIAClient({
 *     supabaseUrl: 'https://<tu-proyecto>.supabase.co',
 *     anonKey: '<clave publishable de tu proyecto MY-IA>',
 *     apiKey: '<clave API copiada desde la página de modelos de MY_IA>',
 *   });
 *   const out = await client.run('kokoro-82m', { text: 'Hola', voice: 'ef_dora', lang: 'es' });
 *   // out = { audio_wav_base64, format:'wav', chars } | { image_url } | { video_url } | { model_url } | { text }
 *
 * Cómo funciona: calcula el SHA-256 de tu clave, encola un trabajo en
 * my_ia_inference_jobs (Supabase) y espera a que tu Setup PC (agente relay)
 * lo procese: Kokoro en local (CPU) o el motor externo configurado.
 * El modelo debe estar ACTIVADO en el panel; si no, el trabajo termina en error claro.
 */
async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

class MyIAClient {
  constructor({ supabaseUrl, anonKey, apiKey, timeoutMs = 300000, pollMs = 2000 } = {}) {
    if (!supabaseUrl || !anonKey || !apiKey) throw new Error('MyIAClient: faltan supabaseUrl, anonKey o apiKey');
    this.base = String(supabaseUrl).replace(/\/$/, '') + '/rest/v1';
    this.anonKey = anonKey;
    this.apiKey = apiKey;
    this.timeoutMs = timeoutMs; this.pollMs = pollMs;
  }
  headers(extra = {}) {
    return { apikey: this.anonKey, Authorization: 'Bearer ' + this.anonKey, 'Content-Type': 'application/json', ...extra };
  }
  async _sha() { if (!this._hash) this._hash = await sha256Hex(this.apiKey); return this._hash; }
  async assertActive(modelId) {
    const r = await fetch(`${this.base}/my_ia_models?model_id=eq.${encodeURIComponent(modelId)}&select=model_id,is_active`, { headers: this.headers() });
    if (!r.ok) throw new Error('MyIAClient: no se pudo leer el estado del modelo (' + r.status + ')');
    const rows = await r.json();
    if (!rows.length) throw new Error('MyIAClient: modelo desconocido ' + modelId);
    if (!rows[0].is_active) throw new Error('MyIAClient: el modelo está DESACTIVADO en el panel de MY_IA: ' + modelId);
  }
  async run(modelId, payload = {}) {
    await this.assertActive(modelId);
    const hash = await this._sha();
    const ins = await fetch(`${this.base}/my_ia_inference_jobs`, {
      method: 'POST', headers: this.headers({ Prefer: 'return=representation' }),
      body: JSON.stringify({ model_id: modelId, api_key_sha256: hash, input_payload: payload, status: 'pending' }),
    });
    if (!ins.ok) throw new Error('MyIAClient: no se pudo encolar el trabajo (' + ins.status + ') ' + (await ins.text()).slice(0, 200));
    const created = (await ins.json())[0];
    const jobId = created.job_id;
    const deadline = Date.now() + this.timeoutMs;
    while (Date.now() < deadline) {
      const r = await fetch(`${this.base}/my_ia_inference_jobs?job_id=eq.${jobId}&select=job_id,status,output_payload`, { headers: this.headers() });
      if (r.ok) {
        const rows = await r.json();
        const job = rows[0];
        if (job && job.status === 'completed') return job.output_payload;
        if (job && job.status === 'error') throw new Error('MyIAClient: el Setup devolvió error: ' + JSON.stringify(job.output_payload));
      }
      await new Promise((res) => setTimeout(res, this.pollMs));
    }
    throw new Error('MyIAClient: tiempo de espera agotado (¿está encendido tu Setup PC con el agente relay?).');
  }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { MyIAClient, sha256Hex };
if (typeof globalThis !== 'undefined') globalThis.MyIAClient = MyIAClient;
