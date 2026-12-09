import { generateFriendCode } from '../utils/crypto.js';
import { dateKeyInTimezone, normalizeSqlDate, shiftDateKey } from '../utils/dates.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/errors.js';
import {
  computeUncappedPercentage,
  deriveCompetitionStatus,
  rankEntriesByPercentage,
} from '../utils/rankings.js';

function normalizeInviteCode(raw) {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

export function createGroupService(db, pushService = null, inboxService = null, streamManager = null) {
  function emitSocialUpdated(userId, reason) {
    if (userId === null || userId === undefined) return;
    streamManager?.emitToUser(userId, 'social.updated', {
      reason,
      timestamp: new Date().toISOString(),
    });
  }
  async function generateUniqueInviteCode(prefix = 'BEBA') {
    for (let i = 0; i < 12; i += 1) {
      const code = `${prefix}-${generateFriendCode(4)}`;
      const existing = await db.query('SELECT id FROM `groups` WHERE invite_code = ? LIMIT 1', [code]);
      if (existing.length === 0) return code;
    }
    throw new Error('Falha ao gerar código de convite.');
  }

  async function getGroupOrThrow(groupId) {
    const rows = await db.query('SELECT * FROM `groups` WHERE id = ? LIMIT 1', [groupId]);
    if (rows.length === 0) throw new NotFoundError('Grupo não encontrado.');
    return rows[0];
  }

  async function assertMembership(groupId, userId) {
    const rows = await db.query(
      'SELECT role FROM group_members WHERE group_id = ? AND user_id = ? LIMIT 1',
      [groupId, userId]
    );
    if (rows.length === 0) {
      throw new ForbiddenError('Você não faz parte deste grupo.');
    }
    return rows[0];
  }

  async function computeGroupRanking(groupId, period = 'day', meId = null) {
    const memberRows = await db.query(
      `SELECT u.id, u.name, u.friend_code, u.daily_goal_ml, u.timezone, u.privacy_hide_from_rankings, gm.role
       FROM group_members gm
       INNER JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = ?
       ORDER BY u.name ASC`,
      [groupId]
    );

    let collectiveConsumedMl = 0;
    let collectiveGoalMl = 0;
    const rankCandidates = [];

    for (const member of memberRows) {
      const tz = member.timezone || 'America/Sao_Paulo';
      const todayKey = dateKeyInTimezone(new Date(), tz);
      const goalMl = Number(member.daily_goal_ml);

      const todayRows = await db.query(
        'SELECT total_ml FROM daily_summaries WHERE user_id = ? AND consumed_date = ? LIMIT 1',
        [member.id, todayKey]
      );
      const todayMl = Number(todayRows[0]?.total_ml ?? 0);
      collectiveConsumedMl += todayMl;
      collectiveGoalMl += goalMl;

      if (member.privacy_hide_from_rankings) continue;

      let periodConsumedMl = todayMl;
      let periodPercentage = computeUncappedPercentage(todayMl, goalMl);

      if (period === 'week') {
        const weekStart = shiftDateKey(todayKey, -6);
        const weekRows = await db.query(
          `SELECT COALESCE(SUM(total_ml), 0) AS week_total
           FROM daily_summaries
           WHERE user_id = ? AND consumed_date BETWEEN ? AND ?`,
          [member.id, weekStart, todayKey]
        );
        periodConsumedMl = Number(weekRows[0]?.week_total ?? 0);
        periodPercentage = computeUncappedPercentage(periodConsumedMl, goalMl * 7);
      }

      rankCandidates.push({
        userId: Number(member.id),
        name: member.name,
        friendCode: member.friend_code ?? null,
        role: member.role,
        consumedMl: periodConsumedMl,
        goalMl: period === 'week' ? goalMl * 7 : goalMl,
        percentage: periodPercentage,
      });
    }

    const base = rankEntriesByPercentage(rankCandidates);
    const leader = base[0] ?? null;
    const myEntry = meId ? base.find((e) => e.userId === Number(meId)) ?? null : null;

    const ranking = base.map((entry) => ({
      ...entry,
      diffFromLeaderPct: leader ? leader.percentage - entry.percentage : 0,
      diffFromMePct: myEntry ? entry.percentage - myEntry.percentage : 0,
      diffFromMeMl: myEntry ? entry.consumedMl - myEntry.consumedMl : 0,
    }));

    return {
      members: memberRows.map((m) => ({
        userId: Number(m.id),
        name: m.name,
        friendCode: m.friend_code ?? null,
        role: m.role,
        online: (streamManager?.clientCount(m.id) ?? 0) > 0,
      })),
      ranking,
      collective: {
        consumedMl: collectiveConsumedMl,
        goalMl: collectiveGoalMl,
        percentage: computeUncappedPercentage(collectiveConsumedMl, collectiveGoalMl),
      },
    };
  }

  async function listMyGroups(userId) {
    const groupRows = await db.query(
      `SELECT g.id, g.name, g.invite_code, g.owner_id, gm.role
       FROM group_members gm
       INNER JOIN \`groups\` g ON g.id = gm.group_id
       WHERE gm.user_id = ?
       ORDER BY g.created_at DESC`,
      [userId]
    );

    const groups = [];
    for (const g of groupRows) {
      const { members, ranking } = await computeGroupRanking(g.id, 'day', userId);
      const myEntry = ranking.find((r) => r.userId === Number(userId));
      groups.push({
        id: Number(g.id),
        name: g.name,
        inviteCode: g.invite_code,
        ownerId: Number(g.owner_id),
        myRole: g.role,
        memberCount: members.length,
        myPosition: myEntry?.position ?? null,
      });
    }
    return groups;
  }

  async function createGroup(userId, { name, inviteCode }) {
    const cleanCode = inviteCode ? normalizeInviteCode(inviteCode) : await generateUniqueInviteCode();
    if (cleanCode.length < 3) {
      throw new ValidationError('Código de convite deve ter pelo menos 3 caracteres.');
    }

    const dup = await db.query('SELECT id FROM `groups` WHERE invite_code = ? LIMIT 1', [cleanCode]);
    if (dup.length > 0) {
      throw new ConflictError('Este código de convite já está em uso.');
    }

    const groupId = await db.withTransaction(async (tx) => {
      const res = await tx.query(
        'INSERT INTO `groups` (name, invite_code, owner_id) VALUES (?, ?, ?)',
        [name.trim(), cleanCode, userId]
      );
      await tx.query(
        'INSERT INTO group_members (group_id, user_id, role) VALUES (?, ?, ?)',
        [res.insertId, userId, 'owner']
      );
      return Number(res.insertId);
    });

    return getGroupDetail(userId, groupId, 'day');
  }

  async function joinGroup(userId, inviteCode) {
    const cleanCode = normalizeInviteCode(inviteCode);
    const rows = await db.query('SELECT * FROM `groups` WHERE invite_code = ? LIMIT 1', [cleanCode]);
    if (rows.length === 0) {
      throw new NotFoundError('Nenhum grupo encontrado com este código de convite.');
    }
    const group = rows[0];

    const existing = await db.query(
      'SELECT id FROM group_members WHERE group_id = ? AND user_id = ? LIMIT 1',
      [group.id, userId]
    );
    if (existing.length === 0) {
      await db.query(
        'INSERT INTO group_members (group_id, user_id, role) VALUES (?, ?, ?)',
        [group.id, userId, 'member']
      );
      await db.query(
        `UPDATE group_invites SET status = 'accepted', responded_at = NOW(3)
         WHERE group_id = ? AND invitee_id = ? AND status = 'pending'`,
        [group.id, userId]
      );

      if (Number(group.owner_id) !== Number(userId)) {
        const userRows = await db.query('SELECT name FROM users WHERE id = ? LIMIT 1', [userId]);
        const joinerName = userRows[0]?.name ?? 'Alguém';
        if (inboxService) {
          await inboxService.addAlert(Number(group.owner_id), {
            kind: 'group_joined',
            title: `Novo membro em ${group.name}`,
            body: `${joinerName} entrou no grupo.`,
            refType: 'group',
            refId: Number(group.id),
          });
        }
        if (pushService) {
          await pushService.sendRemotePush(Number(group.owner_id), {
            type: 'groupInvite',
            title: `Novo membro em ${group.name}`,
            body: `${joinerName} entrou no grupo usando o código ${group.invite_code}.`,
            data: { groupId: Number(group.id) },
          });
        }
      }
    }

    return getGroupDetail(userId, Number(group.id), 'day');
  }

  async function inviteUserToGroup(inviterId, groupId, targetUserId) {
    const group = await getGroupOrThrow(groupId);
    await assertMembership(groupId, inviterId);

    const targetRows = await db.query('SELECT id, name FROM users WHERE id = ? LIMIT 1', [targetUserId]);
    if (targetRows.length === 0) throw new NotFoundError('Usuário não encontrado.');

    const blocked = await db.query(
      `SELECT id FROM blocks
       WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
       LIMIT 1`,
      [inviterId, targetUserId, targetUserId, inviterId]
    );
    if (blocked.length > 0) {
      throw new ForbiddenError('Não é possível convidar este usuário.');
    }

    const alreadyMember = await db.query(
      'SELECT id FROM group_members WHERE group_id = ? AND user_id = ? LIMIT 1',
      [groupId, targetUserId]
    );
    if (alreadyMember.length > 0) {
      throw new ConflictError('Este usuário já faz parte do grupo.');
    }

    await db.query(
      `INSERT INTO group_invites (group_id, inviter_id, invitee_id, status, responded_at)
       VALUES (?, ?, ?, 'pending', NULL)
       ON DUPLICATE KEY UPDATE
         inviter_id = VALUES(inviter_id),
         status = 'pending',
         responded_at = NULL`,
      [groupId, inviterId, targetUserId]
    );

    if (pushService) {
      const inviterRows = await db.query('SELECT name FROM users WHERE id = ? LIMIT 1', [inviterId]);
      await pushService.sendRemotePush(Number(targetUserId), {
        type: 'groupInvite',
        title: `Convite para ${group.name}`,
        body: `${inviterRows[0]?.name ?? 'Um amigo'} convidou você para o grupo.`,
        data: { groupId: Number(groupId) },
      });
    }
    emitSocialUpdated(targetUserId, 'group_invite');

    return { invited: true, groupId: Number(groupId), userId: Number(targetUserId) };
  }

  async function respondGroupInvite(userId, inviteId, accept) {
    const rows = await db.query(
      `SELECT gi.*, g.name AS group_name
       FROM group_invites gi
       INNER JOIN \`groups\` g ON g.id = gi.group_id
       WHERE gi.id = ? AND gi.invitee_id = ? AND gi.status = 'pending'
       LIMIT 1`,
      [inviteId, userId]
    );
    if (rows.length === 0) {
      throw new NotFoundError('Convite de grupo não encontrado.');
    }
    const invite = rows[0];

    await db.withTransaction(async (tx) => {
      await tx.query(
        'UPDATE group_invites SET status = ?, responded_at = NOW(3) WHERE id = ?',
        [accept ? 'accepted' : 'declined', invite.id]
      );
      if (accept) {
        await tx.query(
          `INSERT IGNORE INTO group_members (group_id, user_id, role)
           VALUES (?, ?, 'member')`,
          [invite.group_id, userId]
        );
      }
    });

    emitSocialUpdated(invite.inviter_id, 'group_invite_responded');
    return {
      accepted: Boolean(accept),
      groupId: Number(invite.group_id),
      groupName: invite.group_name,
    };
  }

  async function getGroupDetail(userId, groupId, period = 'day') {
    const group = await getGroupOrThrow(groupId);
    const membership = await assertMembership(groupId, userId);
    const { members, ranking, collective } = await computeGroupRanking(groupId, period, userId);

    const todayKey = dateKeyInTimezone(new Date(), 'America/Sao_Paulo');
    const [compRows, pendingInviteRows] = await Promise.all([
      db.query(
        `SELECT c.id, c.title, c.start_date, c.end_date, c.status, c.frozen_at
         FROM competitions c
         WHERE c.group_id = ?
         ORDER BY c.start_date ASC, c.id DESC`,
        [groupId]
      ),
      db.query(
        `SELECT u.id AS user_id, u.name, u.friend_code
         FROM group_invites gi
         INNER JOIN users u ON u.id = gi.invitee_id
         WHERE gi.group_id = ? AND gi.status = 'pending'
         ORDER BY gi.created_at DESC`,
        [groupId]
      ),
    ]);

    const competitions = compRows.map((c) => {
      const startDate = normalizeSqlDate(c.start_date);
      const endDate = normalizeSqlDate(c.end_date);
      const status = c.frozen_at ? 'finished' : deriveCompetitionStatus(startDate, endDate, todayKey);
      return {
        id: Number(c.id),
        title: c.title,
        startDate,
        endDate,
        status,
      };
    });

    return {
      id: Number(group.id),
      name: group.name,
      inviteCode: group.invite_code,
      ownerId: Number(group.owner_id),
      isOwner: membership.role === 'owner' || Number(group.owner_id) === Number(userId),
      period,
      collective,
      members,
      ranking,
      competitions,
      pendingInvites: pendingInviteRows.map((p) => ({
        userId: Number(p.user_id),
        name: p.name,
        friendCode: p.friend_code ?? null,
      })),
    };
  }

  async function leaveGroup(userId, groupId) {
    const group = await getGroupOrThrow(groupId);
    await assertMembership(groupId, userId);

    await db.withTransaction(async (tx) => {
      await tx.query('DELETE FROM group_members WHERE group_id = ? AND user_id = ?', [groupId, userId]);
      const remaining = await tx.query(
        'SELECT user_id FROM group_members WHERE group_id = ? ORDER BY joined_at ASC LIMIT 1',
        [groupId]
      );
      if (remaining.length === 0) {
        await tx.query('DELETE FROM `groups` WHERE id = ?', [groupId]);
      } else if (Number(group.owner_id) === Number(userId)) {
        const nextOwnerId = Number(remaining[0].user_id);
        await tx.query('UPDATE `groups` SET owner_id = ? WHERE id = ?', [nextOwnerId, groupId]);
        await tx.query('UPDATE group_members SET role = ? WHERE group_id = ? AND user_id = ?', [
          'owner',
          groupId,
          nextOwnerId,
        ]);
      }
    });

    if (Number(group.owner_id) !== Number(userId)) {
      emitSocialUpdated(group.owner_id, 'group_member_left');
    }
    return { left: true, groupId: Number(groupId) };
  }

  async function removeMember(ownerId, groupId, targetUserId) {
    const group = await getGroupOrThrow(groupId);
    if (Number(group.owner_id) !== Number(ownerId)) {
      throw new ForbiddenError('Apenas o dono do grupo pode remover membros.');
    }
    if (Number(ownerId) === Number(targetUserId)) {
      throw new ValidationError('Use a opção sair do grupo para remover a si mesmo.');
    }
    const res = await db.query('DELETE FROM group_members WHERE group_id = ? AND user_id = ?', [
      groupId,
      targetUserId,
    ]);
    if (res.affectedRows === 0) {
      throw new NotFoundError('Membro não encontrado neste grupo.');
    }
    emitSocialUpdated(targetUserId, 'group_member_removed');
    return { removed: true, userId: Number(targetUserId) };
  }

  async function regenerateInviteCode(ownerId, groupId) {
    const group = await getGroupOrThrow(groupId);
    if (Number(group.owner_id) !== Number(ownerId)) {
      throw new ForbiddenError('Apenas o dono do grupo pode regenerar o código.');
    }
    const nextCode = await generateUniqueInviteCode();
    await db.query('UPDATE `groups` SET invite_code = ? WHERE id = ?', [nextCode, groupId]);
    return { inviteCode: nextCode };
  }

  return {
    listMyGroups,
    createGroup,
    joinGroup,
    inviteUserToGroup,
    respondGroupInvite,
    getGroupDetail,
    leaveGroup,
    removeMember,
    regenerateInviteCode,
  };
}
