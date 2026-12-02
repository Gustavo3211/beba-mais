import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

import { ConflictError, NotFoundError, UnauthorizedError } from '../utils/errors.js';

function mapUserRow(row) {
  return {
    id: Number(row.id),
    name: row.name,
    email: row.email,
    nfcTagUid: row.nfc_tag_uid ?? null,
    settings: {
      goal: Number(row.daily_goal_ml),
      defaultCup: Number(row.default_cup_ml),
    },
    timezone: row.timezone,
    lastSeen: row.last_seen_at ? new Date(row.last_seen_at).toISOString() : null,
  };
}

export function createAuthService(db, config) {
  function signToken(user) {
    return jwt.sign(
      { sub: String(user.id), email: user.email },
      config.jwtSecret,
      { expiresIn: config.jwtExpiresIn }
    );
  }

  async function register({ name, email, password, nfcTagUid, dailyGoalMl = 2000, defaultCupMl = 250, timezone = 'America/Sao_Paulo' }) {
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedTag = nfcTagUid ? nfcTagUid.trim() : null;

    const existing = await db.query('SELECT id FROM users WHERE email = ? LIMIT 1', [normalizedEmail]);
    if (existing.length > 0) {
      throw new ConflictError('Já existe uma conta cadastrada com este e-mail.');
    }

    if (normalizedTag) {
      const tagOwner = await db.query('SELECT id FROM users WHERE nfc_tag_uid = ? LIMIT 1', [normalizedTag]);
      if (tagOwner.length > 0) {
        throw new ConflictError('Esta tag NFC já está vinculada a outro usuário.');
      }
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const result = await db.query(
      `INSERT INTO users (name, email, password_hash, nfc_tag_uid, daily_goal_ml, default_cup_ml, timezone, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW(3))`,
      [name.trim(), normalizedEmail, passwordHash, normalizedTag, dailyGoalMl, defaultCupMl, timezone]
    );

    const rows = await db.query('SELECT * FROM users WHERE id = ? LIMIT 1', [result.insertId]);
    const user = mapUserRow(rows[0]);
    const token = signToken(user);
    return { token, user };
  }

  async function login({ email, password }) {
    const normalizedEmail = email.trim().toLowerCase();
    const rows = await db.query('SELECT * FROM users WHERE email = ? LIMIT 1', [normalizedEmail]);
    const row = rows[0];

    if (!row || !(await bcrypt.compare(password, row.password_hash))) {
      throw new UnauthorizedError('E-mail ou senha inválidos.');
    }

    await db.query('UPDATE users SET last_seen_at = NOW(3) WHERE id = ?', [row.id]);
    const user = mapUserRow(row);
    const token = signToken(user);
    return { token, user };
  }

  async function getProfile(userId) {
    const rows = await db.query('SELECT * FROM users WHERE id = ? LIMIT 1', [userId]);
    if (rows.length === 0) {
      throw new NotFoundError('Usuário não encontrado.');
    }
    return mapUserRow(rows[0]);
  }

  async function updateNfcTag(userId, nfcTagUid) {
    const normalizedTag = nfcTagUid ? nfcTagUid.trim() : null;
    if (normalizedTag) {
      const tagOwner = await db.query(
        'SELECT id FROM users WHERE nfc_tag_uid = ? AND id <> ? LIMIT 1',
        [normalizedTag, userId]
      );
      if (tagOwner.length > 0) {
        throw new ConflictError('Esta tag NFC já pertence a outro usuário.');
      }
    }

    await db.query('UPDATE users SET nfc_tag_uid = ? WHERE id = ?', [normalizedTag, userId]);
    return getProfile(userId);
  }

  async function updateSettings(userId, { goal, defaultCup }) {
    await db.query(
      'UPDATE users SET daily_goal_ml = ?, default_cup_ml = ? WHERE id = ?',
      [goal, defaultCup, userId]
    );
    return getProfile(userId);
  }

  return { register, login, getProfile, updateNfcTag, updateSettings };
}
