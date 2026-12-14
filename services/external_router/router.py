"""MY_IA · Enrutador de motores externos (modelos pesados).

Se usa cuando el modelo está ACTIVADO en el panel/Supabase pero no puede
ejecutarse en esta PC (GT 730). Lee endpoints/claves SOLO del entorno (.env
cargado por el agente) y devuelve el resultado del proveedor (URL/base64).
Si falta configuración, lanza RuntimeError con el motivo exacto: nunca
simula un resultado.
"""
import json
import os
import time
import urllib.request
import urllib.error


def _post_json(url, payload, headers=None, timeout=300):
    data = json.dumps(payload).encode('utf-8')
    req = urllib.request.Request(url, data=data, method='POST')
    req.add_header('Content-Type', 'application/json')
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode('utf-8'))


def _fal(model, key, payload, timeout=600):
    return _post_json(f'https://fal.run/{model}', payload, {'Authorization': f'Key {key}'}, timeout)


def _openai_chat(base, key, model, payload):
    prompt = payload.get('prompt') or payload.get('text') or ''
    messages = payload.get('messages') or [{'role': 'user', 'content': prompt}]
    j = _post_json(f'{base.rstrip("/")}/chat/completions',
                   {'model': model, 'messages': messages},
                   {'Authorization': f'Bearer {key}'} if key else {})
    return {'text': j['choices'][0]['message']['content'], 'provider_model': model}


def route_job(model_id, payload):
    """Ejecuta un trabajo externo. Devuelve dict de salida o levanta RuntimeError claro."""
    env = os.environ
    payload = payload or {}
    if model_id in ('qwen3-coder-next-gguf', 'gemma-4-e4b-it'):
        if env.get('LLM_BASE_URL'):
            model = env.get('GEMMA_LLM_MODEL') if model_id.startswith('gemma') else env.get('LLM_MODEL', 'Qwen3-Coder-Next')
            if model_id.startswith('gemma') and not model:
                raise RuntimeError('Gemma requiere GEMMA_LLM_MODEL o un LLM_BASE_URL propio configurado.')
            return _openai_chat(env['LLM_BASE_URL'], env.get('LLM_API_KEY', ''), model, payload)
        if env.get('OPENROUTER_API_KEY'):
            model = (env.get('GEMMA_LLM_MODEL') or 'google/gemma-4-e4b-it') if model_id.startswith('gemma') \
                else (env.get('OPENROUTER_LLM_MODEL') or 'qwen/qwen3-coder-next')
            return _openai_chat('https://openrouter.ai/api/v1', env['OPENROUTER_API_KEY'], model, payload)
        if env.get('DEEPINFRA_API_KEY') and not model_id.startswith('gemma'):
            return _openai_chat('https://api.deepinfra.com/v1/openai', env['DEEPINFRA_API_KEY'],
                                env.get('DEEPINFRA_LLM_MODEL', 'Qwen/Qwen3-Coder-Next'), payload)
        raise RuntimeError('Proveedor LLM no configurado: falta OPENROUTER_API_KEY, DEEPINFRA_API_KEY o LLM_BASE_URL en .env (modelo desactivado de facto).')

    if model_id == 'flux-1-schnell':
        prompt = payload.get('prompt') or payload.get('text') or ''
        if not prompt:
            raise RuntimeError('FLUX requiere input_payload.prompt.')
        if env.get('FAL_KEY'):
            j = _fal(env.get('FAL_IMAGE_MODEL', 'fal-ai/flux/schnell'), env['FAL_KEY'], {'prompt': prompt, 'num_images': 1})
            return {'image_url': j['images'][0]['url']}
        if env.get('DEEPINFRA_API_KEY'):
            j = _post_json('https://api.deepinfra.com/v1/inference/black-forest-labs/FLUX-1-schnell',
                           {'prompt': prompt}, {'Authorization': f"Bearer {env['DEEPINFRA_API_KEY']}"})
            first = (j.get('images') or [None])[0]
            return {'image_url': first} if isinstance(first, str) and first.startswith('http') else {'image_base64': first}
        if env.get('REPLICATE_API_TOKEN'):
            j = _post_json('https://api.replicate.com/v1/models/black-forest-labs/flux-schnell/predictions',
                           {'input': {'prompt': prompt, 'output_format': 'png'}},
                           {'Authorization': f"Bearer {env['REPLICATE_API_TOKEN']}", 'Prefer': 'wait'})
            out = j.get('output')
            return {'image_url': out[0] if isinstance(out, list) else out}
        raise RuntimeError('Proveedor de imagen no configurado: falta FAL_KEY, DEEPINFRA_API_KEY o REPLICATE_API_TOKEN en .env.')

    if model_id == 'ltx-2-3-video':
        prompt = payload.get('prompt') or payload.get('text') or ''
        if not prompt:
            raise RuntimeError('LTX requiere input_payload.prompt.')
        secs = str(payload.get('durationSeconds') or payload.get('duration') or 6)
        if secs not in ('6', '8', '10'):
            secs = '6' if int(float(secs)) <= 6 else ('8' if int(float(secs)) <= 8 else '10')
        if env.get('FAL_KEY'):
            j = _fal(env.get('FAL_VIDEO_MODEL', 'fal-ai/ltx-2.3/text-to-video'), env['FAL_KEY'],
                     {'prompt': prompt, 'duration': secs, 'resolution': '1080p', 'generate_audio': True})
            return {'video_url': j['video']['url']}
        if env.get('REPLICATE_API_TOKEN'):
            j = _post_json('https://api.replicate.com/v1/models/lightricks/ltx-2-fast/predictions',
                           {'input': {'prompt': prompt, 'duration': int(secs), 'resolution': '1080p', 'generate_audio': True}},
                           {'Authorization': f"Bearer {env['REPLICATE_API_TOKEN']}", 'Prefer': 'wait'})
            out = j.get('output')
            return {'video_url': out[0] if isinstance(out, list) else out}
        raise RuntimeError('Proveedor de vídeo no configurado: falta FAL_KEY o REPLICATE_API_TOKEN en .env.')

    if model_id == 'trellis-2-4b':
        image_url = payload.get('image_url') or payload.get('imageUrl')
        if not image_url:
            raise RuntimeError('TRELLIS.2 es imagen→3D: falta input_payload.image_url (URL pública).')
        if env.get('FAL_KEY'):
            j = _fal('fal-ai/trellis-2', env['FAL_KEY'], {'image_url': image_url, 'resolution': '1024', 'remesh': True})
            return {'model_url': j['model_glb']['url']}
        if env.get('RUNWARE_API_KEY'):
            import uuid as _uuid
            j = _post_json('https://api.runware.ai/v1',
                           [{'taskType': '3dInference', 'taskUUID': str(_uuid.uuid4()), 'model': 'microsoft:trellis-2@4b',
                             'settings': {'resolution': 1024, 'textureSize': 2048, 'remesh': True},
                             'inputs': {'image': image_url}, 'outputType': 'URL', 'outputFormat': 'GLB'}],
                           {'Authorization': f"Bearer {env['RUNWARE_API_KEY']}"}, timeout=600)
            return {'model_url': j['data'][0]['outputs']['files'][0]['url']}
        raise RuntimeError('Proveedor 3D no configurado: falta FAL_KEY o RUNWARE_API_KEY en .env.')

    raise RuntimeError(f'Modelo desconocido para el enrutador externo: {model_id}')
