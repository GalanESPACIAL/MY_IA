@echo off
title MY_IA - Inicio (Setup + Relay + Kokoro)
rem Raiz del proyecto derivada de la ubicacion de este .bat (Setup\..) - portable a cualquier PC.
set "ROOT=%~dp0.."
pushd "%ROOT%"
echo === MY_IA · Inicio en esta computadora ===
where node >nul 2>&1 || echo [AVISO] Node.js no encontrado en PATH: el backend local no podra arrancar.
where python >nul 2>&1 || echo [AVISO] Python no encontrado en PATH: el agente relay/Kokoro no podran arrancar.
if not exist ".env" echo [AVISO] Falta .env (copia .env.example a .env y rellena SUPABASE_URL + claves). El agente relay lo necesita para conectar con Supabase.
if exist "services\tts-kokoro\.venv\Scripts\python.exe" (
  echo [OK] Kokoro: venv detectado ^(se inicia si el agente lo necesita^).
) else (
  echo [AVISO] Kokoro no instalado todavia: ejecuta scripts\enable-kokoro.ps1 para la voz local de Airi.
)
echo Iniciando backend local de MY_IA...
start "MY_IA API" cmd /min /c "node services\api\src\server.mjs"
echo Iniciando agente relay (heartbeat + cola de inferencia)...
start "MY_IA Relay Agent" cmd /min /c "python services\my_ia_relay_agent.py"
timeout /t 3 /nobreak >nul
echo Abriendo panel web oficial de modelos...
start "" "https://galanespacial.github.io/MY_IA/Docs/My_IA_preview.html"
if exist "%LOCALAPPDATA%\Programs\MY_IA\MY_IA.exe" (
  echo Abriendo aplicacion de escritorio instalada...
  start "" "%LOCALAPPDATA%\Programs\MY_IA\MY_IA.exe"
) else (
  echo [INFO] La app de escritorio no esta instalada en %%LOCALAPPDATA%%: instalala con Setup\MY_IA_Setup.exe si quieres abrirla como programa.
)
echo.
echo MY_IA en marcha: deja abiertas las ventanas minimizadas (API y agente relay).
pause
