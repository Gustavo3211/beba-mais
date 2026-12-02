import { toIsoTimestamp } from '../utils/dates.js';
import { NotFoundError } from '../utils/errors.js';

export function createDeviceService(db) {
  async function listUserDevices(userId) {
    const rows = await db.query(
      `SELECT f.code, f.name, f.location, f.is_active, f.last_heartbeat_at, ud.paired_at
       FROM user_devices ud
       INNER JOIN fountains f ON f.id = ud.fountain_id
       WHERE ud.user_id = ?
       ORDER BY ud.paired_at DESC`,
      [userId]
    );

    return rows.map((row) => ({
      code: row.code,
      name: row.name,
      location: row.location,
      isActive: Boolean(row.is_active),
      lastHeartbeatAt: row.last_heartbeat_at ? toIsoTimestamp(row.last_heartbeat_at) : null,
      addedAt: toIsoTimestamp(row.paired_at),
    }));
  }

  async function pairDevice(userId, code) {
    const normalizedCode = code.trim().toUpperCase();
    const fountains = await db.query(
      'SELECT id, code, name, location, is_active FROM fountains WHERE code = ? LIMIT 1',
      [normalizedCode]
    );
    const fountain = fountains[0];

    if (!fountain) {
      throw new NotFoundError(`Bebedouro "${normalizedCode}" não encontrado.`);
    }

    await db.query(
      `INSERT INTO user_devices (user_id, fountain_id, paired_at)
       VALUES (?, ?, NOW(3))
       ON DUPLICATE KEY UPDATE paired_at = paired_at`,
      [userId, fountain.id]
    );

    const rows = await db.query(
      `SELECT f.code, f.name, f.location, ud.paired_at
       FROM user_devices ud
       INNER JOIN fountains f ON f.id = ud.fountain_id
       WHERE ud.user_id = ? AND ud.fountain_id = ? LIMIT 1`,
      [userId, fountain.id]
    );

    return {
      code: rows[0].code,
      name: rows[0].name,
      location: rows[0].location,
      addedAt: toIsoTimestamp(rows[0].paired_at),
    };
  }

  async function unpairDevice(userId, code) {
    const normalizedCode = code.trim().toUpperCase();
    const result = await db.query(
      `DELETE ud FROM user_devices ud
       INNER JOIN fountains f ON f.id = ud.fountain_id
       WHERE ud.user_id = ? AND f.code = ?`,
      [userId, normalizedCode]
    );

    if (result.affectedRows === 0) {
      throw new NotFoundError(`Bebedouro "${normalizedCode}" não está pareado a esta conta.`);
    }
    return { unpaired: true, code: normalizedCode };
  }

  async function recordHeartbeat(fountainId) {
    await db.query('UPDATE fountains SET last_heartbeat_at = NOW(3) WHERE id = ?', [fountainId]);
    return { ok: true, timestamp: new Date().toISOString() };
  }

  async function identifyNfcTag(nfcTagUid) {
    const rows = await db.query(
      'SELECT id, name, daily_goal_ml, default_cup_ml, timezone FROM users WHERE nfc_tag_uid = ? LIMIT 1',
      [nfcTagUid.trim()]
    );
    if (rows.length === 0) {
      throw new NotFoundError(`Tag NFC "${nfcTagUid}" não cadastrada.`);
    }
    const user = rows[0];
    return {
      userId: Number(user.id),
      name: user.name,
      dailyGoalMl: Number(user.daily_goal_ml),
      defaultCupMl: Number(user.default_cup_ml),
    };
  }

  return { listUserDevices, pairDevice, unpairDevice, recordHeartbeat, identifyNfcTag };
}
