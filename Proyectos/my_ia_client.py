"""MY_IA Client SDK (Python, solo stdlib) — para tus proyectos futuros.

Uso:
    from my_ia_client import MyIAClient
    client = MyIAClient(
        supabase_url="https://<tu-proyecto>.supabase.co",
        anon_key="<clave publishable de tu proyecto MY-IA>",
        api_key="<clave API copiada desde la página de modelos de MY_IA>",
    )
    out = client.run("kokoro-82m", {"text": "Hola", "voice": "ef_dora", "lang": "es"})
    # out = {"audio_wav_base64": ..., "format": "wav"} | {"image_url": ...} | {"video_url": ...} | ...

Encola un trabajo en my_ia_inference_jobs (Supabase) con la huella SHA-256 de
tu clave y espera a que tu Setup PC lo procese (Kokoro en local o el motor
externo configurado). El modelo debe estar ACTIVADO en el panel.
"""
import hashlib, json, time, urllib.request, urllib.error


def sha256_hex(text: str) -> str:
    return hashlib.sha256(str(text).encode('utf-8')).hexdigest()


class MyIAClient:
    def __init__(self, supabase_url: str, anon_key: str, api_key: str, timeout_s: float = 300, poll_s: float = 2.0):
        if not supabase_url or not anon_key or not api_key:
            raise ValueError('MyIAClient: faltan supabase_url, anon_key o api_key')
        self.base = supabase_url.rstrip('/') + '/rest/v1'
        self.anon_key = anon_key
        self.api_key = api_key
        self._hash = None
        self.timeout_s = timeout_s
        self.poll_s = poll_s

    def _headers(self, extra=None):
        h = {'apikey': self.anon_key, 'Authorization': f'Bearer {self.anon_key}', 'Content-Type': 'application/json'}
        h.update(extra or {})
        return h

    def _req(self, method, url, payload=None, extra_headers=None, timeout=60):
        data = json.dumps(payload).encode('utf-8') if payload is not None else None
        req = urllib.request.Request(url, data=data, method=method)
        for k, v in self._headers(extra_headers).items():
            req.add_header(k, v)
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = r.read().decode('utf-8')
            return json.loads(body) if body else None

    def _sha(self):
        if not self._hash:
            self._hash = sha256_hex(self.api_key)
        return self._hash

    def assert_active(self, model_id: str):
        rows = self._req('GET', f"{self.base}/my_ia_models?model_id=eq.{model_id}&select=model_id,is_active")
        if not rows:
            raise RuntimeError(f'MyIAClient: modelo desconocido {model_id}')
        if not rows[0].get('is_active'):
            raise RuntimeError(f'MyIAClient: el modelo está DESACTIVADO en el panel de MY_IA: {model_id}')

    def run(self, model_id: str, payload: dict | None = None):
        self.assert_active(model_id)
        created = self._req('POST', f'{self.base}/my_ia_inference_jobs',
                            {'model_id': model_id, 'api_key_sha256': self._sha(),
                             'input_payload': payload or {}, 'status': 'pending'},
                            {'Prefer': 'return=representation'})
        job_id = created[0]['job_id']
        deadline = time.time() + self.timeout_s
        while time.time() < deadline:
            rows = self._req('GET', f'{self.base}/my_ia_inference_jobs?job_id=eq.{job_id}&select=job_id,status,output_payload')
            if rows:
                job = rows[0]
                if job.get('status') == 'completed':
                    return job.get('output_payload')
                if job.get('status') == 'error':
                    raise RuntimeError(f"MyIAClient: el Setup devolvió error: {job.get('output_payload')}")
            time.sleep(self.poll_s)
        raise TimeoutError('MyIAClient: tiempo de espera agotado (¿está encendido tu Setup PC con el agente relay?).')
