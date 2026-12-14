# MY_IA · Construir instalador real en D:\My_AI\Setup\MY_IA_Setup.exe
# Pasos: copiar Airi -> npm install (si falta) -> build web -> bundle API -> electron-builder NSIS
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
& (Join-Path $PSScriptRoot 'prepare-airi.ps1')
if (-not (Test-Path (Join-Path $root 'node_modules'))) { npm.cmd install }
npm.cmd run build:web
if ($LASTEXITCODE -ne 0) { throw "build web falló ($LASTEXITCODE)" }
Push-Location (Join-Path $root 'apps\desktop')
npm.cmd run build:installer
Pop-Location
$exe = Join-Path $root 'Setup\MY_IA_Setup.exe'
if (Test-Path $exe) { Write-Host "INSTALADOR OK: $exe ($([math]::Round((Get-Item $exe).Length/1MB,1)) MB)" } else { throw "No se generó $exe" }
