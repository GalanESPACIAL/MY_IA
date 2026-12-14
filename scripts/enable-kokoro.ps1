# MY_IA · Activar Kokoro-82M local (voz de Airi) con kokoro-onnx + Python 3.12 aislado (uv).
# NO toca tu Python 3.15 del sistema. Descarga: uv, CPython 3.12 (uv), kokoro-onnx, modelo int8 (~88 MB) + voces (~27 MB).
# Ejecutar: powershell -ExecutionPolicy Bypass -File D:\My_AI\scripts\enable-kokoro.ps1
$ErrorActionPreference = 'Stop'
$svc = 'D:\My_AI\services\tts-kokoro'
Set-Location $svc
Write-Host '1/5 Instalando uv (aislado, pip de usuario)…'
python -m pip install --user uv
$uv = $null
$pyScripts = (python -c "import sysconfig; print(sysconfig.get_path('scripts'))")
$cands = @(
  (Join-Path $env:APPDATA 'Python\Python315\Scripts\uv.exe'),
  (Join-Path $env:LOCALAPPDATA 'Python\pythoncore-3.15-64\Scripts\uv.exe')
)
if ($pyScripts) { $cands += (Join-Path $pyScripts 'uv.exe') }
foreach ($c in $cands) { if ($c -and (Test-Path $c)) { $uv = $c; break } }
if (-not $uv) { $cmd = Get-Command uv -ErrorAction SilentlyContinue; if ($cmd) { $uv = $cmd.Source } }
if (-not $uv) { throw 'uv no encontrado tras instalar. Revisa: python -m uv --version' }
Write-Host "uv: $uv"
Write-Host '2/5 Creando venv Python 3.12…'
& $uv venv --python 3.12 .venv
Write-Host '3/5 Instalando kokoro-onnx + servidor…'
& $uv pip install --python .venv\Scripts\python.exe kokoro-onnx soundfile fastapi "uvicorn[standard]"
Write-Host '4/5 Descargando modelo ONNX int8 + voces…'
New-Item -ItemType Directory -Force -Path 'models' | Out-Null
Invoke-WebRequest 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/kokoro-v1.0.int8.onnx' -OutFile 'models\kokoro-v1.0.int8.onnx'
Invoke-WebRequest 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/voices-v1.0.bin' -OutFile 'models\voices-v1.0.bin'
Write-Host '5/5 Listo. MY_IA auto-arrancará este servicio en :8010 en la primera frase (o pruébalo tú):'
Write-Host '   .\.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8010'
Write-Host '   curl -X POST http://127.0.0.1:8010/tts -H "Content-Type: application/json" -d "{\"text\":\"Hola, mi señor\",\"voice\":\"ef_dora\",\"lang\":\"es\"}" -o prueba.wav'
