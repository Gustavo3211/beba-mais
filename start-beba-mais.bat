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

REM --- Banco de dados: MySQL precisa estar rodando ANTES do backend ---
powershell -NoProfile -Command "if (Test-NetConnection 127.0.0.1 -Port 3306 -InformationLevel Quiet -WarningAction SilentlyContinue) { exit 0 } else { exit 1 }" >nul 2>&1
if not errorlevel 1 (
  echo [Banco] MySQL ja esta escutando na porta 3306 - pulando subida.
  goto banco_pronto
)

where docker >nul 2>&1
if errorlevel 1 (
  echo [ERRO] Docker nao encontrado e o MySQL nao esta rodando.
  echo Instale o Docker Desktop ^(https://www.docker.com/products/docker-desktop^)
  echo ou suba um MySQL local na porta 3306 com o usuario/senha do backend\.env
  echo e rode este script de novo.
  pause
  exit /b 1
)

echo [Banco] Subindo MySQL via Docker Compose...
pushd "%BACKEND_DIR%"
docker compose up -d
if errorlevel 1 (
  popd
  echo [ERRO] Falha ao subir o MySQL com Docker Compose.
  pause
  exit /b 1
)
popd

echo [Banco] Aguardando o MySQL aceitar conexoes na porta 3306...
powershell -NoProfile -Command "while (-not (Test-NetConnection 127.0.0.1 -Port 3306 -InformationLevel Quiet -WarningAction SilentlyContinue)) { Start-Sleep 2 }"

:banco_pronto
echo [Banco] Aplicando migrations...
pushd "%BACKEND_DIR%"
call npm run db:migrate
if errorlevel 1 (
  popd
  echo [ERRO] Falha nas migrations. O MySQL esta rodando na porta 3306?
  pause
  exit /b 1
)
echo [Banco] Populando dados de exemplo (seed)...
call npm run db:seed
popd

echo Iniciando Backend (Node.js) e Frontend (Expo)...
start "BEBA+ Backend (Node.js)" /D "%BACKEND_DIR%" cmd /k npm run dev
start "BEBA+ Frontend (Expo)" /D "%ROOT_DIR%" cmd /k npm start

echo.
echo Ambas as janelas foram abertas.
echo Backend em http://localhost:3333 - confira com: curl http://localhost:3333/health
endlocal
