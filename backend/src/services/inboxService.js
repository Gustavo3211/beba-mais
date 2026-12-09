import { normalizeSqlDate, toIsoTimestamp } from '../utils/dates.js';

export function createInboxService(db, streamManager = null) {
  async function addAlert(userId, { kind, title, body, refType = null, refId = null }) {
    try {
      await db.query(
        `INSERT INTO notifications_inbox (user_id, kind, title, body, ref_type, ref_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [userId, kind, title, body, refType, refId]
      );
      // Avisa o app aberto na hora (sem precisar fechar/abrir).
      streamManager?.emitToUser(userId, 'social.updated', {
        reason: kind,
        timestamp: new Date().toISOString(),
      });
    } catch {
      // Não interrompe fluxo principal se falhar gravação de aviso
    }
  }

  async function getInbox(userId) {
    const [friendRows, groupRows, compRows, alertRows] = await Promise.all([
      db.query(
        `SELECT f.id, f.requester_id, f.created_at, u.name, u.friend_code
         FROM friendships f
         INNER JOIN users u ON u.id = f.requester_id
         WHERE f.addressee_id = ? AND f.status = 'pending'
           AND NOT EXISTS (
             SELECT 1 FROM blocks b
             WHERE (b.blocker_id = ? AND b.blocked_id = u.id)
                OR (b.blocker_id = u.id AND b.blocked_id = ?)
           )
         ORDER BY f.created_at DESC`,
        [userId, userId, userId]
      ),
      db.query(
        `SELECT gi.id, gi.group_id, gi.created_at, g.name AS group_name, u.name AS inviter_name
         FROM group_invites gi
         INNER JOIN \`groups\` g ON g.id = gi.group_id
         INNER JOIN users u ON u.id = gi.inviter_id
         WHERE gi.invitee_id = ? AND gi.status = 'pending'
         ORDER BY gi.created_at DESC`,
        [userId]
      ),
      db.query(
        `SELECT cp.id, cp.competition_id, cp.joined_at, c.title, c.start_date, c.end_date,
                u.name AS creator_name, g.name AS group_name
         FROM competition_participants cp
         INNER JOIN competitions c ON c.id = cp.competition_id
         INNER JOIN users u ON u.id = c.creator_id
         LEFT JOIN \`groups\` g ON g.id = c.group_id
         WHERE cp.user_id = ? AND cp.invite_status = 'pending'
         ORDER BY cp.joined_at DESC`,
        [userId]
      ),
      db.query(
        `SELECT id, kind, title, body, ref_type, ref_id, read_at, created_at
         FROM notifications_inbox
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 25`,
        [userId]
      ),
    ]);

    const friendRequests = friendRows.map((r) => ({
      id: Number(r.id),
      userId: Number(r.requester_id),
      name: r.name,
      friendCode: r.friend_code ?? null,
      createdAt: toIsoTimestamp(r.created_at),
    }));

    const groupInvites = groupRows.map((r) => ({
      id: Number(r.id),
      groupId: Number(r.group_id),
      groupName: r.group_name,
      inviterName: r.inviter_name,
      createdAt: toIsoTimestamp(r.created_at),
    }));

    const competitionInvites = compRows.map((r) => ({
      id: Number(r.id),
      competitionId: Number(r.competition_id),
      title: r.title,
      startDate: normalizeSqlDate(r.start_date),
      endDate: normalizeSqlDate(r.end_date),
      creatorName: r.creator_name,
      groupName: r.group_name ?? null,
      createdAt: toIsoTimestamp(r.joined_at),
    }));

    const alerts = alertRows.map((r) => ({
      id: Number(r.id),
      kind: r.kind,
      title: r.title,
      body: r.body,
      refType: r.ref_type ?? null,
      refId: r.ref_id ? Number(r.ref_id) : null,
      read: r.read_at !== null,
      createdAt: toIsoTimestamp(r.created_at),
    }));

    const unreadAlerts = alerts.filter((a) => !a.read).length;
    const unreadCount =
      friendRequests.length + groupInvites.length + competitionInvites.length + unreadAlerts;

    return {
      unreadCount,
      friendRequests,
      groupInvites,
      competitionInvites,
      alerts,
    };
  }

  async function markAlertsRead(userId) {
    await db.query(
      'UPDATE notifications_inbox SET read_at = NOW(3) WHERE user_id = ? AND read_at IS NULL',
      [userId]
    );
    return { ok: true };
  }

  return { addAlert, getInbox, markAlertsRead };
}
