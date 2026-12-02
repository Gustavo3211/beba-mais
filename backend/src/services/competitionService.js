import { dateKeyInTimezone, normalizeSqlDate } from '../utils/dates.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../utils/errors.js';
import { computeCompetitionLeaderboard, deriveCompetitionStatus } from '../utils/rankings.js';

function diffDaysInclusive(startKey, endKey) {
  const a = Date.parse(`${startKey}T00:00:00Z`);
  const b = Date.parse(`${endKey}T00:00:00Z`);
  return Math.max(0, Math.round((b - a) / 86400000));
}

export function createCompetitionService(db, pushService = null) {
  async function syncAndReadCompetition(compRow, todayKey) {
    const startDate = normalizeSqlDate(compRow.start_date);
    const endDate = normalizeSqlDate(compRow.end_date);
    const derivedStatus = compRow.frozen_at
      ? 'finished'
      : deriveCompetitionStatus(startDate, endDate, todayKey);

    const participantRows = await db.query(
      `SELECT cp.user_id, cp.final_avg_pct, cp.final_goal_days, cp.final_rank,
              u.name, u.daily_goal_ml, u.privacy_hide_from_rankings
       FROM competition_participants cp
       INNER JOIN users u ON u.id = cp.user_id
       WHERE cp.competition_id = ?`,
      [compRow.id]
    );

    if (compRow.frozen_at) {
      const scoreboard = participantRows
        .slice()
        .sort((a, b) => (a.final_rank ?? 999) - (b.final_rank ?? 999))
        .map((p, idx) => ({
          position: Number(p.final_rank ?? idx + 1),
          userId: Number(p.user_id),
          name: p.name,
          avgPercentage: Number(p.final_avg_pct ?? 0),
          goalDays: Number(p.final_goal_days ?? 0),
        }));
      const winner =
        scoreboard.find((s) => s.userId === Number(compRow.winner_user_id)) ?? scoreboard[0] ?? null;

      return {
        status: 'finished',
        startDate,
        endDate,
        daysRemaining: 0,
        frozen: true,
        winner,
        scoreboard,
      };
    }

    const participantsData = [];
    for (const p of participantRows) {
      if (p.privacy_hide_from_rankings) continue;
      const sumRows = await db.query(
        `SELECT consumed_date, total_ml
         FROM daily_summaries
         WHERE user_id = ? AND consumed_date BETWEEN ? AND ?`,
        [p.user_id, startDate, endDate]
      );
      const totalsByDate = new Map();
      for (const sr of sumRows) {
        totalsByDate.set(normalizeSqlDate(sr.consumed_date), Number(sr.total_ml));
      }
      participantsData.push({
        userId: Number(p.user_id),
        name: p.name,
        goalMl: Number(p.daily_goal_ml),
        totalsByDate,
      });
    }

    const scoreboard = computeCompetitionLeaderboard({
      startDate,
      endDate,
      todayDateKey: todayKey,
      participants: participantsData,
    });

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

      if (pushService && winner) {
        for (const p of participantRows) {
          await pushService.sendRemotePush(Number(p.user_id), {
            type: 'competition',
            title: `Competição encerrada: ${compRow.title}`,
            body: `Vencedor: ${winner.name} com média de ${winner.avgPercentage}% da meta!`,
            data: { competitionId: Number(compRow.id) },
          });
        }
      }

      return {
        status: 'finished',
        startDate,
        endDate,
        daysRemaining: 0,
        frozen: true,
        winner,
        scoreboard,
      };
    }

    if (derivedStatus !== compRow.status) {
      await db.query('UPDATE competitions SET status = ? WHERE id = ?', [derivedStatus, compRow.id]);
    }

    const daysRemaining =
      derivedStatus === 'active'
        ? diffDaysInclusive(todayKey, endDate) + 1
        : diffDaysInclusive(todayKey, startDate);

    return {
      status: derivedStatus,
      startDate,
      endDate,
      daysRemaining,
      frozen: false,
      winner: null,
      scoreboard,
    };
  }

  async function listCompetitions(userId) {
    const todayKey = dateKeyInTimezone(new Date(), 'America/Sao_Paulo');
    const rows = await db.query(
      `SELECT DISTINCT c.*, g.name AS group_name
       FROM competitions c
       LEFT JOIN \`groups\` g ON g.id = c.group_id
       LEFT JOIN competition_participants cp ON cp.competition_id = c.id
       WHERE c.creator_id = ? OR cp.user_id = ?
       ORDER BY c.start_date DESC, c.id DESC`,
      [userId, userId]
    );

    const items = [];
    for (const row of rows) {
      const computed = await syncAndReadCompetition(row, todayKey);
      const myEntry = computed.scoreboard.find((s) => s.userId === Number(userId));
      items.push({
        id: Number(row.id),
        title: row.title,
        groupId: row.group_id ? Number(row.group_id) : null,
        groupName: row.group_name ?? null,
        startDate: computed.startDate,
        endDate: computed.endDate,
        status: computed.status,
        daysRemaining: computed.daysRemaining,
        myPosition: myEntry?.position ?? null,
        winnerName: computed.winner?.name ?? null,
      });
    }
    return items;
  }

  async function createCompetition(userId, { title, startDate, endDate, groupId = null, participantIds = [] }) {
    if (startDate > endDate) {
      throw new ValidationError('A data de início deve ser anterior ou igual à data de término.');
    }

    const participantSet = new Set([Number(userId)]);

    if (groupId) {
      const mem = await db.query(
        'SELECT id FROM group_members WHERE group_id = ? AND user_id = ? LIMIT 1',
        [groupId, userId]
      );
      if (mem.length === 0) {
        throw new ForbiddenError('Você precisa participar do grupo para criar uma competição nele.');
      }
      const members = await db.query('SELECT user_id FROM group_members WHERE group_id = ?', [groupId]);
      for (const m of members) participantSet.add(Number(m.user_id));
    } else {
      for (const pid of participantIds) {
        if (Number.isInteger(pid) && pid > 0) participantSet.add(Number(pid));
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
      for (const pid of participantSet) {
        await tx.query(
          'INSERT IGNORE INTO competition_participants (competition_id, user_id) VALUES (?, ?)',
          [res.insertId, pid]
        );
      }
      return Number(res.insertId);
    });

    if (pushService && initialStatus === 'active') {
      for (const pid of participantSet) {
        if (pid === Number(userId)) continue;
        await pushService.sendRemotePush(pid, {
          type: 'competition',
          title: `Nova competição: ${title.trim()}`,
          body: `O desafio já começou e vai até ${endDate}!`,
          data: { competitionId: compId },
        });
      }
    }

    return getCompetitionDetail(userId, compId);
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
      'SELECT id FROM competition_participants WHERE competition_id = ? AND user_id = ? LIMIT 1',
      [competitionId, userId]
    );
    if (accessRows.length === 0 && Number(comp.creator_id) !== Number(userId)) {
      throw new ForbiddenError('Você não participa desta competição.');
    }

    const todayKey = dateKeyInTimezone(new Date(), 'America/Sao_Paulo');
    const computed = await syncAndReadCompetition(comp, todayKey);
    const isCreator = Number(comp.creator_id) === Number(userId);

    return {
      id: Number(comp.id),
      title: comp.title,
      creatorId: Number(comp.creator_id),
      groupId: comp.group_id ? Number(comp.group_id) : null,
      groupName: comp.group_name ?? null,
      isCreator,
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

  return {
    listCompetitions,
    createCompetition,
    getCompetitionDetail,
    updateCompetition,
  };
}
