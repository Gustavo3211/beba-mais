import { dateKeyInTimezone, normalizeSqlDate } from '../utils/dates.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../utils/errors.js';
import {
  computeCompetitionLeaderboard,
  computeUncappedPercentage,
  deriveCompetitionStatus,
} from '../utils/rankings.js';

function diffDays(startKey, endKey) {
  const a = Date.parse(`${startKey}T00:00:00Z`);
  const b = Date.parse(`${endKey}T00:00:00Z`);
  return Math.max(0, Math.round((b - a) / 86400000));
}

export function createCompetitionService(db, pushService = null, inboxService = null, streamManager = null) {
  function emitSocialUpdated(userId, reason) {
    if (userId === null || userId === undefined) return;
    streamManager?.emitToUser(userId, 'social.updated', {
      reason,
      timestamp: new Date().toISOString(),
    });
  }
  async function syncAndReadCompetition(compRow, todayKey, meId = null) {
    const startDate = normalizeSqlDate(compRow.start_date);
    const endDate = normalizeSqlDate(compRow.end_date);
    const derivedStatus = compRow.frozen_at
      ? 'finished'
      : deriveCompetitionStatus(startDate, endDate, todayKey);

    const totalDays = diffDays(startDate, endDate) + 1;
    const elapsedDays =
      derivedStatus === 'scheduled'
        ? 0
        : derivedStatus === 'finished'
          ? totalDays
          : Math.min(totalDays, diffDays(startDate, todayKey) + 1);

    const participantRows = await db.query(
      `SELECT cp.user_id, cp.invite_status, cp.final_avg_pct, cp.final_goal_days, cp.final_rank,
              u.name, u.friend_code, u.daily_goal_ml, u.privacy_hide_from_rankings
       FROM competition_participants cp
       INNER JOIN users u ON u.id = cp.user_id
       WHERE cp.competition_id = ?`,
      [compRow.id]
    );

    const acceptedRows = participantRows.filter((p) => p.invite_status !== 'pending');
    const pendingParticipants = participantRows
      .filter((p) => p.invite_status === 'pending')
      .map((p) => ({
        userId: Number(p.user_id),
        name: p.name,
        friendCode: p.friend_code ?? null,
      }));

    if (compRow.frozen_at) {
      const baseBoard = acceptedRows
        .slice()
        .sort((a, b) => (a.final_rank ?? 999) - (b.final_rank ?? 999))
        .map((p, idx) => ({
          position: Number(p.final_rank ?? idx + 1),
          userId: Number(p.user_id),
          name: p.name,
          online: (streamManager?.clientCount(p.user_id) ?? 0) > 0,
          avgPercentage: Number(p.final_avg_pct ?? 0),
          goalDays: Number(p.final_goal_days ?? 0),
          totalMl: 0,
          avgMlPerDay: 0,
          todayMl: 0,
          todayPct: 0,
        }));

      const leader = baseBoard[0] ?? null;
      const myEntry = meId ? baseBoard.find((s) => s.userId === Number(meId)) ?? null : null;
      const scoreboard = baseBoard.map((entry) => ({
        ...entry,
        diffFromLeaderPct: leader ? Math.round((leader.avgPercentage - entry.avgPercentage) * 10) / 10 : 0,
        diffFromMePct: myEntry ? Math.round((entry.avgPercentage - myEntry.avgPercentage) * 10) / 10 : 0,
      }));

      const winner =
        scoreboard.find((s) => s.userId === Number(compRow.winner_user_id)) ?? scoreboard[0] ?? null;

      return {
        status: 'finished',
        startDate,
        endDate,
        totalDays,
        elapsedDays,
        daysRemaining: 0,
        frozen: true,
        winner,
        pendingParticipants,
        scoreboard,
        myPosition: myEntry?.position ?? null,
        advantageText: buildAdvantageText(scoreboard, myEntry),
      };
    }

    const participantsData = [];
    const extraStats = new Map();
    for (const p of acceptedRows) {
      if (p.privacy_hide_from_rankings) continue;
      const sumRows = await db.query(
        `SELECT consumed_date, total_ml
         FROM daily_summaries
         WHERE user_id = ? AND consumed_date BETWEEN ? AND ?`,
        [p.user_id, startDate, endDate]
      );
      const totalsByDate = new Map();
      let totalMl = 0;
      for (const sr of sumRows) {
        const key = normalizeSqlDate(sr.consumed_date);
        const ml = Number(sr.total_ml);
        totalsByDate.set(key, ml);
        if (key <= todayKey) totalMl += ml;
      }
      const todayMl = totalsByDate.get(todayKey) ?? 0;
      const goalMl = Number(p.daily_goal_ml);
      extraStats.set(Number(p.user_id), {
        totalMl,
        avgMlPerDay: elapsedDays > 0 ? Math.round(totalMl / elapsedDays) : 0,
        todayMl,
        todayPct: computeUncappedPercentage(todayMl, goalMl),
      });
      participantsData.push({
        userId: Number(p.user_id),
        name: p.name,
        goalMl,
        totalsByDate,
      });
    }

    const baseBoard = computeCompetitionLeaderboard({
      startDate,
      endDate,
      todayDateKey: todayKey,
      participants: participantsData,
    }).map((entry) => ({
      ...entry,
      online: (streamManager?.clientCount(entry.userId) ?? 0) > 0,
      ...(extraStats.get(entry.userId) ?? { totalMl: 0, avgMlPerDay: 0, todayMl: 0, todayPct: 0 }),
    }));

    const leader = baseBoard[0] ?? null;
    const myEntry = meId ? baseBoard.find((s) => s.userId === Number(meId)) ?? null : null;
    const scoreboard = baseBoard.map((entry) => ({
      ...entry,
      diffFromLeaderPct: leader ? Math.round((leader.avgPercentage - entry.avgPercentage) * 10) / 10 : 0,
      diffFromMePct: myEntry ? Math.round((entry.avgPercentage - myEntry.avgPercentage) * 10) / 10 : 0,
    }));
    const advantageText = buildAdvantageText(scoreboard, myEntry);

    if (derivedStatus === 'finished') {
      const winner = scoreboard[0] ?? null;
      await db.withTransaction(async (tx) => {
        await tx.query(
          `UPDATE competitions
           SET status = 'finished', winner_user_id = ?, frozen_at = NOW(3)
           WHERE id = ? AND frozen_at IS NULL`,
          [winner?.userId ?? null, compRow.id]
        );
        for (const entry of scoreboard) {
          await tx.query(
            `UPDATE competition_participants
             SET final_avg_pct = ?, final_goal_days = ?, final_rank = ?
             WHERE competition_id = ? AND user_id = ?`,
            [entry.avgPercentage, entry.goalDays, entry.position, compRow.id, entry.userId]
          );
        }
      });

      if (winner) {
        for (const p of acceptedRows) {
          if (inboxService) {
            await inboxService.addAlert(Number(p.user_id), {
              kind: 'competition_finished',
              title: `Competição encerrada: ${compRow.title}`,
              body: `Vencedor: ${winner.name} com média de ${winner.avgPercentage}% da meta.`,
              refType: 'competition',
              refId: Number(compRow.id),
            });
          }
          if (pushService) {
            await pushService.sendRemotePush(Number(p.user_id), {
              type: 'competition',
              title: `Competição encerrada: ${compRow.title}`,
              body: `Vencedor: ${winner.name} com média de ${winner.avgPercentage}% da meta!`,
              data: { competitionId: Number(compRow.id) },
            });
          }
        }
      }

      return {
        status: 'finished',
        startDate,
        endDate,
        totalDays,
        elapsedDays,
        daysRemaining: 0,
        frozen: true,
        winner,
        pendingParticipants,
        scoreboard,
        myPosition: myEntry?.position ?? null,
        advantageText,
      };
    }

    if (derivedStatus !== compRow.status) {
      await db.query('UPDATE competitions SET status = ? WHERE id = ?', [derivedStatus, compRow.id]);
    }

    const daysRemaining =
      derivedStatus === 'active'
        ? diffDays(todayKey, endDate) + 1
        : diffDays(todayKey, startDate);

    return {
      status: derivedStatus,
      startDate,
      endDate,
      totalDays,
      elapsedDays,
      daysRemaining,
      frozen: false,
      winner: null,
      pendingParticipants,
      scoreboard,
      myPosition: myEntry?.position ?? null,
      advantageText,
    };
  }

  function buildAdvantageText(scoreboard, myEntry) {
    if (!myEntry || scoreboard.length < 2) return null;
    if (myEntry.position === 1) {
      const second = scoreboard[1];
      const diff = Math.round((myEntry.avgPercentage - second.avgPercentage) * 10) / 10;
      const name = second.name.split(/\s+/)[0];
      return diff > 0
        ? `Você lidera com +${diff}% sobre ${name}`
        : `Empatado em 1º com ${name}`;
    }
    const leader = scoreboard[0];
    const gap = Math.round((leader.avgPercentage - myEntry.avgPercentage) * 10) / 10;
    const name = leader.name.split(/\s+/)[0];
    return `Faltam ${gap}% para alcançar ${name} (1º)`;
  }

  async function listCompetitions(userId) {
    const todayKey = dateKeyInTimezone(new Date(), 'America/Sao_Paulo');
    const rows = await db.query(
      `SELECT DISTINCT c.*, g.name AS group_name
       FROM competitions c
       LEFT JOIN \`groups\` g ON g.id = c.group_id
       INNER JOIN competition_participants cp ON cp.competition_id = c.id
       WHERE cp.user_id = ? AND cp.invite_status = 'accepted'
       ORDER BY c.start_date DESC, c.id DESC`,
      [userId]
    );

    const items = [];
    for (const row of rows) {
      const computed = await syncAndReadCompetition(row, todayKey, userId);
      items.push({
        id: Number(row.id),
        title: row.title,
        groupId: row.group_id ? Number(row.group_id) : null,
        groupName: row.group_name ?? null,
        startDate: computed.startDate,
        endDate: computed.endDate,
        status: computed.status,
        totalDays: computed.totalDays,
        elapsedDays: computed.elapsedDays,
        daysRemaining: computed.daysRemaining,
        myPosition: computed.myPosition,
        advantageText: computed.advantageText,
        participantsCount: computed.scoreboard.length,
        winnerName: computed.winner?.name ?? null,
      });
    }
    return items;
  }

  async function createCompetition(
    userId,
    { title, startDate, endDate, groupId = null, participantIds = [] }
  ) {
    if (startDate > endDate) {
      throw new ValidationError('A data de início deve ser anterior ou igual à data de término.');
    }

    const invitees = new Set();

    if (groupId) {
      const mem = await db.query(
        'SELECT id FROM group_members WHERE group_id = ? AND user_id = ? LIMIT 1',
        [groupId, userId]
      );
      if (mem.length === 0) {
        throw new ForbiddenError('Você precisa participar do grupo para criar uma competição nele.');
      }
      const members = await db.query('SELECT user_id FROM group_members WHERE group_id = ?', [groupId]);
      for (const m of members) {
        if (Number(m.user_id) !== Number(userId)) invitees.add(Number(m.user_id));
      }
    } else {
      for (const pid of participantIds) {
        if (Number.isInteger(pid) && pid > 0 && Number(pid) !== Number(userId)) {
          invitees.add(Number(pid));
        }
      }
    }

    const todayKey = dateKeyInTimezone(new Date(), 'America/Sao_Paulo');
    const initialStatus = deriveCompetitionStatus(startDate, endDate, todayKey);

    const compId = await db.withTransaction(async (tx) => {
      const res = await tx.query(
        `INSERT INTO competitions (title, creator_id, group_id, start_date, end_date, status)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [title.trim(), userId, groupId, startDate, endDate, initialStatus]
      );
      await tx.query(
        `INSERT INTO competition_participants (competition_id, user_id, invite_status)
         VALUES (?, ?, 'accepted')`,
        [res.insertId, userId]
      );
      for (const pid of invitees) {
        await tx.query(
          `INSERT IGNORE INTO competition_participants (competition_id, user_id, invite_status)
           VALUES (?, ?, 'pending')`,
          [res.insertId, pid]
        );
      }
      return Number(res.insertId);
    });

    if (pushService) {
      for (const pid of invitees) {
        await pushService.sendRemotePush(pid, {
          type: 'competition',
          title: `Convite: ${title.trim()}`,
          body: `Você foi convidado para uma competição (${startDate} até ${endDate}).`,
          data: { competitionId: compId },
        });
      }
    }
    for (const pid of invitees) {
      emitSocialUpdated(pid, 'competition_invite');
    }

    return getCompetitionDetail(userId, compId);
  }

  async function respondCompetitionInvite(userId, competitionId, accept) {
    const rows = await db.query(
      `SELECT cp.id, c.title, c.creator_id
       FROM competition_participants cp
       INNER JOIN competitions c ON c.id = cp.competition_id
       WHERE cp.competition_id = ? AND cp.user_id = ? AND cp.invite_status = 'pending'
       LIMIT 1`,
      [competitionId, userId]
    );
    if (rows.length === 0) {
      throw new NotFoundError('Convite para competição não encontrado.');
    }

    if (accept) {
      await db.query(
        `UPDATE competition_participants SET invite_status = 'accepted' WHERE id = ?`,
        [rows[0].id]
      );
      emitSocialUpdated(rows[0].creator_id, 'competition_invite_responded');
      return { accepted: true, competitionId: Number(competitionId), title: rows[0].title };
    }

    await db.query('DELETE FROM competition_participants WHERE id = ?', [rows[0].id]);
    emitSocialUpdated(rows[0].creator_id, 'competition_invite_responded');
    return { accepted: false, competitionId: Number(competitionId), title: rows[0].title };
  }

  async function inviteParticipants(userId, competitionId, userIds) {
    const rows = await db.query('SELECT * FROM competitions WHERE id = ? LIMIT 1', [competitionId]);
    if (rows.length === 0) throw new NotFoundError('Competição não encontrada.');
    const comp = rows[0];
    if (Number(comp.creator_id) !== Number(userId)) {
      throw new ForbiddenError('Apenas o criador pode convidar participantes.');
    }
    if (comp.frozen_at || comp.status === 'finished') {
      throw new ValidationError('Não é possível convidar após o encerramento.');
    }

    let invitedCount = 0;
    for (const pid of userIds) {
      if (!Number.isInteger(pid) || pid <= 0 || Number(pid) === Number(userId)) continue;
      const res = await db.query(
        `INSERT IGNORE INTO competition_participants (competition_id, user_id, invite_status)
         VALUES (?, ?, 'pending')`,
        [competitionId, pid]
      );
      if (res.affectedRows > 0) {
        invitedCount += 1;
        emitSocialUpdated(pid, 'competition_invite');
      }
    }
    return { invitedCount };
  }

  async function getCompetitionDetail(userId, competitionId) {
    const rows = await db.query(
      `SELECT c.*, g.name AS group_name
       FROM competitions c
       LEFT JOIN \`groups\` g ON g.id = c.group_id
       WHERE c.id = ? LIMIT 1`,
      [competitionId]
    );
    if (rows.length === 0) throw new NotFoundError('Competição não encontrada.');
    const comp = rows[0];

    const accessRows = await db.query(
      'SELECT invite_status FROM competition_participants WHERE competition_id = ? AND user_id = ? LIMIT 1',
      [competitionId, userId]
    );
    const inGroup = comp.group_id
      ? (
          await db.query(
            'SELECT id FROM group_members WHERE group_id = ? AND user_id = ? LIMIT 1',
            [comp.group_id, userId]
          )
        ).length > 0
      : false;

    if (accessRows.length === 0 && Number(comp.creator_id) !== Number(userId) && !inGroup) {
      throw new ForbiddenError('Você não participa desta competição.');
    }

    const todayKey = dateKeyInTimezone(new Date(), 'America/Sao_Paulo');
    const computed = await syncAndReadCompetition(comp, todayKey, userId);
    const isCreator = Number(comp.creator_id) === Number(userId);

    return {
      id: Number(comp.id),
      title: comp.title,
      creatorId: Number(comp.creator_id),
      groupId: comp.group_id ? Number(comp.group_id) : null,
      groupName: comp.group_name ?? null,
      isCreator,
      myInviteStatus: accessRows[0]?.invite_status ?? null,
      canEdit: isCreator && computed.status === 'scheduled',
      ...computed,
    };
  }

  async function updateCompetition(userId, competitionId, { title, startDate, endDate }) {
    const rows = await db.query('SELECT * FROM competitions WHERE id = ? LIMIT 1', [competitionId]);
    if (rows.length === 0) throw new NotFoundError('Competição não encontrada.');
    const comp = rows[0];

    if (Number(comp.creator_id) !== Number(userId)) {
      throw new ForbiddenError('Apenas o criador pode editar esta competição.');
    }

    const todayKey = dateKeyInTimezone(new Date(), 'America/Sao_Paulo');
    const currentStart = normalizeSqlDate(comp.start_date);
    const currentEnd = normalizeSqlDate(comp.end_date);
    const currentStatus = comp.frozen_at
      ? 'finished'
      : deriveCompetitionStatus(currentStart, currentEnd, todayKey);

    if (currentStatus !== 'scheduled') {
      throw new ValidationError('Só é possível editar uma competição antes de ela começar.');
    }

    const nextTitle = title ? title.trim() : comp.title;
    const nextStart = startDate ?? currentStart;
    const nextEnd = endDate ?? currentEnd;
    if (nextStart > nextEnd) {
      throw new ValidationError('A data de início deve ser anterior ou igual à data de término.');
    }

    const nextStatus = deriveCompetitionStatus(nextStart, nextEnd, todayKey);
    await db.query(
      'UPDATE competitions SET title = ?, start_date = ?, end_date = ?, status = ? WHERE id = ?',
      [nextTitle, nextStart, nextEnd, nextStatus, competitionId]
    );

    return getCompetitionDetail(userId, competitionId);
  }

  async function deleteCompetition(userId, competitionId) {
    const rows = await db.query('SELECT creator_id FROM competitions WHERE id = ? LIMIT 1', [
      competitionId,
    ]);
    if (rows.length === 0) throw new NotFoundError('Competição não encontrada.');
    if (Number(rows[0].creator_id) !== Number(userId)) {
      throw new ForbiddenError('Apenas o criador pode excluir esta competição.');
    }
    const participantRows = await db.query(
      'SELECT user_id FROM competition_participants WHERE competition_id = ?',
      [competitionId]
    );
    await db.query('DELETE FROM competitions WHERE id = ?', [competitionId]);
    for (const p of participantRows) {
      if (Number(p.user_id) !== Number(userId)) {
        emitSocialUpdated(p.user_id, 'competition_deleted');
      }
    }
    return { deleted: true, id: Number(competitionId) };
  }

  return {
    listCompetitions,
    createCompetition,
    respondCompetitionInvite,
    inviteParticipants,
    getCompetitionDetail,
    updateCompetition,
    deleteCompetition,
  };
}
