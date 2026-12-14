# Copia el cuerpo de Airi (108 MB, fuera de git) a la web para el build.
# El original en Cuerpo_Del_Chat_Airi\ NO se toca.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$dest = Join-Path $root 'apps\web\public\airi'
New-Item -ItemType Directory -Force -Path $dest | Out-Null
Copy-Item (Join-Path $root 'Cuerpo_Del_Chat_Airi\model.glb') (Join-Path $dest 'model.glb') -Force
Copy-Item (Join-Path $root 'Cuerpo_Del_Chat_Airi\jpeg.jpg') (Join-Path $dest 'poster.jpg') -Force
Write-Host "Airi lista en $dest"
