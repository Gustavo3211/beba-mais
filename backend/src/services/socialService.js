import {
  computeBestYearStreak,
  computeCurrentStreak,
  computeYearStats,
  dateKeyInTimezone,
  normalizeSqlDate,
} from '../utils/dates.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../utils/errors.js';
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

export function createSocialService(db, pushService = null, inboxService = null, streamManager = null) {
  function emitSocialUpdated(userId, reason) {
    streamManager?.emitToUser(userId, 'social.updated', {
      reason,
      timestamp: new Date().toISOString(),
    });
  }

  // Online = está com o app aberto e conectado no canal SSE agora.
  function isOnline(userId) {
    return (streamManager?.clientCount(userId) ?? 0) > 0;
  }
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

  async function getFriendshipBetween(userA, userB) {
    const rows = await db.query(
      `SELECT id, requester_id, addressee_id, status
       FROM friendships
       WHERE (requester_id = ? AND addressee_id = ?)
          OR (requester_id = ? AND addressee_id = ?)
       LIMIT 1`,
      [userA, userB, userB, userA]
    );
    return rows[0] ?? null;
  }

  function mapFriendshipStatus(row, meId) {
    if (!row) return 'none';
    if (row.status === 'accepted') return 'friends';
    return Number(row.requester_id) === Number(meId) ? 'pending_sent' : 'pending_received';
  }

  async function getAcceptedFriendsRows(meId) {
    return db.query(
      `SELECT u.id, u.name, u.friend_code, u.daily_goal_ml, u.timezone, u.privacy_hide_from_rankings
       FROM friendships f
       INNER JOIN users u
         ON u.id = CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
       WHERE (f.requester_id = ? OR f.addressee_id = ?)
         AND f.status = 'accepted'
         AND NOT EXISTS (
           SELECT 1 FROM blocks b
           WHERE (b.blocker_id = ? AND b.blocked_id = u.id)
              OR (b.blocker_id = u.id AND b.blocked_id = ?)
         )
       ORDER BY u.name ASC`,
      [meId, meId, meId, meId, meId]
    );
  }

  async function searchUsers(meId, query) {
    const q = query.trim();
    if (!q) return [];
    const like = `%${q.toLowerCase()}%`;
    const codeExact = q.toUpperCase();

    const rows = await db.query(
      `SELECT u.id, u.name, u.friend_code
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

    const results = [];
    for (const r of rows) {
      const relation = await getFriendshipBetween(meId, r.id);
      results.push({
        id: Number(r.id),
        name: r.name,
        friendCode: r.friend_code ?? null,
        friendshipStatus: mapFriendshipStatus(relation, meId),
      });
    }
    return results;
  }

  async function sendFriendRequest(meId, targetId) {
    if (Number(meId) === Number(targetId)) {
      throw new ValidationError('Você não pode adicionar a si mesmo.');
    }
    const [meRows, targetRows] = await Promise.all([
      db.query('SELECT id, name FROM users WHERE id = ? LIMIT 1', [meId]),
      db.query('SELECT id, name FROM users WHERE id = ? LIMIT 1', [targetId]),
    ]);
    if (meRows.length === 0 || targetRows.length === 0) {
      throw new NotFoundError('Usuário não encontrado.');
    }
    await ensureNotBlocked(meId, targetId);

    const existing = await getFriendshipBetween(meId, targetId);
    if (existing) {
      if (existing.status === 'accepted') {
        return { status: 'friends', userId: Number(targetId) };
      }
      if (Number(existing.requester_id) === Number(targetId)) {
        // O outro já pediu amizade -> aceita automaticamente
        await db.query(
          `UPDATE friendships SET status = 'accepted', responded_at = NOW(3) WHERE id = ?`,
          [existing.id]
        );
        if (inboxService) {
          await inboxService.addAlert(targetId, {
            kind: 'friend_accepted',
            title: 'Amizade confirmada',
            body: `${meRows[0].name} aceitou seu pedido de amizade.`,
            refType: 'user',
            refId: Number(meId),
          });
        }
        emitSocialUpdated(targetId, 'friend_accepted');
        emitSocialUpdated(meId, 'friend_accepted');
        return { status: 'friends', userId: Number(targetId) };
      }
      return { status: 'pending_sent', userId: Number(targetId) };
    }

    await db.query(
      'INSERT INTO friendships (requester_id, addressee_id, status) VALUES (?, ?, ?)',
      [meId, targetId, 'pending']
    );

    if (pushService) {
      await pushService.sendRemotePush(Number(targetId), {
        type: 'groupInvite',
        title: 'Novo pedido de amizade',
        body: `${meRows[0].name} quer ser seu amigo no BEBA+.`,
        data: { userId: Number(meId) },
      });
    }
    emitSocialUpdated(targetId, 'friend_request');

    return { status: 'pending_sent', userId: Number(targetId) };
  }

  async function respondFriendRequest(meId, requesterId, accept) {
    const rows = await db.query(
      `SELECT id FROM friendships
       WHERE requester_id = ? AND addressee_id = ? AND status = 'pending'
       LIMIT 1`,
      [requesterId, meId]
    );
    if (rows.length === 0) {
      throw new NotFoundError('Pedido de amizade pendente não encontrado.');
    }

    if (accept) {
      await db.query(
        `UPDATE friendships SET status = 'accepted', responded_at = NOW(3) WHERE id = ?`,
        [rows[0].id]
      );
      const meRows = await db.query('SELECT name FROM users WHERE id = ? LIMIT 1', [meId]);
      if (inboxService && meRows[0]) {
        await inboxService.addAlert(requesterId, {
          kind: 'friend_accepted',
          title: 'Pedido de amizade aceito',
          body: `${meRows[0].name} agora é seu amigo no BEBA+.`,
          refType: 'user',
          refId: Number(meId),
        });
      }
      emitSocialUpdated(requesterId, 'friend_accepted');
      emitSocialUpdated(meId, 'friend_accepted');
      return { status: 'friends', userId: Number(requesterId) };
    }

    await db.query('DELETE FROM friendships WHERE id = ?', [rows[0].id]);
    emitSocialUpdated(requesterId, 'friend_declined');
    return { status: 'declined', userId: Number(requesterId) };
  }

  async function removeFriend(meId, targetId) {
    await db.query(
      `DELETE FROM friendships
       WHERE (requester_id = ? AND addressee_id = ?)
          OR (requester_id = ? AND addressee_id = ?)`,
      [meId, targetId, targetId, meId]
    );
    emitSocialUpdated(targetId, 'friend_removed');
    return { removed: true, userId: Number(targetId) };
  }

  async function listFriends(meId) {
    const rows = await getAcceptedFriendsRows(meId);
    return rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      friendCode: r.friend_code ?? null,
      online: isOnline(r.id),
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
        `DELETE FROM friendships
         WHERE (requester_id = ? AND addressee_id = ?)
            OR (requester_id = ? AND addressee_id = ?)`,
        [meId, targetId, targetId, meId]
      );
      await tx.query(
        'DELETE FROM group_invites WHERE (inviter_id = ? AND invitee_id = ?) OR (inviter_id = ? AND invitee_id = ?)',
        [meId, targetId, targetId, meId]
      );
      await tx.query(
        `INSERT INTO blocks (blocker_id, blocked_id)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE blocker_id = blocker_id`,
        [meId, targetId]
      );
    });
    emitSocialUpdated(targetId, 'user_blocked');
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

    const relation = await getFriendshipBetween(meId, targetId);
    const friendshipStatus = mapFriendshipStatus(relation, meId);
    const isFriend = friendshipStatus === 'friends';
    const isSelf = Number(meId) === Number(targetId);

    if (Boolean(target.privacy_followers_only) && !isFriend && !isSelf) {
      return {
        id: Number(target.id),
        name: target.name,
        friendCode: target.friend_code ?? null,
        friendshipStatus,
        privateProfile: true,
        online: isOnline(target.id),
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
      friendshipStatus,
      privateProfile: false,
      online: isOnline(target.id),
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

    const friendRows = await getAcceptedFriendsRows(meId);
    const visibleFriends = friendRows.filter((u) => !u.privacy_hide_from_rankings);

    const candidates = [];
    if (!me.privacy_hide_from_rankings) {
      candidates.push(me);
    }
    candidates.push(...visibleFriends);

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
        online: isOnline(u.id),
      });
    }

    const rankingBase = rankEntriesByPercentage(entries);
    const myEntry = rankingBase.find((r) => r.isMe) ?? null;
    const leader = rankingBase[0] ?? null;

    const ranking = rankingBase.map((entry) => ({
      ...entry,
      diffFromMePct: myEntry ? entry.percentage - myEntry.percentage : 0,
      diffFromMeMl: myEntry ? entry.consumedMl - myEntry.consumedMl : 0,
      diffFromLeaderPct: leader ? leader.percentage - entry.percentage : 0,
    }));

    let advantageText = null;
    if (myEntry && ranking.length > 1) {
      if (myEntry.position === 1) {
        const second = ranking[1];
        const diffPct = myEntry.percentage - second.percentage;
        const diffMl = myEntry.consumedMl - second.consumedMl;
        const secondFirst = second.name.split(/\s+/)[0];
        advantageText =
          diffPct > 0
            ? `Você lidera com +${diffPct}% sobre ${secondFirst}`
            : diffMl > 0
              ? `Você lidera com +${diffMl} ml sobre ${secondFirst}`
              : `Empatado em 1º lugar com ${secondFirst}`;
      } else if (leader) {
        const diffPct = leader.percentage - myEntry.percentage;
        const leaderFirst = leader.name.split(/\s+/)[0];
        advantageText = `Faltam ${diffPct}% para alcançar ${leaderFirst} (1º)`;
      }
    }

    return {
      hiddenByPrivacy: Boolean(me.privacy_hide_from_rankings),
      myPosition: myEntry?.position ?? null,
      myPercentage: myEntry?.percentage ?? null,
      advantageText,
      ranking,
    };
  }

  async function getFriendsConsumptionForDate(meId, dateKey) {
    const meRows = await db.query(
      'SELECT id, daily_goal_ml FROM users WHERE id = ? LIMIT 1',
      [meId]
    );
    if (meRows.length === 0) throw new NotFoundError('Usuário não encontrado.');

    const mySumRows = await db.query(
      'SELECT total_ml FROM daily_summaries WHERE user_id = ? AND consumed_date = ? LIMIT 1',
      [meId, dateKey]
    );
    const myMl = Number(mySumRows[0]?.total_ml ?? 0);

    const friends = await getAcceptedFriendsRows(meId);
    const items = [];
    for (const f of friends) {
      if (f.privacy_hide_from_rankings) continue;
      const sumRows = await db.query(
        'SELECT total_ml FROM daily_summaries WHERE user_id = ? AND consumed_date = ? LIMIT 1',
        [f.id, dateKey]
      );
      const consumedMl = Number(sumRows[0]?.total_ml ?? 0);
      const goalMl = Number(f.daily_goal_ml);
      items.push({
        userId: Number(f.id),
        name: f.name,
        friendCode: f.friend_code ?? null,
        consumedMl,
        goalMl,
        percentage: computeUncappedPercentage(consumedMl, goalMl),
        diffMlFromMe: myMl - consumedMl,
      });
    }

    items.sort((a, b) => b.consumedMl - a.consumedMl || a.name.localeCompare(b.name));
    return { date: dateKey, myMl, friends: items };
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

    const friendRows = await getAcceptedFriendsRows(meId);
    const friendsToday = [];
    for (const friend of friendRows) {
      if (friend.privacy_hide_from_rankings) continue;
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

    const behindMe = friendsToday.filter((f) => myMl > f.ml).sort((a, b) => b.ml - a.ml);
    if (behindMe.length > 0 && myMl > 0) {
      const target = behindMe[0];
      const diff = myMl - target.ml;
      return {
        kind: 'ahead',
        name: target.firstName,
        text: `${diff.toLocaleString('pt-BR')} ml a mais que ${target.firstName}`,
      };
    }

    const aheadOfMe = friendsToday.filter((f) => f.ml > myMl).sort((a, b) => a.ml - b.ml);
    if (aheadOfMe.length > 0) {
      const target = aheadOfMe[0];
      const diff = target.ml - myMl;
      return {
        kind: 'chase',
        name: target.firstName,
        text: `Faltam ${diff.toLocaleString('pt-BR')} ml para ${target.firstName}`,
      };
    }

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
            text: `${mine.position}º lugar no ${group.name}`,
          };
        }
      }
    }

    return null;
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

    const currentStreak = computeCurrentStreak(totalsMap, goalMl, todayKey);
    const bestStreak = computeBestYearStreak(totalsMap, goalMl, year, todayKey);
    const yearStats = computeYearStats(totalsMap, goalMl, year, todayKey);
    const maxStreak = Math.max(currentStreak, bestStreak);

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

  return {
    searchUsers,
    sendFriendRequest,
    respondFriendRequest,
    removeFriend,
    listFriends,
    blockUser,
    getUserPublicProfile,
    getFriendsRanking,
    getFriendsConsumptionForDate,
    getHomeHighlight,
    getAchievements,
  };
}
