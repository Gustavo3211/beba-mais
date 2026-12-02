import {
  computeBestYearStreak,
  computeStreakWithFreeze,
  computeYearStats,
  dateKeyInTimezone,
  normalizeSqlDate,
} from '../utils/dates.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/errors.js';
import { computeUncappedPercentage, rankEntriesByPercentage } from '../utils/rankings.js';

export const ACHIEVEMENTS_CATALOG = [
  { key: 'first_drop', title: 'Primeiro gole', hint: 'Registre seu primeiro consumo de água.' },
  { key: 'first_goal', title: 'Primeira meta', hint: 'Atinja 100% da sua meta diária pela primeira vez.' },
  { key: 'streak_7', title: '7 dias seguidos', hint: 'Mantenha a meta por 7 dias consecutivos.' },
  { key: 'streak_30', title: '30 dias seguidos', hint: 'Mantenha a meta por 30 dias consecutivos.' },
  { key: 'first_bottle', title: 'Garrafa conectada', hint: 'Cadastre sua primeira garrafa com tag NFC.' },
  { key: 'bottles_10', title: '10 garrafas', hint: 'Registre 10 garrafas ou abastecimentos NFC.' },
  { key: 'first_group', title: 'Em equipe', hint: 'Entre ou crie um grupo com amigos.' },
];

export function createSocialService(db, pushService = null) {
  async function getBlockRelation(userA, userB) {
    const rows = await db.query(
      `SELECT blocker_id, blocked_id
       FROM blocks
       WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
       LIMIT 1`,
      [userA, userB, userB, userA]
    );
    return rows[0] ?? null;
  }

  async function ensureNotBlocked(userA, userB) {
    const block = await getBlockRelation(userA, userB);
    if (block) {
      throw new ForbiddenError('Operação indisponível devido a um bloqueio entre os usuários.');
    }
  }

  async function searchUsers(meId, query) {
    const q = query.trim();
    if (!q) return [];
    const like = `%${q.toLowerCase()}%`;
    const codeExact = q.toUpperCase();

    const rows = await db.query(
      `SELECT u.id, u.name, u.friend_code, u.daily_goal_ml
       FROM users u
       WHERE u.id <> ?
         AND (LOWER(u.name) LIKE ? OR LOWER(u.email) LIKE ? OR u.friend_code = ?)
         AND NOT EXISTS (
           SELECT 1 FROM blocks b
           WHERE (b.blocker_id = ? AND b.blocked_id = u.id)
              OR (b.blocker_id = u.id AND b.blocked_id = ?)
         )
       ORDER BY u.name ASC
       LIMIT 20`,
      [meId, like, like, codeExact, meId, meId]
    );

    const followingRows = await db.query(
      'SELECT following_id FROM follows WHERE follower_id = ?',
      [meId]
    );
    const followingSet = new Set(followingRows.map((r) => Number(r.following_id)));

    return rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      friendCode: r.friend_code ?? null,
      isFollowing: followingSet.has(Number(r.id)),
    }));
  }

  async function followUser(meId, targetId) {
    if (Number(meId) === Number(targetId)) {
      throw new ValidationError('Você não pode seguir a si mesmo.');
    }
    const targetRows = await db.query('SELECT id FROM users WHERE id = ? LIMIT 1', [targetId]);
    if (targetRows.length === 0) throw new NotFoundError('Usuário não encontrado.');

    await ensureNotBlocked(meId, targetId);

    await db.query(
      `INSERT INTO follows (follower_id, following_id)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE follower_id = follower_id`,
      [meId, targetId]
    );
    return { following: true, userId: Number(targetId) };
  }

  async function unfollowUser(meId, targetId) {
    await db.query('DELETE FROM follows WHERE follower_id = ? AND following_id = ?', [meId, targetId]);
    return { following: false, userId: Number(targetId) };
  }

  async function listFollowers(meId) {
    const rows = await db.query(
      `SELECT u.id, u.name, u.friend_code
       FROM follows f
       INNER JOIN users u ON u.id = f.follower_id
       WHERE f.following_id = ?
         AND NOT EXISTS (
           SELECT 1 FROM blocks b
           WHERE (b.blocker_id = ? AND b.blocked_id = u.id)
              OR (b.blocker_id = u.id AND b.blocked_id = ?)
         )
       ORDER BY u.name ASC`,
      [meId, meId, meId]
    );
    return rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      friendCode: r.friend_code ?? null,
    }));
  }

  async function listFollowing(meId) {
    const rows = await db.query(
      `SELECT u.id, u.name, u.friend_code
       FROM follows f
       INNER JOIN users u ON u.id = f.following_id
       WHERE f.follower_id = ?
         AND NOT EXISTS (
           SELECT 1 FROM blocks b
           WHERE (b.blocker_id = ? AND b.blocked_id = u.id)
              OR (b.blocker_id = u.id AND b.blocked_id = ?)
         )
       ORDER BY u.name ASC`,
      [meId, meId, meId]
    );
    return rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      friendCode: r.friend_code ?? null,
    }));
  }

  async function blockUser(meId, targetId) {
    if (Number(meId) === Number(targetId)) {
      throw new ValidationError('Você não pode bloquear a si mesmo.');
    }
    const targetRows = await db.query('SELECT id FROM users WHERE id = ? LIMIT 1', [targetId]);
    if (targetRows.length === 0) throw new NotFoundError('Usuário não encontrado.');

    await db.withTransaction(async (tx) => {
      await tx.query(
        'DELETE FROM follows WHERE (follower_id = ? AND following_id = ?) OR (follower_id = ? AND following_id = ?)',
        [meId, targetId, targetId, meId]
      );
      await tx.query(
        `INSERT INTO blocks (blocker_id, blocked_id)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE blocker_id = blocker_id`,
        [meId, targetId]
      );
    });
    return { blocked: true, userId: Number(targetId) };
  }

  async function getUserPublicProfile(meId, targetId) {
    await ensureNotBlocked(meId, targetId);
    const rows = await db.query(
      `SELECT id, name, friend_code, daily_goal_ml, timezone, privacy_hide_from_rankings, privacy_followers_only
       FROM users WHERE id = ? LIMIT 1`,
      [targetId]
    );
    if (rows.length === 0) throw new NotFoundError('Usuário não encontrado.');
    const target = rows[0];

    const followRows = await db.query(
      'SELECT id FROM follows WHERE follower_id = ? AND following_id = ? LIMIT 1',
      [meId, targetId]
    );
    const isFollowing = followRows.length > 0;
    const isSelf = Number(meId) === Number(targetId);

    const muteRows = await db.query(
      'SELECT user_id FROM tap_mutes WHERE user_id = ? AND muted_user_id = ? LIMIT 1',
      [meId, targetId]
    );

    if (Boolean(target.privacy_followers_only) && !isFollowing && !isSelf) {
      return {
        id: Number(target.id),
        name: target.name,
        friendCode: target.friend_code ?? null,
        isFollowing,
        isTapMuted: muteRows.length > 0,
        privateProfile: true,
        today: null,
      };
    }

    const todayKey = dateKeyInTimezone(new Date(), target.timezone || 'America/Sao_Paulo');
    const sumRows = await db.query(
      'SELECT total_ml FROM daily_summaries WHERE user_id = ? AND consumed_date = ? LIMIT 1',
      [target.id, todayKey]
    );
    const consumedMl = Number(sumRows[0]?.total_ml ?? 0);
    const goalMl = Number(target.daily_goal_ml);

    return {
      id: Number(target.id),
      name: target.name,
      friendCode: target.friend_code ?? null,
      isFollowing,
      isTapMuted: muteRows.length > 0,
      privateProfile: false,
      today: {
        consumedMl,
        goalMl,
        percentage: computeUncappedPercentage(consumedMl, goalMl),
      },
    };
  }

  async function getFriendsRanking(meId) {
    const meRows = await db.query(
      'SELECT id, name, friend_code, daily_goal_ml, timezone, privacy_hide_from_rankings FROM users WHERE id = ? LIMIT 1',
      [meId]
    );
    if (meRows.length === 0) throw new NotFoundError('Usuário não encontrado.');
    const me = meRows[0];

    const followedUsers = await db.query(
      `SELECT u.id, u.name, u.friend_code, u.daily_goal_ml, u.timezone, u.privacy_hide_from_rankings
       FROM follows f
       INNER JOIN users u ON u.id = f.following_id
       WHERE f.follower_id = ?
         AND u.privacy_hide_from_rankings = 0
         AND NOT EXISTS (
           SELECT 1 FROM blocks b
           WHERE (b.blocker_id = ? AND b.blocked_id = u.id)
              OR (b.blocker_id = u.id AND b.blocked_id = ?)
         )`,
      [meId, meId, meId]
    );

    const candidates = [];
    if (!me.privacy_hide_from_rankings) {
      candidates.push(me);
    }
    candidates.push(...followedUsers);

    const entries = [];
    for (const u of candidates) {
      const dayKey = dateKeyInTimezone(new Date(), u.timezone || 'America/Sao_Paulo');
      const sumRows = await db.query(
        'SELECT total_ml FROM daily_summaries WHERE user_id = ? AND consumed_date = ? LIMIT 1',
        [u.id, dayKey]
      );
      const consumedMl = Number(sumRows[0]?.total_ml ?? 0);
      const goalMl = Number(u.daily_goal_ml);
      entries.push({
        userId: Number(u.id),
        name: u.name,
        friendCode: u.friend_code ?? null,
        consumedMl,
        goalMl,
        percentage: computeUncappedPercentage(consumedMl, goalMl),
        isMe: Number(u.id) === Number(meId),
      });
    }

    const ranking = rankEntriesByPercentage(entries);
    const myEntry = ranking.find((r) => r.isMe) ?? null;

    return {
      hiddenByPrivacy: Boolean(me.privacy_hide_from_rankings),
      myPosition: myEntry?.position ?? null,
      myPercentage: myEntry?.percentage ?? null,
      ranking,
    };
  }

  async function sendTap(meId, targetId) {
    if (Number(meId) === Number(targetId)) {
      throw new ValidationError('Você não pode enviar tapinha para si mesmo.');
    }
    await ensureNotBlocked(meId, targetId);

    const [meRows, targetRows] = await Promise.all([
      db.query('SELECT id, name, timezone FROM users WHERE id = ? LIMIT 1', [meId]),
      db.query('SELECT id, name, timezone FROM users WHERE id = ? LIMIT 1', [targetId]),
    ]);
    if (meRows.length === 0 || targetRows.length === 0) {
      throw new NotFoundError('Usuário não encontrado.');
    }
    const me = meRows[0];
    const target = targetRows[0];

    const muted = await db.query(
      'SELECT user_id FROM tap_mutes WHERE user_id = ? AND muted_user_id = ? LIMIT 1',
      [targetId, meId]
    );
    if (muted.length > 0) {
      throw new ForbiddenError('Este usuário silenciou tapinhas seus.');
    }

    const tapDate = dateKeyInTimezone(new Date(), target.timezone || 'America/Sao_Paulo');
    const existing = await db.query(
      'SELECT id FROM taps WHERE sender_id = ? AND receiver_id = ? AND tap_date = ? LIMIT 1',
      [meId, targetId, tapDate]
    );
    if (existing.length > 0) {
      throw new ConflictError('Você já mandou um tapinha para este amigo hoje.');
    }

    await db.query(
      'INSERT INTO taps (sender_id, receiver_id, tap_date) VALUES (?, ?, ?)',
      [meId, targetId, tapDate]
    );

    if (pushService) {
      await pushService.sendRemotePush(Number(targetId), {
        type: 'tap',
        title: `${me.name} mandou um tapinha 💧`,
        body: 'Bora tomar um gole de água agora?',
        data: { senderId: Number(meId) },
      });
    }

    return { sent: true, receiverId: Number(targetId), date: tapDate };
  }

  async function muteTaps(meId, senderId) {
    await db.query(
      `INSERT INTO tap_mutes (user_id, muted_user_id)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE user_id = user_id`,
      [meId, senderId]
    );
    return { muted: true, userId: Number(senderId) };
  }

  async function unmuteTaps(meId, senderId) {
    await db.query('DELETE FROM tap_mutes WHERE user_id = ? AND muted_user_id = ?', [meId, senderId]);
    return { muted: false, userId: Number(senderId) };
  }

  async function getAchievements(userId) {
    const userRows = await db.query(
      'SELECT id, daily_goal_ml, timezone FROM users WHERE id = ? LIMIT 1',
      [userId]
    );
    if (userRows.length === 0) throw new NotFoundError('Usuário não encontrado.');
    const user = userRows[0];
    const goalMl = Number(user.daily_goal_ml);
    const tz = user.timezone || 'America/Sao_Paulo';
    const todayKey = dateKeyInTimezone(new Date(), tz);
    const year = Number(todayKey.slice(0, 4));

    const [summaryRows, bottleRows, groupRows, unlockedRows] = await Promise.all([
      db.query('SELECT consumed_date, total_ml, records_count FROM daily_summaries WHERE user_id = ?', [userId]),
      db.query('SELECT id FROM bottles WHERE user_id = ? AND active = 1', [userId]),
      db.query('SELECT id FROM group_members WHERE user_id = ? LIMIT 1', [userId]),
      db.query('SELECT achievement_key, unlocked_at FROM user_achievements WHERE user_id = ?', [userId]),
    ]);

    const totalsMap = new Map();
    let totalRecords = 0;
    let anyGoalMet = false;
    for (const row of summaryRows) {
      const k = normalizeSqlDate(row.consumed_date);
      const ml = Number(row.total_ml);
      totalsMap.set(k, ml);
      totalRecords += Number(row.records_count ?? 0);
      if (ml >= goalMl) anyGoalMet = true;
    }

    const streakFreeze = computeStreakWithFreeze(totalsMap, goalMl, todayKey);
    const bestStreak = computeBestYearStreak(totalsMap, goalMl, year, todayKey);
    const yearStats = computeYearStats(totalsMap, goalMl, year, todayKey);
    const maxStreak = Math.max(streakFreeze.streak, bestStreak);

    const unlockedConditions = new Map([
      ['first_drop', totalRecords >= 1 || totalsMap.size >= 1],
      ['first_goal', anyGoalMet || yearStats.goalDays >= 1],
      ['streak_7', maxStreak >= 7],
      ['streak_30', maxStreak >= 30],
      ['first_bottle', bottleRows.length >= 1],
      ['bottles_10', bottleRows.length >= 10],
      ['first_group', groupRows.length >= 1],
    ]);

    const existingMap = new Map(
      unlockedRows.map((r) => [r.achievement_key, new Date(r.unlocked_at).toISOString()])
    );

    for (const item of ACHIEVEMENTS_CATALOG) {
      if (unlockedConditions.get(item.key) && !existingMap.has(item.key)) {
        await db.query(
          'INSERT IGNORE INTO user_achievements (user_id, achievement_key) VALUES (?, ?)',
          [userId, item.key]
        );
        existingMap.set(item.key, new Date().toISOString());
      }
    }

    return ACHIEVEMENTS_CATALOG.map((item) => ({
      ...item,
      unlocked: existingMap.has(item.key),
      unlockedAt: existingMap.get(item.key) ?? null,
    }));
  }

  async function getHomeHighlight(meId) {
    const meRows = await db.query(
      'SELECT id, name, daily_goal_ml, timezone, privacy_hide_from_rankings FROM users WHERE id = ? LIMIT 1',
      [meId]
    );
    if (meRows.length === 0) return null;
    const me = meRows[0];
    const myDayKey = dateKeyInTimezone(new Date(), me.timezone || 'America/Sao_Paulo');
    const mySumRows = await db.query(
      'SELECT total_ml FROM daily_summaries WHERE user_id = ? AND consumed_date = ? LIMIT 1',
      [meId, myDayKey]
    );
    const myMl = Number(mySumRows[0]?.total_ml ?? 0);

    // 1. Tenta comparação positiva com quem eu sigo
    const followedRows = await db.query(
      `SELECT u.id, u.name, u.timezone
       FROM follows f
       INNER JOIN users u ON u.id = f.following_id
       WHERE f.follower_id = ?
         AND u.privacy_hide_from_rankings = 0
         AND NOT EXISTS (
           SELECT 1 FROM blocks b
           WHERE (b.blocker_id = ? AND b.blocked_id = u.id)
              OR (b.blocker_id = u.id AND b.blocked_id = ?)
         )`,
      [meId, meId, meId]
    );

    const friendsToday = [];
    for (const friend of followedRows) {
      const fKey = dateKeyInTimezone(new Date(), friend.timezone || 'America/Sao_Paulo');
      const rows = await db.query(
        'SELECT total_ml FROM daily_summaries WHERE user_id = ? AND consumed_date = ? LIMIT 1',
        [friend.id, fKey]
      );
      friendsToday.push({
        userId: Number(friend.id),
        firstName: String(friend.name).split(/\s+/)[0],
        ml: Number(rows[0]?.total_ml ?? 0),
      });
    }

    const behindMe = friendsToday
      .filter((f) => myMl > f.ml)
      .sort((a, b) => b.ml - a.ml);
    if (behindMe.length > 0 && myMl > 0) {
      const target = behindMe[0];
      const diff = myMl - target.ml;
      return {
        kind: 'ahead',
        name: target.firstName,
        text: `Você bebeu ${diff} ml a mais que ${target.firstName} hoje`,
      };
    }

    const aheadOfMe = friendsToday
      .filter((f) => f.ml > myMl)
      .sort((a, b) => a.ml - b.ml);
    if (aheadOfMe.length > 0) {
      const target = aheadOfMe[0];
      const diff = target.ml - myMl;
      return {
        kind: 'chase',
        name: target.firstName,
        text: `Faltam ${diff} ml para passar ${target.firstName}`,
      };
    }

    // 2. Fallback: posição em grupo
    if (!me.privacy_hide_from_rankings) {
      const groupRows = await db.query(
        `SELECT g.id, g.name
         FROM group_members gm
         INNER JOIN \`groups\` g ON g.id = gm.group_id
         WHERE gm.user_id = ?
         ORDER BY gm.joined_at DESC
         LIMIT 1`,
        [meId]
      );
      if (groupRows.length > 0) {
        const group = groupRows[0];
        const members = await db.query(
          `SELECT u.id, u.name, u.daily_goal_ml, u.timezone
           FROM group_members gm
           INNER JOIN users u ON u.id = gm.user_id
           WHERE gm.group_id = ? AND u.privacy_hide_from_rankings = 0`,
          [group.id]
        );
        const entries = [];
        for (const m of members) {
          const mKey = dateKeyInTimezone(new Date(), m.timezone || 'America/Sao_Paulo');
          const sRows = await db.query(
            'SELECT total_ml FROM daily_summaries WHERE user_id = ? AND consumed_date = ? LIMIT 1',
            [m.id, mKey]
          );
          const ml = Number(sRows[0]?.total_ml ?? 0);
          entries.push({
            userId: Number(m.id),
            name: m.name,
            consumedMl: ml,
            percentage: computeUncappedPercentage(ml, Number(m.daily_goal_ml)),
          });
        }
        const ranked = rankEntriesByPercentage(entries);
        const mine = ranked.find((r) => r.userId === Number(meId));
        if (mine) {
          return {
            kind: 'group',
            name: group.name,
            text: `Você está em ${mine.position}º lugar no ${group.name}`,
          };
        }
      }
    }

    return null;
  }

  return {
    searchUsers,
    followUser,
    unfollowUser,
    listFollowers,
    listFollowing,
    blockUser,
    getUserPublicProfile,
    getFriendsRanking,
    getHomeHighlight,
    sendTap,
    muteTaps,
    unmuteTaps,
    getAchievements,
  };
}
