import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'node:url';

import { loadConfig } from '../config/env.js';
import { hashDeviceKey } from '../utils/crypto.js';
import { createDatabasePool } from './pool.js';

export async function runSeed(config = loadConfig()) {
  const db = createDatabasePool(config.db);

  try {
    const passwordHash = await bcrypt.hash('beba1234', 10);
    const deviceKeyHash = hashDeviceKey('dev-fountain-secret-b700');

    await db.query(
      `INSERT INTO users (name, email, password_hash, nfc_tag_uid, daily_goal_ml, default_cup_ml, timezone)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name)`,
      ['Henrique Brabo', 'henrique@bebamais.app', passwordHash, 'NFC-USER-001', 2000, 250, 'America/Sao_Paulo']
    );

    await db.query(
      `INSERT INTO fountains (code, name, location, api_key_hash, is_active)
       VALUES (?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE
         name = VALUES(name),
         location = VALUES(location),
         api_key_hash = VALUES(api_key_hash),
         is_active = 1`,
      ['BEBA-B700', 'Bebedouro Inteligente Central', 'UNIFACISA - Bloco Principal', deviceKeyHash]
    );

    console.log('[db:seed] Usuário (henrique@bebamais.app / beba1234) e bebedouro (BEBA-B700) inseridos.');
  } finally {
    await db.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runSeed().catch((err) => {
    console.error('[db:seed] Erro ao popular banco:', err.message);
    process.exit(1);
  });
}
