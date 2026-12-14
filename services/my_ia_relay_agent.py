"""MY_IA · Agente residente del Setup PC (Windows x64).

- Lee el .env de la instalación (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY) sin imprimir secretos.
- Latido cada 5 s a my_ia_setup_heartbeat (CPU, RAM, GPU detectada por nombre).
- Sincroniza is_active de my_ia_models -> services/api/data/settings.json (preferencias del backend).
- Cola my_ia_inference_jobs: valida huella de clave + modelo activo; Kokoro se ejecuta
  EN LOCAL (servicio Kokoro :8010 auto-arrancado si hace falta); el resto va al
  external_router (proveedores externos) SOLO si hay clave configurada.
- Sin Supabase configurado imprime qué falta y termina (con --once) o sigue en modo local.

Uso: python services\\my_ia_relay_agent.py [--once]
Solo stdlib (sin dependencias del sistema). No expone puertos nuevos a Internet:
todas las conexiones son salientes (HTTPS a Supabase) o loopback interno (Kokoro).
"""
import base64, hashlib, json, os, sys, time, urllib.request, urllib.error
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'services'))
try:
    from external_router.router import route_job
except Exception:
    route_job = None

PAGE_ID = {
    'gemma-4-e4b-it': 'gemma', 'qwen3-coder-next-gguf': 'llm', 'flux-1-schnell': 'image',
    'ltx-2-3-video': 'video', 'kokoro-82m': 'tts', 'trellis-2-4b': 'threeD',
}


def load_env():
    p = ROOT / '.env'
    env = dict(os.environ)
    if p.exists():
        for line in p.read_text(encoding='utf-8').splitlines():
            line = line.strip()
            if line and not line.startswith('#') and '=' in line:
                k, v = line.split('=', 1)
                env.setdefault(k.strip(), v.strip().strip('"').strip("'"))
    return env


def http_json(method, url, key, payload=None, timeout=30):
    data = json.dumps(payload).encode('utf-8') if payload is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    if key:
        req.add_header('apikey', key)
        req.add_header('Authorization', f'Bearer {key}')
    req.add_header('Content-Type', 'application/json')
    with urllib.request.urlopen(req, timeout=timeout) as r:
        body = r.read().decode('utf-8')
        return json.loads(body) if body else None


def gpu_name(cache={}):
    if 'name' in cache:
        return cache['name']
    try:
        import subprocess
        out = subprocess.run(['powershell.exe', '-NoProfile', '-Command',
                              "(Get-CimInstance Win32_VideoController | Select-Object -First 1 -ExpandProperty Name)"],
                             capture_output=True, text=True, timeout=20)
        cache['name'] = out.stdout.strip() or 'GPU no detectada'
    except Exception:
        cache['name'] = 'GPU no detectada'
    return cache['name']


def cpu_ram():
    # RAM vía GlobalMemoryStatusEx (ctypes, solo stdlib)
    ram = None
    try:
        import ctypes
        class STATUS(ctypes.Structure):
            _fields_ = [('dwLength', ctypes.c_ulong), ('dwMemoryLoad', ctypes.c_ulong),
                        ('ullTotalPhys', ctypes.c_ulonglong), ('ullAvailPhys', ctypes.c_ulonglong),
                        ('ullTotalPageFile', ctypes.c_ulonglong), ('ullAvailPageFile', ctypes.c_ulonglong),
                        ('ullTotalVirtual', ctypes.c_ulonglong), ('ullAvailVirtual', ctypes.c_ulonglong),
                        ('ullAvailExtendedVirtual', ctypes.c_ulonglong)]
        st = STATUS(); st.dwLength = ctypes.sizeof(STATUS)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(st)):
            ram = round(st.dwMemoryLoad / 100.0, 1)
    except Exception:
        pass
    return ram


def kokoro_ensure(env):
    """Asegura el servicio Kokoro local; devuelve su base o None."""
    base = env.get('KOKORO_URL', 'http://127.0.0.1:8010')
    try:
        with urllib.request.urlopen(base + '/health', timeout=3) as r:
            if r.status == 200:
                return base
    except Exception:
        pass
    py = ROOT / 'services' / 'tts-kokoro' / '.venv' / 'Scripts' / 'python.exe'
    svc = ROOT / 'services' / 'tts-kokoro'
    if not (py.exists() and svc.exists()):
        return None
    import subprocess
    subprocess.Popen([str(py), '-m', 'uvicorn', 'app:app', '--host', '127.0.0.1', '--port', '8010'],
                     cwd=str(svc), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                     creationflags=0x00000008)  # DETACHED_PROCESS
    for _ in range(30):
        time.sleep(1)
        try:
            with urllib.request.urlopen(base + '/health', timeout=3) as r:
                if r.status == 200:
                    return base
        except Exception:
            continue
    return None


def run_kokoro(payload, env):
    base = kokoro_ensure(env)
    if not base:
        raise RuntimeError('Kokoro local no disponible (venv/modelos en services/tts-kokoro). Ejecuta scripts/enable-kokoro.ps1.')
    text = payload.get('text') or payload.get('prompt') or ''
    if not text:
        raise RuntimeError('Kokoro requiere input_payload.text.')
    req = urllib.request.Request(base + '/tts', data=json.dumps(
        {'text': text, 'voice': payload.get('voice', 'ef_dora'), 'lang': payload.get('lang', 'es')}).encode('utf-8'), method='POST')
    req.add_header('Content-Type', 'application/json')
    with urllib.request.urlopen(req, timeout=600) as r:
        wav = r.read()
    return {'audio_wav_base64': base64.b64encode(wav).decode('ascii'), 'format': 'wav', 'chars': len(text)}


def sync_models_to_backend(rows):
    """Refleja is_active de Supabase en las preferencias del backend local."""
    settings_path = ROOT / 'services' / 'api' / 'data' / 'settings.json'
    try:
        settings = json.loads(settings_path.read_text(encoding='utf-8')) if settings_path.exists() else {}
    except Exception:
        settings = {}
    models = dict(settings.get('models') or {})
    for r in rows or []:
        page = PAGE_ID.get(r.get('model_id'))
        if page:
            models[page] = {**(models.get(page) or {}), 'enabled': bool(r.get('is_active'))}
            if r.get('api_key_sha256'):
                keys_path = ROOT / 'services' / 'api' / 'data' / 'keys.json'
                try:
                    keys = json.loads(keys_path.read_text(encoding='utf-8')) if keys_path.exists() else {}
                except Exception:
                    keys = {}
                keys[page] = {'hash': r['api_key_sha256'].lower(), 'prefix': 'registrada desde la web (huella)', 'updatedAt': r.get('updated_at')}
                keys_path.parent.mkdir(parents=True, exist_ok=True)
                keys_path.write_text(json.dumps(keys, indent=2), encoding='utf-8')
    settings['models'] = models
    settings_path.parent.mkdir(parents=True, exist_ok=True)
    settings_path.write_text(json.dumps(settings, indent=2), encoding='utf-8')


def main():
    once = '--once' in sys.argv
    env = load_env()
    url = (env.get('SUPABASE_URL') or '').rstrip('/')
    key = env.get('SUPABASE_SERVICE_ROLE_KEY') or ''
    if not url or not key:
        print('[MY_IA agente] Supabase sin configurar: faltan SUPABASE_URL y/o SUPABASE_SERVICE_ROLE_KEY en el .env de esta instalación')
        print('[MY_IA agente] Guía: aplica Docs/SUPABASE_SQL_LISTO_PARA_PEGAR.sql en el SQL Editor de tu proyecto MY-IA')
        print('               y copia la clave service_role en .env (nunca en el repo ni en la página pública).')
        if once:
            print('[MY_IA agente] --once: saliendo sin conectar (modo local intacto).')
            return 0
        print('[MY_IA agente] Esperando 60 s y reintentando… (Ctrl+C para salir)')
        for _ in range(12):
            time.sleep(5)
            return main()
    rest = f'{url}/rest/v1'
    gpu = gpu_name()
    print(f'[MY_IA agente] Conectando a Supabase ({url}) · GPU: {gpu}')
    last_cpu_t = time.process_time(); last_wall = time.time()
    while True:
        try:
            now_t = time.process_time(); now_w = time.time()
            cpu = round(max(0.0, (now_t - last_cpu_t) / max(now_w - last_wall, 0.001) * 100.0), 1) if last_wall else 0.0
            last_cpu_t, last_wall = now_t, now_w
            http_json('POST', f'{rest}/my_ia_setup_heartbeat?on_conflict=setup_id', key, {
                'setup_id': 'windows-x64-main', 'is_online': True, 'gpu_name': gpu,
                'cpu_load': cpu, 'ram_usage': cpu_ram(), 'last_seen_at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
            })
            models = http_json('GET', f'{rest}/my_ia_models?select=model_id,is_active,api_key_sha256,updated_at', key)
            if isinstance(models, list):
                sync_models_to_backend(models)
            by_id = {r['model_id']: r for r in (models or []) if isinstance(r, dict)}
            jobs = http_json('GET', f'{rest}/my_ia_inference_jobs?status=eq.pending&select=*&order=created_at.asc&limit=5', key)
            for job in (jobs or []):
                jid, mid = job.get('job_id'), job.get('model_id')
                row = by_id.get(mid)
                try:
                    if not row or not row.get('is_active'):
                        raise RuntimeError(f'Modelo desactivado en el panel: {mid}')
                    presented = (job.get('api_key_sha256') or '').lower()
                    registered = (row.get('api_key_sha256') or '').lower()
                    if registered and presented != registered:
                        raise RuntimeError('Clave API no válida para este modelo (SHA-256 no coincide).')
                    if registered and not presented:
                        raise RuntimeError('Falta la huella de la Clave API en la petición (api_key_sha256).')
                    http_json('PATCH', f'{rest}/my_ia_inference_jobs?job_id=eq.{jid}', key, {'status': 'processing'})
                    payload = job.get('input_payload') or {}
                    if mid == 'kokoro-82m':
                        out = run_kokoro(payload, env)
                    else:
                        if route_job is None:
                            raise RuntimeError('external_router no importable en este entorno.')
                        out = route_job(mid, payload)
                    http_json('PATCH', f'{rest}/my_ia_inference_jobs?job_id=eq.{jid}', key,
                              {'status': 'completed', 'output_payload': out})
                    print(f'[MY_IA agente] job {jid} ({mid}) COMPLETED')
                except Exception as e:
                    try:
                        http_json('PATCH', f'{rest}/my_ia_inference_jobs?job_id=eq.{jid}', key,
                                  {'status': 'error', 'output_payload': {'error': str(e)[:500]}})
                    except Exception:
                        pass
                    print(f'[MY_IA agente] job {jid} ({mid}) ERROR: {e}')
        except Exception as e:
            print(f'[MY_IA agente] aviso de conexión: {e}')
        if once:
            print('[MY_IA agente] --once: ciclo completado.')
            return 0
        time.sleep(5)


if __name__ == '__main__':
    raise SystemExit(main())
