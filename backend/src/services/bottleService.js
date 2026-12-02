import { toIsoTimestamp } from '../utils/dates.js';
import { ConflictError, NotFoundError } from '../utils/errors.js';

function mapBottleRow(row) {
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    tagUid: row.tag_uid,
    name: row.name,
    capacityMl: Number(row.capacity_ml),
    active: Boolean(row.active),
    createdAt: toIsoTimestamp(row.created_at),
  };
}

export function createBottleService(db) {
  async function listUserBottles(userId) {
    const rows = await db.query(
      'SELECT * FROM bottles WHERE user_id = ? AND active = 1 ORDER BY created_at DESC',
      [userId]
    );
    return rows.map(mapBottleRow);
  }

  async function createBottle(userId, { tagUid, name, capacityMl = 500 }) {
    const normalizedTag = tagUid.trim().toUpperCase();
    const existing = await db.query('SELECT id, user_id, active FROM bottles WHERE tag_uid = ? LIMIT 1', [
      normalizedTag,
    ]);
    if (existing.length > 0) {
      const row = existing[0];
      if (Number(row.user_id) !== Number(userId)) {
        throw new ConflictError('Esta tag NFC já está cadastrada em outra garrafa.');
      }
      if (row.active) {
        throw new ConflictError('Você já cadastrou uma garrafa com esta tag NFC.');
      }
      await db.query(
        'UPDATE bottles SET name = ?, capacity_ml = ?, active = 1 WHERE id = ? AND user_id = ?',
        [name.trim(), capacityMl, row.id, userId]
      );
      const reactivated = await db.query('SELECT * FROM bottles WHERE id = ? LIMIT 1', [row.id]);
      return mapBottleRow(reactivated[0]);
    }

    const result = await db.query(
      'INSERT INTO bottles (user_id, tag_uid, name, capacity_ml, active) VALUES (?, ?, ?, ?, 1)',
      [userId, normalizedTag, name.trim(), capacityMl]
    );
    const created = await db.query('SELECT * FROM bottles WHERE id = ? LIMIT 1', [result.insertId]);
    return mapBottleRow(created[0]);
  }

  async function updateBottle(userId, bottleId, { name, capacityMl, active }) {
    const rows = await db.query('SELECT * FROM bottles WHERE id = ? AND user_id = ? LIMIT 1', [
      bottleId,
      userId,
    ]);
    if (rows.length === 0) {
      throw new NotFoundError('Garrafa não encontrada.');
    }
    const current = rows[0];
    const nextName = typeof name === 'string' && name.trim() ? name.trim() : current.name;
    const nextCap = capacityMl !== undefined ? capacityMl : Number(current.capacity_ml);
    const nextActive = active !== undefined ? (active ? 1 : 0) : current.active;

    await db.query(
      'UPDATE bottles SET name = ?, capacity_ml = ?, active = ? WHERE id = ? AND user_id = ?',
      [nextName, nextCap, nextActive, bottleId, userId]
    );
    const updated = await db.query('SELECT * FROM bottles WHERE id = ? LIMIT 1', [bottleId]);
    return mapBottleRow(updated[0]);
  }

  async function deleteBottle(userId, bottleId) {
    const result = await db.query('DELETE FROM bottles WHERE id = ? AND user_id = ?', [
      bottleId,
      userId,
    ]);
    if (result.affectedRows === 0) {
      throw new NotFoundError('Garrafa não encontrada.');
    }
    return { deleted: true, id: Number(bottleId) };
  }

  async function findActiveBottleByTag(tagUid) {
    const normalizedTag = tagUid.trim().toUpperCase();
    const rows = await db.query(
      'SELECT * FROM bottles WHERE tag_uid = ? AND active = 1 LIMIT 1',
      [normalizedTag]
    );
    return rows.length > 0 ? mapBottleRow(rows[0]) : null;
  }

  return {
    listUserBottles,
    createBottle,
    updateBottle,
    deleteBottle,
    findActiveBottleByTag,
  };
}
