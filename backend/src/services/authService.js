import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

import { generateFriendCode, generateResetToken, hashToken } from '../utils/crypto.js';
import { ConflictError, NotFoundError, UnauthorizedError, ValidationError } from '../utils/errors.js';

function mapUserRow(row) {
  return {
    id: Number(row.id),
    name: row.name,
    email: row.email,
    nfcTagUid: row.nfc_tag_uid ?? null,
    friendCode: row.friend_code ?? null,
    settings: {
      goal: Number(row.daily_goal_ml),
      defaultCup: Number(row.default_cup_ml),
    },
    privacy: {
      hideFromRankings: Boolean(row.privacy_hide_from_rankings),
      followersOnly: Boolean(row.privacy_followers_only),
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

  async function allocateUniqueFriendCode(queryable = db) {
    for (let attempt = 0; attempt < 15; attempt += 1) {
      const code = generateFriendCode(6);
      const existing = await queryable.query('SELECT id FROM users WHERE friend_code = ? LIMIT 1', [code]);
      if (existing.length === 0) return code;
    }
    throw new Error('Não foi possível gerar um código de amigo único.');
  }

  async function ensureFriendCode(row) {
    if (row.friend_code) return row;
    const code = await allocateUniqueFriendCode();
    await db.query('UPDATE users SET friend_code = ? WHERE id = ?', [code, row.id]);
    return { ...row, friend_code: code };
  }

  async function register({
    name,
    email,
    password,
    nfcTagUid,
    dailyGoalMl = 2000,
    defaultCupMl = 250,
    timezone = 'America/Sao_Paulo',
  }) {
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
    const friendCode = await allocateUniqueFriendCode();
    const result = await db.query(
      `INSERT INTO users (name, email, password_hash, nfc_tag_uid, friend_code, daily_goal_ml, default_cup_ml, timezone, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(3))`,
      [name.trim(), normalizedEmail, passwordHash, normalizedTag, friendCode, dailyGoalMl, defaultCupMl, timezone]
    );

    const rows = await db.query('SELECT * FROM users WHERE id = ? LIMIT 1', [result.insertId]);
    const user = mapUserRow(rows[0]);
    const token = signToken(user);
    return { token, user };
  }

  async function login({ email, password }) {
    const normalizedEmail = email.trim().toLowerCase();
    const rows = await db.query('SELECT * FROM users WHERE email = ? LIMIT 1', [normalizedEmail]);
    let row = rows[0];

    if (!row || !(await bcrypt.compare(password, row.password_hash))) {
      throw new UnauthorizedError('E-mail ou senha inválidos.');
    }

    await db.query('UPDATE users SET last_seen_at = NOW(3) WHERE id = ?', [row.id]);
    row = await ensureFriendCode(row);
    const user = mapUserRow(row);
    const token = signToken(user);
    return { token, user };
  }

  async function getProfile(userId) {
    const rows = await db.query('SELECT * FROM users WHERE id = ? LIMIT 1', [userId]);
    if (rows.length === 0) {
      throw new NotFoundError('Usuário não encontrado.');
    }
    const row = await ensureFriendCode(rows[0]);
    return mapUserRow(row);
  }

  async function updateProfile(userId, { name, privacy }) {
    const current = await getProfile(userId);
    const nextName = typeof name === 'string' && name.trim() ? name.trim() : current.name;
    const hideFromRankings =
      privacy && typeof privacy.hideFromRankings === 'boolean'
        ? privacy.hideFromRankings
        : current.privacy.hideFromRankings;
    const followersOnly =
      privacy && typeof privacy.followersOnly === 'boolean'
        ? privacy.followersOnly
        : current.privacy.followersOnly;

    await db.query(
      `UPDATE users
       SET name = ?, privacy_hide_from_rankings = ?, privacy_followers_only = ?
       WHERE id = ?`,
      [nextName, hideFromRankings ? 1 : 0, followersOnly ? 1 : 0, userId]
    );
    return getProfile(userId);
  }

  async function changePassword(userId, { currentPassword, newPassword }) {
    const rows = await db.query('SELECT * FROM users WHERE id = ? LIMIT 1', [userId]);
    const row = rows[0];
    if (!row) throw new NotFoundError('Usuário não encontrado.');

    if (!(await bcrypt.compare(currentPassword, row.password_hash))) {
      throw new UnauthorizedError('Senha atual incorreta.');
    }

    const nextHash = await bcrypt.hash(newPassword, 10);
    await db.query('UPDATE users SET password_hash = ? WHERE id = ?', [nextHash, userId]);
    return { updated: true };
  }

  async function requestPasswordReset(email) {
    const normalizedEmail = email.trim().toLowerCase();
    const rows = await db.query('SELECT id, email, name FROM users WHERE email = ? LIMIT 1', [normalizedEmail]);
    const user = rows[0];

    if (user) {
      const token = generateResetToken();
      const tokenHash = hashToken(token);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

      await db.query('UPDATE password_resets SET used_at = NOW(3) WHERE user_id = ? AND used_at IS NULL', [user.id]);
      await db.query(
        'INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, ?)',
        [user.id, tokenHash, expiresAt]
      );

      const resetLink = `${config.appResetUrl}?token=${encodeURIComponent(token)}`;
      if (!config.smtpHost) {
        console.log(`[BEBA+ AUTH] Link de redefinição de senha para ${user.email}: ${resetLink}`);
      }
    }

    return {
      ok: true,
      message: 'Se o e-mail estiver cadastrado, enviaremos as instruções de redefinição.',
    };
  }

  async function resetPassword({ token, newPassword }) {
    const tokenHash = hashToken(token.trim());
    const rows = await db.query(
      'SELECT id, user_id, expires_at, used_at FROM password_resets WHERE token_hash = ? LIMIT 1',
      [tokenHash]
    );
    const reset = rows[0];

    if (!reset || reset.used_at !== null || new Date(reset.expires_at).getTime() <= Date.now()) {
      throw new ValidationError('Token de redefinição inválido ou expirado.');
    }

    const nextHash = await bcrypt.hash(newPassword, 10);
    await db.withTransaction(async (tx) => {
      await tx.query('UPDATE password_resets SET used_at = NOW(3) WHERE id = ?', [reset.id]);
      await tx.query('UPDATE users SET password_hash = ? WHERE id = ?', [nextHash, reset.user_id]);
    });

    return { reset: true };
  }

  async function deleteAccount(userId, password) {
    const rows = await db.query('SELECT * FROM users WHERE id = ? LIMIT 1', [userId]);
    const row = rows[0];
    if (!row) throw new NotFoundError('Usuário não encontrado.');

    if (!(await bcrypt.compare(password, row.password_hash))) {
      throw new UnauthorizedError('Senha incorreta para confirmar exclusão da conta.');
    }

    await db.query('DELETE FROM users WHERE id = ?', [userId]);
    return { deleted: true };
  }

  async function listBlockedUsers(userId) {
    const rows = await db.query(
      `SELECT u.id, u.name, u.friend_code, b.created_at
       FROM blocks b
       INNER JOIN users u ON u.id = b.blocked_id
       WHERE b.blocker_id = ?
       ORDER BY b.created_at DESC`,
      [userId]
    );
    return rows.map((row) => ({
      id: Number(row.id),
      name: row.name,
      friendCode: row.friend_code ?? null,
      blockedAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    }));
  }

  async function unblockUser(userId, targetUserId) {
    const result = await db.query(
      'DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?',
      [userId, targetUserId]
    );
    if (result.affectedRows === 0) {
      throw new NotFoundError('Usuário não está na lista de bloqueados.');
    }
    return { unblocked: true, userId: Number(targetUserId) };
  }

  async function updateNfcTag(userId, nfcTagUid) {
    const normalizedTag = nfcTagUid ? nfcTagUid.trim().toUpperCase() : null;
    if (normalizedTag) {
      const tagOwner = await db.query(
        'SELECT id FROM users WHERE nfc_tag_uid = ? AND id <> ? LIMIT 1',
        [normalizedTag, userId]
      );
      if (tagOwner.length > 0) {
        throw new ConflictError('Esta tag NFC já pertence a outro usuário.');
      }

      // Compatibilidade: garante uma garrafa correspondente na tabela bottles
      const bottleRows = await db.query('SELECT id, user_id FROM bottles WHERE tag_uid = ? LIMIT 1', [
        normalizedTag,
      ]);
      if (bottleRows.length === 0) {
        await db.query(
          'INSERT INTO bottles (user_id, tag_uid, name, capacity_ml, active) VALUES (?, ?, ?, 500, 1)',
          [userId, normalizedTag, 'Minha garrafa']
        );
      } else if (Number(bottleRows[0].user_id) === Number(userId)) {
        await db.query('UPDATE bottles SET active = 1 WHERE id = ?', [bottleRows[0].id]);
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

  return {
    register,
    login,
    getProfile,
    updateProfile,
    changePassword,
    requestPasswordReset,
    resetPassword,
    deleteAccount,
    listBlockedUsers,
    unblockUser,
    updateNfcTag,
    updateSettings,
  };
}
