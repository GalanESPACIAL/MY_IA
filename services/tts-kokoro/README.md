# MY_IA · Voz Kokoro (Airi)

Sirve `POST /tts {text, voice, lang}` → `audio/wav` en `http://127.0.0.1:8010`, tal como espera `services/api`.

```powershell
py -3.12 -m venv .venv   # requiere tener Python 3.12; el Python actual es 3.15 (incompatible con torch)
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app:app --host 127.0.0.1 --port 8010
```

Voces locales disponibles en `Modelos_AI\hexgradKokoro-82M\voices`: femeninas ES `ef_dora`; EN `af_heart`, `af_bella`, `af_sarah`, `af_nicole`… Por defecto Airi usa `ef_dora`.

**Estado real:** no instalado todavía (requiere tu autorización para crear el venv/descargar dependencias). Mientras tanto la web usa voz femenina del navegador y lo etiqueta. No se ha fingido ninguna voz IA.
