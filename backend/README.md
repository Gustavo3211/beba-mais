# BEBA+ Backend (Fase 2)

API REST em **Node.js** + banco de dados relacional **MySQL** para o sistema **Bebedouro Inteligente - BEBA+**, atendendo aos requisitos funcionais (`RF01`–`RF05`) e não funcionais (`RNF01`–`RNF03`) da Especificação de Requisitos de Software (ERS).

## Arquitetura e Requisitos Atendidos

| Requisito | Descrição | Implementação |
| :--- | :--- | :--- |
| **RF01** | Hardware mede volume dispensado em `ml` | `POST /api/v1/iot/dispense` valida `amountMl` (1–5000 ml) e persiste em `water_records.amount_ml` |
| **RF02** | Bebedouro transmite volume e identificação do usuário | Autenticação do ESP32 (`X-Device-Code` + `X-Device-Key`) + identificação por `nfcTagUid` ou `userId` |
| **RF03** | Painel principal com progresso diário vs meta | `GET /api/v1/water/dashboard` retorna consumo do dia, meta, restante, percentual e registros |
| **RF04** | Calendário visual dos dias em que a meta foi atingida | `GET /api/v1/water/calendar?year=YYYY&month=MM` consulta `daily_summaries` |
| **RF05** | Cálculo e exibição da *streak* atual | `computeCurrentStreak` + `computeBestYearStreak` consistentes com `src/logic.ts` do app |
| **RNF01** | Comunicação segura via HTTPS | Suporte nativo a TLS (`SSL_CERT_PATH`/`SSL_KEY_PATH`) e `ENFORCE_HTTPS=true`, `helmet`, JWT e SHA-256 com `timingSafeEqual` para o hardware |
| **RNF02** | Atualização entre fim da dispensação e app ≤ 5s | Transação enxuta + canal **Server-Sent Events (SSE)** em `GET /api/v1/stream` com entrega imediata (`water.recorded`) |
| **RNF03** | Alto volume de pequenos pacotes simultâneos no BD | Pool MySQL (`mysql2`), engine `InnoDB`, índices compostos, chave de idempotência (`idempotency_key`), tabela materializada `daily_summaries` e ingestão em lote `/api/v1/iot/dispense/batch` |

## Estrutura

```text
backend/
├── database/
│   ├── migrations/         # Migrations SQL versionadas (001 a 007)
│   ├── schema.sql          # DDL MySQL 8.0+
│   └── seed.sql            # Dados iniciais de desenvolvimento (usuários, garrafas, grupo e competições)
├── docker-compose.yml      # Container MySQL 8.4 com inicialização automática
├── .env.example            # Variáveis de ambiente
├── package.json
└── src/
    ├── app.js              # App Express + middlewares de segurança e rotas
    ├── server.js           # Servidor HTTP ou HTTPS nativo + shutdown gracioso
    ├── config/env.js
    ├── database/
    │   ├── pool.js         # Pool MySQL com transações
    │   ├── migrate.js      # Executor do schema.sql
    │   └── seed.js         # Popula dados iniciais
    ├── middlewares/
    ├── realtime/
    │   └── streamManager.js # Hub SSE em tempo real
    ├── routes/
    ├── services/
    └── utils/
```

## Como Rodar

### 1. Subir o banco MySQL

Com Docker:

```bash
cd backend
docker compose up -d
```

Ou usando um MySQL local:

```bash
cd backend
cp .env.example .env
npm install
npm run db:migrate
npm run db:seed
```

### 2. Iniciar o servidor Node.js

```bash
cd backend
npm install
npm run dev
```

Servidor disponível em `http://localhost:3333` (ou `https://...` ao configurar `SSL_CERT_PATH` e `SSL_KEY_PATH`).

### 3. Executar os testes

```bash
cd backend
npm test
```

## Principais Endpoints

- `GET /health` — Saúde da API e conexão com o MySQL
- `POST /api/v1/auth/register` — Cadastro de usuário (com `nfcTagUid` opcional)
- `POST /api/v1/auth/login` — Login e emissão de JWT
- `GET /api/v1/auth/me` & `PATCH /api/v1/auth/me/nfc` — Perfil e atualização de tag NFC
- `POST /api/v1/iot/dispense` — Recebe evento do ESP32 (`X-Device-Code`, `X-Device-Key`)
- `POST /api/v1/iot/dispense/batch` — Recebe lote de eventos do ESP32
- `POST /api/v1/iot/heartbeat` — Heartbeat do bebedouro
- `GET /api/v1/iot/identify/:nfcTagUid` — Consulta rápida de usuário por NFC no hardware
- `GET /api/v1/water/dashboard` — Resumo do dia, streak, registros, metas e dispositivos
- `GET /api/v1/water/calendar?year=2026&month=12` — Dias do mês com `goalMet`
- `GET /api/v1/water/stats?year=2026` — Estatísticas anuais
- `GET /api/v1/water/records` | `POST /api/v1/water/records` | `POST /api/v1/water/records/sync` | `PATCH /api/v1/water/records/:id` | `DELETE /api/v1/water/records/last` | `DELETE /api/v1/water/records/:id`
- `GET /api/v1/bottles` | `POST /api/v1/bottles` | `PATCH /api/v1/bottles/:id` | `DELETE /api/v1/bottles/:id`
- `POST /api/v1/dispensers/fill` — Contrato para ESP32 + PN532 e simulador (`x-device-key`, `{ dispenserId, tagUid, ml, eventId? }`, `ml` 1–2000, `404` se tag desconhecida)
- `GET /api/v1/social/*` | `GET /api/v1/groups/*` | `GET /api/v1/competitions/*` — amizades por solicitação/aceite, comparação diária no calendário (`/social/calendar-day`), grupos com convite e competições
- `GET /api/v1/notifications/inbox` | `POST /api/v1/notifications/inbox/read` — central de notificações (pedidos de amizade, convites de grupo/competição e alertas)
- `GET /api/v1/reminders` | `PUT /api/v1/reminders` | `POST /api/v1/push-tokens`
- `GET /api/v1/devices` | `POST /api/v1/devices/pair` | `DELETE /api/v1/devices/:code`
- `GET /api/v1/settings` | `PUT /api/v1/settings`
- `GET /api/v1/stream` — Stream SSE para atualizações em tempo real

### Contrato ESP32 + PN532 (`/api/v1/dispensers/fill`)

```http
POST /api/v1/dispensers/fill HTTP/1.1
Content-Type: application/json
x-device-key: dev-fountain-secret-b700

{
  "dispenserId": "BEBA-B700",
  "tagUid": "NFC-USER-001",
  "ml": 480,
  "eventId": "BEBA-B700-1733150400-001"
}
```

> **Nota:** Garrafas de metal precisam de **tag NFC anti-metal** (camada de ferrite) para leitura confiável pelo leitor PN532 e smartphones.

Para testar sem hardware: `node scripts/simulate-dispenser.js NFC-USER-001 480`.

### Exemplo de requisição do ESP32 (`RF01` + `RF02`)

```http
POST /api/v1/iot/dispense HTTP/1.1
Content-Type: application/json
X-Device-Code: BEBA-B700
X-Device-Key: dev-fountain-secret-b700

{
  "nfcTagUid": "NFC-USER-001",
  "amountMl": 350,
  "idempotencyKey": "BEBA-B700-1733064000-001"
}
```
