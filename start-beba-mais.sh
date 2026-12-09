#!/usr/bin/env bash
# BEBA+ - Sobe tudo de uma vez: MySQL (container) + migrations/seed + backend + Expo.
# Uso: ./start-beba-mais.sh          (Linux/macOS)
#      SKIP_EXPO=1 ./start-beba-mais.sh   (só banco + backend, sem abrir o Expo)
set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
COMPOSE_DB_VOLUME="beba_mais_mysql_data"
CONTAINER_NAME="beba-mais-mysql"
BACKEND_PID=""

fail() { echo "[ERRO] $*"; exit 1; }
info() { echo "[BEBA+] $*"; }

command -v node >/dev/null 2>&1 || fail "Node.js nao encontrado. Instale o Node.js 20+ e tente novamente."
command -v npm >/dev/null 2>&1 || fail "npm nao encontrado (vem junto com o Node.js)."

# --- .env do backend (só lê chaves DB_*, sem executar o arquivo) ---
if [ ! -f "$BACKEND_DIR/.env" ]; then
  [ -f "$BACKEND_DIR/.env.example" ] || fail ".env.example nao encontrado em backend/."
  info "Criando backend/.env a partir de .env.example..."
  cp "$BACKEND_DIR/.env.example" "$BACKEND_DIR/.env"
fi

get_env() {
  local value
  value="$(grep -E "^$1=" "$BACKEND_DIR/.env" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '\r')"
  echo "${value:-$2}"
}

BACKEND_PORT="$(get_env PORT 3333)"
DB_PORT="$(get_env DB_PORT 3306)"
DB_NAME="$(get_env DB_NAME beba_mais)"
DB_USER="$(get_env DB_USER beba_app)"
DB_PASSWORD="$(get_env DB_PASSWORD beba_secret_123)"
DB_ROOT_PASSWORD="$(get_env DB_ROOT_PASSWORD root_beba_mais)"

port_listening() {
  (exec 3<>"/dev/tcp/127.0.0.1/$1") >/dev/null 2>&1
}

# --- 1. Banco MySQL ---
if port_listening "$DB_PORT"; then
  info "MySQL ja esta escutando na porta $DB_PORT - pulando subida do banco."
elif command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  info "Subindo MySQL via Docker Compose..."
  (cd "$BACKEND_DIR" && docker compose up -d) || fail "Falha ao subir o MySQL com Docker Compose."
elif command -v podman >/dev/null 2>&1; then
  info "Subindo MySQL via Podman (container $CONTAINER_NAME)..."
  podman_run_mysql() {
    podman run -d --name "$CONTAINER_NAME" --restart unless-stopped \
      -e MYSQL_ROOT_PASSWORD="$DB_ROOT_PASSWORD" \
      -e MYSQL_DATABASE="$DB_NAME" \
      -e MYSQL_USER="$DB_USER" \
      -e MYSQL_PASSWORD="$DB_PASSWORD" \
      -p "$DB_PORT:3306" \
      -v "$COMPOSE_DB_VOLUME:/var/lib/mysql" \
      docker.io/library/mysql:8.4 >/dev/null
  }
  if podman container exists "$CONTAINER_NAME" 2>/dev/null; then
    # Container pode estar "quebrado" (ex.: criado em outro caminho do projeto,
    # com bind-mount de arquivo inexistente). Se nao subir, recria SEM apagar o volume.
    if ! podman start "$CONTAINER_NAME" >/dev/null 2>&1; then
      info "Container nao sobe (config antiga?) - recriando mantendo o volume de dados..."
      podman rm "$CONTAINER_NAME" >/dev/null 2>&1 || true
      podman_run_mysql || fail "Falha ao criar o container do MySQL."
    fi
  else
    podman_run_mysql || fail "Falha ao criar o container do MySQL."
  fi
else
  fail "MySQL nao esta rodando e nao achei Docker nem Podman.
       Instale um deles (Docker Desktop: https://www.docker.com/products/docker-desktop)
       ou suba um MySQL local na porta $DB_PORT com o usuario/senha do backend/.env
       e rode este script de novo."
fi

# --- 2. Dependencias ---
if [ ! -d "$BACKEND_DIR/node_modules" ]; then
  info "Instalando dependencias do backend..."
  (cd "$BACKEND_DIR" && npm install) || fail "Falha ao instalar dependencias do backend."
fi
if [ ! -d "$ROOT_DIR/node_modules" ]; then
  info "Instalando dependencias do frontend..."
  (cd "$ROOT_DIR" && npm install) || fail "Falha ao instalar dependencias do frontend."
fi

# --- 3. Migrations + seed (espera o MySQL ficar pronto; idempotentes) ---
info "Aplicando migrations (pode levar alguns segundos na primeira vez)..."
attempt=0
until (cd "$BACKEND_DIR" && npm run --silent db:migrate >/dev/null 2>&1); do
  attempt=$((attempt + 1))
  [ "$attempt" -ge 30 ] && fail "MySQL nao respondeu na porta $DB_PORT apos ~60s. Veja as logs do container (podman logs $CONTAINER_NAME / docker compose logs)."
  sleep 2
done
info "Migrations OK. Populando dados de exemplo (seed)..."
(cd "$BACKEND_DIR" && npm run --silent db:seed >/dev/null 2>&1) \
  || info "AVISO: seed falhou (banco pode ja estar populado) - seguindo assim mesmo."

cleanup() {
  if [ -n "$BACKEND_PID" ]; then
    kill "$BACKEND_PID" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT INT TERM

# --- 4. Backend (se ja houver um saudavel na 3333, reusa) ---
if curl -fs -m 3 "http://127.0.0.1:$BACKEND_PORT/health" >/dev/null 2>&1; then
  info "Backend ja esta rodando e saudavel na porta $BACKEND_PORT - reutilizando."
else
  info "Iniciando backend em segundo plano..."
  (cd "$BACKEND_DIR" && npm run dev) >"$ROOT_DIR/.backend.log" 2>&1 &
  BACKEND_PID=$!
  attempt=0
  until curl -fs -m 3 "http://127.0.0.1:$BACKEND_PORT/health" >/dev/null 2>&1; do
    attempt=$((attempt + 1))
    [ "$attempt" -ge 30 ] && fail "Backend nao ficou saudavel. Veja .backend.log na raiz do projeto."
    sleep 2
  done
  info "Backend saudavel em http://localhost:$BACKEND_PORT (log: .backend.log)"
fi

if [ "${SKIP_EXPO:-}" = "1" ]; then
  info "SKIP_EXPO=1: banco e backend prontos, Expo nao iniciado."
  # Nao mata o backend recem-subido ao sair.
  trap - EXIT
  exit 0
fi

# --- 5. Expo (primeiro plano; Ctrl+C encerra o backend junto) ---
info "Iniciando Expo (NFC mock)... Aponte a camera do Expo Go para o QR Code."
EXPO_PUBLIC_NFC_MODE="${EXPO_PUBLIC_NFC_MODE:-mock}" npm --prefix "$ROOT_DIR" start
