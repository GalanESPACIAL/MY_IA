# MY_IA · Desarrollo: API en :8000 + Web en :5173 (dos terminales quedan abiertas)
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
if (-not (Test-Path (Join-Path $root 'node_modules'))) { npm.cmd install }
Start-Process powershell -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-Command',"Set-Location '$root'; npm.cmd run dev:api" -WindowStyle Normal
Start-Process powershell -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-Command',"Set-Location '$root'; npm.cmd run dev:web" -WindowStyle Normal
Write-Host 'MY_IA dev iniciado: API y Web en local (si Vite falla por esbuild, la build la sirve la propia API al abrir la app de escritorio)'
