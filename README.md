# BEBA+ 💧

App de hidratação com sincronização em tempo real, garrafas com tag NFC, lembretes personalizáveis e recursos sociais (amigos, grupos e competições).

## Funcionalidades

- **Registrar água** — copos rápidos, toque no celular (NFC da garrafa) e edição/exclusão no histórico
- **Meta diária & Streak** — progresso em tempo real, histórico em calendário e **1 congelamento por semana**
- **Conta opcional e Sync Offline-First** — funciona sem login no aparelho (`AsyncStorage`); ao criar/entrar na conta (JWT no `expo-secure-store`), envia registros locais uma única vez com idempotência e mantém fila offline + SSE
- **Garrafas NFC (Mock / Real)** — cadastro múltiplo de garrafas, modo toque (`Cheia`, `1/2`, `1/4` ou livre) e **Simulador de bebedouro** em `__DEV__`
- **Social** — código de amigo único, seguidores diretos, bloqueios, tapinha 💧 diário, grupos com meta coletiva, conquistas e competições com placar congelado ao encerrar
- **Lembretes inteligentes** — regras automáticas editáveis, lembretes personalizados, horário de silêncio (`22:00–07:00`), teto diário (`6/dia`), backoff após `3` avisos ignorados, ações rápidas (`+250 ml` / `+500 ml`) e push remoto via Expo

## Rodando em modo Mock (desenvolvimento)

### 1. Subir o banco MySQL e o backend

```bash
cd backend
cp .env.example .env
npm install
docker compose up -d   # ou podman / MySQL local
npm run db:migrate
npm run db:seed        # cria 5 usuários fake (senha: beba1234), grupo UNIFACISA-2026 e competição
npm run dev
```

API disponível em `http://localhost:3333`.

### 2. Rodar o app Expo (NFC em modo `mock`)

```bash
npm install
EXPO_PUBLIC_NFC_MODE=mock npm start
```

- Por padrão `EXPO_PUBLIC_NFC_MODE=mock` já está ativo (compatível com **Expo Go** e **Web**).
- Para forçar a URL da API em dispositivo físico, defina `EXPO_PUBLIC_API_URL=http://<IP-DA-MAQUINA>:3333`.
- Para abrir o simulador de bebedouro em builds não-dev, defina `EXPO_PUBLIC_ENABLE_SIMULATOR=true`.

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
