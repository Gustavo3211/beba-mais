# BEBA+ 💧

App de hidratação com sincronização em tempo real, lembretes personalizáveis e recursos sociais (amigos, grupos e competições).

## Funcionalidades

- **Registrar água** — copos rápidos e edição/exclusão no histórico
- **Meta diária & Calendário** — progresso em tempo real, histórico mensal em calendário com consumo dos amigos no dia selecionado e competições do período
- **Conta opcional e Sync Offline-First** — funciona sem login no aparelho (`AsyncStorage`); ao criar/entrar na conta (JWT no `expo-secure-store`), envia registros locais uma única vez com idempotência e mantém fila offline + SSE + *pull-to-refresh*
- **Central de Notificações & Social** — sino no topo com pedidos de amizade (com aceite/recusa), convites para grupos e competições, código de amigo único, bloqueios, grupos com meta coletiva, conquistas e competições com placar detalhado e congelado ao encerrar
- **Lembretes inteligentes** — regras automáticas editáveis, lembretes personalizados, horário de silêncio (`22:00–07:00`), teto diário (`6/dia`), backoff após `3` avisos ignorados, ações rápidas (`+250 ml` / `+500 ml`) e push remoto via Expo

## Rodando em modo Mock (desenvolvimento)

> **Começo rápido (PC de qualquer pessoa):** pré-requisitos Node.js 20+ e Docker **ou** Podman
> (ou um MySQL local na porta 3306). Depois é só rodar `./start-beba-mais.sh` (Linux/macOS)
> ou `start-beba-mais.bat` (Windows): o script sobe o MySQL, aplica migrations/seed,
> inicia o backend e abre o Expo. Sem subir o MySQL o backend responde
> `ECONNREFUSED 127.0.0.1:3306` em todas as rotas.
>
> Para testar o app no celular físico, PC e celular precisam estar na mesma rede Wi-Fi;
> se o Expo não detectar o IP da máquina automaticamente, defina
> `EXPO_PUBLIC_API_URL=http://<IP-DO-PC>:3333`.

### 1. Subir o banco MySQL e o backend

```bash
cd backend
cp .env.example .env
npm install
docker compose up -d   # ou podman / MySQL local
npm run db:migrate
npm run db:seed        # cria 5 usuários fake (senha: beba1234), grupo AGUA-2026 e competição
npm run dev
```

API disponível em `http://localhost:3333`.

### 2. Rodar o app Expo

```bash
npm install
npm start
```

- Para forçar a URL da API em dispositivo físico, defina `EXPO_PUBLIC_API_URL=http://<IP-DA-MAQUINA>:3333`.

### 3. Simular abastecimento de bebedouro via CLI

Com uma garrafa cadastrada (ex.: `NFC-USER-001` do seed):

```bash
cd backend
node scripts/simulate-dispenser.js NFC-USER-001 480
```

O evento chega na Home do app logado em tempo real via SSE com o ícone da garrafa e o toast `"Térmica Preta: +480 ml"`.

## Contrato do Hardware (ESP32 + PN532)

O firmware do bebedouro deve enviar `POST /api/v1/dispensers/fill` quando finalizar a dispensação:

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

- **`x-device-key`**: chave compartilhada configurada em `DISPENSER_DEVICE_KEY` (ou chave ativa da tabela `fountains`).
- **`ml`**: inteiro obrigatório entre `1` e `2000` (fora desse intervalo retorna `400`).
- **`tagUid`**: se não houver garrafa ativa com essa tag, retorna `404`.
- **`eventId`** (opcional, recomendado): chave de idempotência para evitar duplicidade em retentativas de rede (`200` com `deduplicated: true` na repetição, `201` na criação).
- **Nota física de NFC**: garrafas térmicas/de metal exigem **tag NFC anti-metal** (com camada de ferrite), pois etiquetas comuns sofrem interferência e não são lidas pelo PN532 nem pelo celular.

## Testes e Checagens

```bash
npm run typecheck
cd backend && npm test
```
