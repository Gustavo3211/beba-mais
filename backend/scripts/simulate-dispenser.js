#!/usr/bin/env node
import 'dotenv/config';

const [, , tagUidArg, mlArg, dispenserArg] = process.argv;

if (!tagUidArg || !mlArg) {
  console.error('Uso: node scripts/simulate-dispenser.js <tagUid> <ml> [dispenserId]');
  process.exit(1);
}

const ml = Number(mlArg);
if (!Number.isInteger(ml) || ml < 1 || ml > 2000) {
  console.error('Erro: <ml> deve ser um número inteiro entre 1 e 2000.');
  process.exit(1);
}

const baseUrl = (process.env.API_BASE_URL || `http://127.0.0.1:${process.env.PORT || 3333}`).replace(/\/+$/, '');
const deviceKey = process.env.DISPENSER_DEVICE_KEY || 'dev-fountain-secret-b700';
const dispenserId = dispenserArg || 'BEBA-B700';
const eventId = `sim-${dispenserId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

const res = await fetch(`${baseUrl}/api/v1/dispensers/fill`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'x-device-key': deviceKey,
  },
  body: JSON.stringify({
    dispenserId,
    tagUid: tagUidArg.trim(),
    ml,
    eventId,
  }),
});

const body = await res.json().catch(() => ({}));
console.log(`HTTP ${res.status}`);
console.log(JSON.stringify(body, null, 2));

if (!res.ok) {
  process.exit(1);
}
