# Copia el cuerpo de Airi (108 MB, fuera de git) a la web para el build.
# El original en Cuerpo_Del_Chat_Airi\ NO se toca.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$dest = Join-Path $root 'apps\web\public\airi'
New-Item -ItemType Directory -Force -Path $dest | Out-Null
$glbSrc = Join-Path $root 'Cuerpo_Del_Chat_Airi\model_ligero.glb'
if (-not (Test-Path $glbSrc)) { $glbSrc = Join-Path $root 'Cuerpo_Del_Chat_Airi\model.glb' }
Copy-Item $glbSrc (Join-Path $dest 'model.glb') -Force
Write-Host "GLB usado: $glbSrc ($([math]::Round((Get-Item $glbSrc).Length/1MB,1)) MB)"
Copy-Item (Join-Path $root 'Cuerpo_Del_Chat_Airi\jpeg.jpg') (Join-Path $dest 'poster.jpg') -Force
# Poster optimizado para arranque rápido: 480px/JPEG85 en vez de 2,15 MB (el original no se toca).
try {
  Add-Type -AssemblyName System.Drawing
  $src = Join-Path $dest 'poster.jpg'
  $img = [System.Drawing.Image]::FromFile($src)
  $w = 480; $h = [int]($img.Height * $w / $img.Width)
  $bmp = New-Object System.Drawing.Bitmap($w, $h)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.DrawImage($img, 0, 0, $w, $h)
  $enc = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1
  $ep = New-Object System.Drawing.Imaging.EncoderParameters(1)
  $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]85)
  $tmp = Join-Path $dest 'poster-opt.jpg'
  $bmp.Save($tmp, $enc, $ep)
  $g.Dispose(); $bmp.Dispose(); $img.Dispose()
  Move-Item $tmp $src -Force
  Write-Host "Poster optimizado: $([math]::Round((Get-Item $src).Length/1KB)) KB (antes 2253 KB)"
} catch { Write-Host "Aviso: no se pudo optimizar el poster ($($_.Exception.Message)); se usa el original." }
Write-Host "Airi lista en $dest"
