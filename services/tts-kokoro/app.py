"""MY_IA · Voz de Airi con Kokoro-82M (local, CPU) vía kokoro-onnx.

Requiere el venv de `scripts/enable-kokoro.ps1` (Python 3.12 + kokoro-onnx + models/*.onnx).
MY_IA (services/api) auto-arranca este servicio en 127.0.0.1:8010 en la primera frase.
Si kokoro-onnx no está disponible, /tts devuelve 503 y la web usa voz del navegador.
"""
import io, os
from fastapi import FastAPI
from fastapi.responses import Response
from pydantic import BaseModel

app = FastAPI(title="MY_IA Kokoro TTS (ONNX)")
_engine = None
_engine_error = ""

def get_engine():
    global _engine, _engine_error
    if _engine is not None:
        return _engine
    try:
        from kokoro_onnx import Kokoro  # type: ignore
        here = os.path.dirname(os.path.abspath(__file__))
        models = os.path.join(here, "models")
        onnx = os.path.join(models, os.environ.get("KOKORO_MODEL_FILE", "kokoro-v1.0.int8.onnx"))
        voices = os.path.join(models, "voices-v1.0.bin")
        if not os.path.exists(onnx):
            # cualquier .onnx presente en models/
            cands = [f for f in os.listdir(models) if f.endswith(".onnx")] if os.path.isdir(models) else []
            if not cands:
                raise FileNotFoundError(f"Sin modelo ONNX en {models} (ejecuta scripts/enable-kokoro.ps1)")
            onnx = os.path.join(models, cands[0])
        _engine = Kokoro(onnx, voices)
        return _engine
    except Exception as e:  # pragma: no cover
        _engine_error = str(e)
        return None

class TTSRequest(BaseModel):
    text: str
    voice: str = "ef_dora"
    lang: str = "es"

@app.get("/health")
def health():
    eng = get_engine()
    return {"ok": eng is not None, "engine": "kokoro-onnx", "error": _engine_error or None}

@app.post("/tts")
def tts(req: TTSRequest):
    import soundfile as sf
    eng = get_engine()
    if eng is None:
        return Response(status_code=503, content=_engine_error.encode())
    lang = req.lang or ("es" if req.voice.startswith("e") else "en-us")
    samples, rate = eng.create(req.text, voice=req.voice, speed=1.0, lang=lang)
    buf = io.BytesIO()
    sf.write(buf, samples, rate, format="WAV")
    return Response(content=buf.getvalue(), media_type="audio/wav")
