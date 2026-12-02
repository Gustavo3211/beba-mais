@echo off
setlocal
title BEBA+ - Launcher (Backend + Frontend)

set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"
set "BACKEND_DIR=%ROOT_DIR%\backend"

where node >nul 2>&1
if errorlevel 1 (
  echo [ERRO] Node.js nao encontrado no PATH. Instale o Node.js 20+ e tente novamente.
  pause
  exit /b 1
)

if not exist "%BACKEND_DIR%\package.json" (
  echo [ERRO] Pasta backend nao encontrada em "%BACKEND_DIR%".
  pause
  exit /b 1
)

if not exist "%BACKEND_DIR%\.env" (
  if exist "%BACKEND_DIR%\.env.example" (
    echo [Backend] Criando arquivo .env a partir de .env.example...
    copy /Y "%BACKEND_DIR%\.env.example" "%BACKEND_DIR%\.env" >nul
  )
)

if not exist "%BACKEND_DIR%\node_modules" (
  echo [Backend] Instalando dependencias...
  pushd "%BACKEND_DIR%"
  call npm install
  if errorlevel 1 (
    popd
    echo [ERRO] Falha ao instalar dependencias do backend.
    pause
    exit /b 1
  )
  popd
)

if not exist "%ROOT_DIR%\node_modules" (
  echo [Frontend] Instalando dependencias...
  pushd "%ROOT_DIR%"
  call npm install
  if errorlevel 1 (
    popd
    echo [ERRO] Falha ao instalar dependencias do frontend.
    pause
    exit /b 1
  )
  popd
)

echo Iniciando Backend (Node.js) e Frontend (Expo)...
start "BEBA+ Backend (Node.js)" /D "%BACKEND_DIR%" cmd /k npm run dev
start "BEBA+ Frontend (Expo)" /D "%ROOT_DIR%" cmd /k npm start

echo.
echo Ambas as janelas foram abertas.
echo Lembre-se de garantir que o MySQL esteja rodando (ex.: docker compose up -d em backend\).
endlocal
