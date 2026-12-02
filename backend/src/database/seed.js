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
    const yesterdayKey = shiftDateKey(todayKey, -1);

    const userIds = [];
    for (let idx = 0; idx < DEV_USERS.length; idx += 1) {
      const u = DEV_USERS[idx];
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

      // Ontem também tem dados para o calendário e média das competições ficarem ricos
      const yesterdayMl = Math.round(u.goal * (0.7 + idx * 0.1));
      await db.query(
        `INSERT INTO daily_summaries (user_id, consumed_date, total_ml, records_count)
         VALUES (?, ?, ?, 1)
         ON DUPLICATE KEY UPDATE total_ml = GREATEST(total_ml, VALUES(total_ml))`,
        [userId, yesterdayKey, yesterdayMl]
      );
    }

    const [henriqueId, mariaId, joaoId, camilaId, rafaelId] = userIds;

    // Amizades aceitas entre Henrique e Maria, João e Camila
    for (const friendId of [mariaId, joaoId, camilaId]) {
      await db.query(
        `INSERT INTO friendships (requester_id, addressee_id, status, responded_at)
         VALUES (?, ?, 'accepted', NOW(3))
         ON DUPLICATE KEY UPDATE status = 'accepted'`,
        [henriqueId, friendId]
      );
    }

    // 1 pedido de amizade pendente de Rafael -> Henrique para aparecer no sininho!
    await db.query(
      `INSERT IGNORE INTO friendships (requester_id, addressee_id, status)
       VALUES (?, ?, 'pending')`,
      [rafaelId, henriqueId]
    );

    // Bebedouro padrão (sem menções institucionais)
    await db.query(
      `INSERT INTO fountains (code, name, location, api_key_hash, is_active)
       VALUES (?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE
         name = VALUES(name),
         location = VALUES(location),
         api_key_hash = VALUES(api_key_hash),
         is_active = 1`,
      ['BEBA-B700', 'Bebedouro Inteligente Central', 'Bloco Principal', deviceKeyHash]
    );

    // Limpa eventuais menções antigas do seed anterior no banco de dev
    await db.query(
      `UPDATE \`groups\` SET name = 'Clube da Água', invite_code = 'AGUA-2026'
       WHERE invite_code = 'UNIFACISA-2026'`
    );
    await db.query(
      `UPDATE competitions SET title = 'Desafio da Semana'
       WHERE title LIKE '%UNIFACISA%'`
    );

    // 1 Grupo de exemplo: Clube da Água
    await db.query(
      `INSERT INTO \`groups\` (name, invite_code, owner_id)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name)`,
      ['Clube da Água', 'AGUA-2026', henriqueId]
    );
    const groupRows = await db.query(
      'SELECT id FROM `groups` WHERE invite_code = ? LIMIT 1',
      ['AGUA-2026']
    );
    const groupId = Number(groupRows[0].id);

    for (let i = 0; i < 4; i += 1) {
      await db.query(
        `INSERT INTO group_members (group_id, user_id, role)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE role = VALUES(role)`,
        [groupId, userIds[i], i === 0 ? 'owner' : 'member']
      );
    }

    // 1 Competição ativa e 1 agendada de exemplo
    const existingComps = await db.query('SELECT id FROM competitions WHERE group_id = ? LIMIT 1', [
      groupId,
    ]);
    if (existingComps.length === 0) {
      const endDate = shiftDateKey(todayKey, 5);
      const compRes = await db.query(
        `INSERT INTO competitions (title, creator_id, group_id, start_date, end_date, status)
         VALUES (?, ?, ?, ?, ?, 'active')`,
        ['Desafio da Semana', henriqueId, groupId, yesterdayKey, endDate]
      );
      for (const uid of [henriqueId, mariaId, joaoId, camilaId]) {
        await db.query(
          `INSERT IGNORE INTO competition_participants (competition_id, user_id, invite_status)
           VALUES (?, ?, 'accepted')`,
          [compRes.insertId, uid]
        );
      }

      const schedStart = shiftDateKey(todayKey, 7);
      const schedEnd = shiftDateKey(todayKey, 13);
      const schedRes = await db.query(
        `INSERT INTO competitions (title, creator_id, group_id, start_date, end_date, status)
         VALUES (?, ?, ?, ?, ?, 'scheduled')`,
        ['Copa Hidratação', mariaId, groupId, schedStart, schedEnd]
      );
      await db.query(
        `INSERT IGNORE INTO competition_participants (competition_id, user_id, invite_status)
         VALUES (?, ?, 'accepted')`,
        [schedRes.insertId, mariaId]
      );
      await db.query(
        `INSERT IGNORE INTO competition_participants (competition_id, user_id, invite_status)
         VALUES (?, ?, 'pending')`,
        [schedRes.insertId, henriqueId]
      );
    }

    console.log(
      '[db:seed] 5 usuários fake (senha: beba1234), amizades, grupo AGUA-2026, competições e BEBA-B700 inseridos.'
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
