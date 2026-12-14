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
# En este PC los binarios locales de electron-builder/app-builder-bin desaparecen
# de node_modules (ver Docs/07): se usa la copia en caché de npx, que sí sobrevive.
foreach ($d in @('..\..\node_modules\electron-builder', '..\..\node_modules\app-builder-bin')) {
  if (Test-Path $d) { Remove-Item $d -Recurse -Force -ErrorAction SilentlyContinue }
}
npm.cmd run build:api
if ($LASTEXITCODE -ne 0) { throw "bundle API falló ($LASTEXITCODE)" }
npm.cmd exec --yes --package electron-builder@25.1.8 -- electron-builder --win nsis --x64
Pop-Location
$exe = Join-Path $root 'Setup\MY_IA_Setup.exe'
if (Test-Path $exe) { Write-Host "INSTALADOR OK: $exe ($([math]::Round((Get-Item $exe).Length/1MB,1)) MB)" } else { throw "No se generó $exe" }
