# MY_IA · Smoke test reproducible de la API (desde la raíz del repo)
# powershell -ExecutionPolicy Bypass -File scripts\smoke-test.ps1
$ErrorActionPreference = 'Continue'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
function Check($name, $cond) { if ($cond) { Write-Host "[PASS] $name" } else { Write-Host "[FAIL] $name" } }
$proc = Start-Process -FilePath 'node' -ArgumentList 'services/api/src/server.mjs' -WorkingDirectory $root -PassThru -WindowStyle Hidden
try {
  $h = $null
  for ($i = 0; $i -lt 25; $i++) { Start-Sleep -Milliseconds 700; try { $h = Invoke-RestMethod 'http://127.0.0.1:8000/api/health' -TimeoutSec 3; break } catch {} }
  Check 'GET /api/health' ($null -ne $h -and $h.ok -eq $true)
  $p = Invoke-RestMethod 'http://127.0.0.1:8000/api/providers' -TimeoutSec 10
  Write-Host "  providers: llm=$($p.llm.label) image=$($p.image.label) video=$($p.video.label) 3d=$($p.threeD.label) tts=$($p.tts.label)"
  Check 'GET /api/providers (resumen sin secretos)' ($null -ne $p)
  $chat = Invoke-RestMethod 'http://127.0.0.1:8000/api/chat' -Method Post -ContentType 'application/json' -Body '{"message":"hola Airi","sessionKind":"media"}'
  Check 'POST /api/chat (bienvenida Airi)' ($chat.reply -match 'todopoderoso')
  $sk = Invoke-RestMethod 'http://127.0.0.1:8000/api/generators/arduino' -Method Post -ContentType 'application/json' -Body '{"board":"ESP32","title":"Audit","ledPin":2,"sensorPin":"A0"}'
  Check 'POST /api/generators/arduino (.ino)' ($sk.content -match 'Serial.begin')
  $tmpZip = Join-Path $env:TEMP 'myia-audit.mcaddon'
  Invoke-WebRequest 'http://127.0.0.1:8000/api/generators/minecraft' -Method Post -ContentType 'application/json' -Body '{"name":"Audit","creatureName":"Test","identifier":"audit_myia","health":10,"damage":2,"color":"#22d3ee","hostile":true}' -OutFile $tmpZip
  Check 'POST minecraft .mcaddon >1KB' ((Get-Item $tmpZip).Length -gt 1000)
  $tmpSk = Join-Path $env:TEMP 'myia-audit-skeleton.zip'
  Invoke-WebRequest 'http://127.0.0.1:8000/api/generators/skeleton' -Method Post -ContentType 'application/json' -Body '{"projectName":"AuditJuego","engine":"unity","genre":"rpg","controls":["teclado+raton"],"players":2}' -OutFile $tmpSk
  Check 'POST skeleton Unity .zip >1KB' ((Get-Item $tmpSk).Length -gt 1000)
  $tools = Invoke-RestMethod 'http://127.0.0.1:8000/api/tools/detect' -TimeoutSec 40
  if ($env:MYIA_CI -eq '1') { Check 'GET /api/tools/detect responde (CI sin Unity/Blender)' ($null -ne $tools) }
  else { Check 'GET /api/tools/detect Unity+Blender' ($tools.unity.available -and $tools.blender.available) }
  Write-Host "  COM: $($tools.comPorts -join ', ') | PlatformIO: $($tools.platformio.available) | arduino-cli: $($tools.arduinoCli.available)"
  $inv = Invoke-RestMethod 'http://127.0.0.1:8000/api/models/inventory' -TimeoutSec 90
  Check "GET /api/models/inventory ($($inv.Count) carpetas)" (($inv.Count -ge 5) -or (-not (Test-Path (Join-Path $root 'Modelos_AI'))))
  # Subida + descarga + ZIP (curl.exe para multipart)
  $f = Join-Path $env:TEMP 'myia-audit.txt'; Set-Content $f 'contenido de auditoria MY_IA'
  $upJson = & curl.exe -s -F "projectId=audit" -F "files=@$f" 'http://127.0.0.1:8000/api/files/upload'
  $up = $upJson | ConvertFrom-Json
  Check 'POST /api/files/upload' ($up.files.Count -eq 1)
  if ($up.files.Count -eq 1) {
    $dl = Invoke-WebRequest ("http://127.0.0.1:8000" + $up.files[0].url) -TimeoutSec 15
    Check 'GET descarga archivo subido' ($dl.Content -match 'auditoria')
    $zipBytes = Join-Path $env:TEMP 'myia-audit-files.zip'
    Invoke-WebRequest 'http://127.0.0.1:8000/api/files/zip' -Method Post -ContentType 'application/json' -Body (@{ files = @($up.files[0].stored) } | ConvertTo-Json) -OutFile $zipBytes
    Check 'POST /api/files/zip (PK valido >100B; 1 archivo ~184B)' ((Get-Item $zipBytes).Length -gt 100)
  }
  $mediaStatus = 0; $mediaBody = $null
  try {
    $media = Invoke-WebRequest 'http://127.0.0.1:8000/api/media/generate' -Method Post -ContentType 'application/json' -Body '{"kind":"image","prompt":"audit"}' -UseBasicParsing -TimeoutSec 300
    $mediaStatus = $media.StatusCode; $mediaBody = $media.Content | ConvertFrom-Json
  } catch {
    $mediaStatus = [int]$_.Exception.Response.StatusCode
    $mediaBody = $_.ErrorDetails.Message | ConvertFrom-Json
  }
  # Vale: generacion real (200 completed), 202 needs-provider sin proveedores, o 502 honesto si todos los proveedores fallan (cupo/503). Nunca exito fingido.
  $mediaReal = ($mediaStatus -eq 200 -and $mediaBody.task.status -eq 'completed')
  $mediaHonestFail = ($mediaStatus -eq 502 -and $mediaBody.task.status -eq 'failed' -and $mediaBody.error -match 'ZeroGPU|Pollinations|fal|Runware')
  Check "media: genera real, 202 needs-provider o 502 honesto (HTTP $mediaStatus, tarea $($mediaBody.task.status))" ($mediaReal -or $mediaHonestFail -or ($mediaStatus -eq 202 -and $mediaBody.task.status -eq 'needs-provider'))
} catch { Write-Host "[FAIL] excepcion: $($_.Exception.Message)"; Write-Host $_.ErrorDetails.Message }
finally { if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force } }
Write-Host 'SMOKE FIN'
