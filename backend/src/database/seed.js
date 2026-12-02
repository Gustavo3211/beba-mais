import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'node:url';

import { loadConfig } from '../config/env.js';
import { hashDeviceKey } from '../utils/crypto.js';
import { dateKeyInTimezone, shiftDateKey } from '../utils/dates.js';
import { createDatabasePool } from './pool.js';

const DEV_USERS = [
  {
    name: 'Henrique Brabo',
    email: 'henrique@bebamais.app',
    nfcTagUid: 'NFC-USER-001',
    friendCode: 'HENR01',
    goal: 2000,
    cup: 250,
    todayMl: 1250,
    bottleName: 'Térmica Preta',
    bottleCap: 750,
  },
  {
    name: 'Maria Clara',
    email: 'maria@bebamais.app',
    nfcTagUid: 'NFC-MARIA-02',
    friendCode: 'MARIA2',
    goal: 2000,
    cup: 300,
    todayMl: 1600,
    bottleName: 'Garrafa Turquesa',
    bottleCap: 600,
  },
  {
    name: 'João Pedro',
    email: 'joao@bebamais.app',
    nfcTagUid: 'NFC-JOAO-03',
    friendCode: 'JOAOP3',
    goal: 2500,
    cup: 250,
    todayMl: 1000,
    bottleName: 'Squeeze Azul',
    bottleCap: 500,
  },
  {
    name: 'Camila Souza',
    email: 'camila@bebamais.app',
    nfcTagUid: 'NFC-CAMILA-04',
    friendCode: 'CAMI04',
    goal: 1800,
    cup: 200,
    todayMl: 1950,
    bottleName: 'Cantil Inox',
    bottleCap: 750,
  },
  {
    name: 'Rafael Costa',
    email: 'rafael@bebamais.app',
    nfcTagUid: 'NFC-RAFAEL-05',
    friendCode: 'RAFA05',
    goal: 2200,
    cup: 350,
    todayMl: 700,
    bottleName: 'Garrafa Academia',
    bottleCap: 1000,
  },
];

export async function runSeed(config = loadConfig()) {
  const db = createDatabasePool(config.db);

  try {
    const passwordHash = await bcrypt.hash('beba1234', 10);
    const deviceKeyHash = hashDeviceKey('dev-fountain-secret-b700');
    const todayKey = dateKeyInTimezone(new Date(), 'America/Sao_Paulo');

    const userIds = [];
    for (const u of DEV_USERS) {
      await db.query(
        `INSERT INTO users (name, email, password_hash, nfc_tag_uid, friend_code, daily_goal_ml, default_cup_ml, timezone)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'America/Sao_Paulo')
         ON DUPLICATE KEY UPDATE
           name = VALUES(name),
           friend_code = COALESCE(friend_code, VALUES(friend_code))`,
        [u.name, u.email, passwordHash, u.nfcTagUid, u.friendCode, u.goal, u.cup]
      );
      const rows = await db.query('SELECT id FROM users WHERE email = ? LIMIT 1', [u.email]);
      const userId = Number(rows[0].id);
      userIds.push(userId);

      await db.query(
        `INSERT INTO bottles (user_id, tag_uid, name, capacity_ml, active)
         VALUES (?, ?, ?, ?, 1)
         ON DUPLICATE KEY UPDATE name = VALUES(name)`,
        [userId, u.nfcTagUid, u.bottleName, u.bottleCap]
      );

      await db.query(
        `INSERT INTO daily_summaries (user_id, consumed_date, total_ml, records_count)
         VALUES (?, ?, ?, 1)
         ON DUPLICATE KEY UPDATE total_ml = GREATEST(total_ml, VALUES(total_ml))`,
        [userId, todayKey, u.todayMl]
      );
    }

    // Seguidores iniciais para o usuário principal (Henrique)
    const [henriqueId, mariaId, joaoId, camilaId] = userIds;
    for (const targetId of [mariaId, joaoId, camilaId]) {
      await db.query(
        'INSERT IGNORE INTO follows (follower_id, following_id) VALUES (?, ?)',
        [henriqueId, targetId]
      );
    }
    await db.query('INSERT IGNORE INTO follows (follower_id, following_id) VALUES (?, ?)', [
      mariaId,
      henriqueId,
    ]);

    // Bebedouro padrão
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

    // 1 Grupo de exemplo: UNIFACISA
    await db.query(
      `INSERT INTO \`groups\` (name, invite_code, owner_id)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name)`,
      ['UNIFACISA Hidrata', 'UNIFACISA-2026', henriqueId]
    );
    const groupRows = await db.query(
      'SELECT id FROM `groups` WHERE invite_code = ? LIMIT 1',
      ['UNIFACISA-2026']
    );
    const groupId = Number(groupRows[0].id);

    for (let i = 0; i < userIds.length; i += 1) {
      await db.query(
        `INSERT INTO group_members (group_id, user_id, role)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE role = VALUES(role)`,
        [groupId, userIds[i], i === 0 ? 'owner' : 'member']
      );
    }

    // 1 Competição de exemplo: Semana da Hidratação UNIFACISA
    const existingComps = await db.query(
      'SELECT id FROM competitions WHERE group_id = ? LIMIT 1',
      [groupId]
    );
    if (existingComps.length === 0) {
      const endDate = shiftDateKey(todayKey, 6);
      const compRes = await db.query(
        `INSERT INTO competitions (title, creator_id, group_id, start_date, end_date, status)
         VALUES (?, ?, ?, ?, ?, 'active')`,
        ['Semana da Hidratação UNIFACISA', henriqueId, groupId, todayKey, endDate]
      );
      for (const uid of userIds) {
        await db.query(
          'INSERT IGNORE INTO competition_participants (competition_id, user_id) VALUES (?, ?)',
          [compRes.insertId, uid]
        );
      }
    }

    console.log(
      '[db:seed] 5 usuários fake (senha: beba1234), garrafas, follows, grupo UNIFACISA-2026, competição e BEBA-B700 inseridos.'
    );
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
