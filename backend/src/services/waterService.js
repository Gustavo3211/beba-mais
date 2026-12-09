import { createExternalRecordId } from '../utils/crypto.js';
import {
  computeBestYearStreak,
  computeCurrentStreak,
  computeStreakWithFreeze,
  computeYearStats,
  dateKeyInTimezone,
  daysInMonth,
  normalizeSqlDate,
  pad2,
  toIsoTimestamp,
} from '../utils/dates.js';
import { NotFoundError, ValidationError } from '../utils/errors.js';

function mapWaterRecord(row) {
  return {
    id: row.external_id,
    date: normalizeSqlDate(row.consumed_date),
    amount: Number(row.amount_ml),
    timestamp: toIsoTimestamp(row.recorded_at),
    source: row.source,
    fountainCode: row.fountain_code ?? null,
    bottleId: row.bottle_id ? Number(row.bottle_id) : null,
    bottleName: row.bottle_name ?? null,
    dispenserId: row.dispenser_id ?? null,
  };
}

export function createWaterService(db, streamManager) {
  /**
   * Avisa amigos e colegas de grupo que alguém bebeu água, para o ranking
   * deles atualizar na hora via SSE (sem polling pesado). Custo: 1 query
   * indexada por registro; falha aqui nunca quebra o registro em si.
   */
  function emitSocialUpdatedToPeers(userId) {
    if (!streamManager || userId === null || userId === undefined) return;
    void (async () => {
      try {
        const rows = await db.query(
          `SELECT DISTINCT peer_id AS user_id FROM (
             SELECT CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END AS peer_id
             FROM friendships f
             WHERE (f.requester_id = ? OR f.addressee_id = ?) AND f.status = 'accepted'
             UNION
             SELECT gm2.user_id AS peer_id
             FROM group_members gm1
             INNER JOIN group_members gm2 ON gm2.group_id = gm1.group_id
             WHERE gm1.user_id = ?
           ) peers
           WHERE peer_id <> ?`,
          [userId, userId, userId, userId, userId]
        );
        for (const row of rows) {
          streamManager.emitToUser(row.user_id, 'social.updated', {
            reason: 'friend_water_recorded',
            userId: Number(userId),
            timestamp: new Date().toISOString(),
          });
        }
      } catch {
        // silêncio: ranking se atualiza no polling de fallback do app
      }
    })();
  }

  async function getUserOrThrow(queryable, userId) {
    const rows = await queryable.query(
      'SELECT id, name, daily_goal_ml, default_cup_ml, timezone, last_seen_at FROM users WHERE id = ? LIMIT 1',
      [userId]
    );
    if (rows.length === 0) throw new NotFoundError('Usuário não encontrado.');
    return rows[0];
  }

  async function resolveUserByNfcOrId(queryable, { nfcTagUid, userId }) {
    if (userId) {
      return getUserOrThrow(queryable, userId);
    }
    if (nfcTagUid) {
      const rows = await queryable.query(
        'SELECT id, name, daily_goal_ml, default_cup_ml, timezone, last_seen_at FROM users WHERE nfc_tag_uid = ? LIMIT 1',
        [nfcTagUid.trim()]
      );
      if (rows.length === 0) {
        throw new NotFoundError(`Nenhum usuário vinculado à tag NFC "${nfcTagUid}".`);
      }
      return rows[0];
    }
    throw new ValidationError('Informe nfcTagUid ou userId para identificar o usuário (RF02).');
  }

  async function loadDayTotalsMap(queryable, userId) {
    const rows = await queryable.query(
      'SELECT consumed_date, total_ml FROM daily_summaries WHERE user_id = ? ORDER BY consumed_date ASC',
      [userId]
    );
    const map = new Map();
    for (const row of rows) {
      map.set(normalizeSqlDate(row.consumed_date), Number(row.total_ml));
    }
    return map;
  }

  async function insertIntakeTx(
    tx,
    {
      userId = null,
      nfcTagUid = null,
      fountain = null,
      bottleId = null,
      bottleName = null,
      dispenserId = null,
      amountMl,
      source = 'iot',
      timestamp,
      dateOverride = null,
      idempotencyKey = null,
    }
  ) {
    if (idempotencyKey) {
      const existingRows = await tx.query(
        `SELECT wr.*, f.code AS fountain_code, b.name AS bottle_name
         FROM water_records wr
         LEFT JOIN fountains f ON f.id = wr.fountain_id
         LEFT JOIN bottles b ON b.id = wr.bottle_id
         WHERE wr.idempotency_key = ? LIMIT 1`,
        [idempotencyKey]
      );
      if (existingRows.length > 0) {
        const existing = existingRows[0];
        const user = await getUserOrThrow(tx, existing.user_id);
        return { user, record: mapWaterRecord(existing), deduplicated: true };
      }
    }

    const user = await resolveUserByNfcOrId(tx, { nfcTagUid, userId });
    const consumedDate = dateOverride ?? dateKeyInTimezone(timestamp, user.timezone || 'America/Sao_Paulo');
    const externalId = idempotencyKey && /^r-[a-z0-9-]+$/i.test(idempotencyKey) ? idempotencyKey.slice(0, 64) : createExternalRecordId(timestamp);
    const amount = Math.round(amountMl);

    let resolvedBottleName = bottleName;
    if (bottleId && !resolvedBottleName) {
      const bottleRows = await tx.query('SELECT name FROM bottles WHERE id = ? LIMIT 1', [bottleId]);
      if (bottleRows.length > 0) resolvedBottleName = bottleRows[0].name;
    }

    await tx.query(
      `INSERT INTO water_records
         (external_id, user_id, fountain_id, bottle_id, dispenser_id, amount_ml, source, nfc_tag_uid, idempotency_key, consumed_date, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        externalId,
        user.id,
        fountain ? fountain.id : null,
        bottleId,
        dispenserId,
        amount,
        source,
        nfcTagUid ? nfcTagUid.trim() : null,
        idempotencyKey,
        consumedDate,
        timestamp,
      ]
    );

    await tx.query(
      `INSERT INTO daily_summaries (user_id, consumed_date, total_ml, records_count)
       VALUES (?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE
         total_ml = total_ml + VALUES(total_ml),
         records_count = records_count + 1`,
      [user.id, consumedDate, amount]
    );

    return {
      user,
      deduplicated: false,
      record: {
        id: externalId,
        date: consumedDate,
        amount,
        timestamp: timestamp.toISOString(),
        source,
        fountainCode: fountain ? fountain.code : null,
        bottleId: bottleId ?? null,
        bottleName: resolvedBottleName ?? null,
        dispenserId: dispenserId ?? null,
      },
    };
  }

  /**
   * Registra uma ingestão de água (via IoT ESP32 ou manual no app).
   * Atualiza `water_records` e `daily_summaries` atomicamente e notifica o app via SSE (< 5s, RNF02).
   */
  async function recordWaterIntake({
    userId = null,
    nfcTagUid = null,
    fountain = null,
    bottleId = null,
    bottleName = null,
    dispenserId = null,
    amountMl,
    source = 'iot',
    recordedAt = null,
    dateOverride = null,
    idempotencyKey = null,
  }) {
    const timestamp = recordedAt ? new Date(recordedAt) : new Date();
    if (Number.isNaN(timestamp.getTime())) {
      throw new ValidationError('Timestamp recordedAt inválido.');
    }

    const result = await db.withTransaction(async (tx) => {
      const inserted = await insertIntakeTx(tx, {
        userId,
        nfcTagUid,
        fountain,
        bottleId,
        bottleName,
        dispenserId,
        amountMl,
        source,
        timestamp,
        dateOverride,
        idempotencyKey,
      });

      if (!inserted.deduplicated && fountain) {
        await tx.query('UPDATE fountains SET last_heartbeat_at = ? WHERE id = ?', [timestamp, fountain.id]);
      }

      return inserted;
    });

    const summary = await getProgressSnapshot(result.user.id, result.record.date, result.user);

    if (!result.deduplicated && streamManager) {
      streamManager.emitToUser(result.user.id, 'water.recorded', {
        record: result.record,
        progress: summary,
      });
      emitSocialUpdatedToPeers(result.user.id);
    }

    return {
      deduplicated: result.deduplicated,
      record: result.record,
      progress: summary,
    };
  }

  /**
   * Fluxo de bebedouro por garrafa NFC (/api/v1/dispensers/fill).
   */
  async function recordDispenserFill({ dispenserId, tagUid, ml, eventId = null }) {
    const normalizedTag = tagUid.trim().toUpperCase();
    const bottles = await db.query(
      'SELECT id, user_id, name, tag_uid FROM bottles WHERE tag_uid = ? AND active = 1 LIMIT 1',
      [normalizedTag]
    );
    if (bottles.length === 0) {
      throw new NotFoundError(`Tag NFC "${normalizedTag}" não está vinculada a nenhuma garrafa ativa.`);
    }
    const bottle = bottles[0];

    return recordWaterIntake({
      userId: Number(bottle.user_id),
      nfcTagUid: normalizedTag,
      bottleId: Number(bottle.id),
      bottleName: bottle.name,
      dispenserId: dispenserId.trim(),
      amountMl: ml,
      source: 'dispenser',
      idempotencyKey: eventId ?? null,
    });
  }

  /**
   * Registro em lote de múltiplos pacotes IoT (RNF03 - alta escalabilidade / buffer offline).
   */
  async function recordBatchIntake(fountain, events) {
    const processed = [];
    const affectedUsers = new Set();

    await db.withTransaction(async (tx) => {
      await tx.query('UPDATE fountains SET last_heartbeat_at = NOW(3) WHERE id = ?', [fountain.id]);

      for (const event of events) {
        const timestamp = event.recordedAt ? new Date(event.recordedAt) : new Date();
        if (Number.isNaN(timestamp.getTime())) {
          throw new ValidationError('Timestamp recordedAt inválido no lote.');
        }

        const inserted = await insertIntakeTx(tx, {
          userId: event.userId ?? null,
          nfcTagUid: event.nfcTagUid ?? null,
          fountain,
          amountMl: event.amountMl,
          source: 'iot',
          timestamp,
          idempotencyKey: event.idempotencyKey ?? null,
        });

        processed.push({ deduplicated: inserted.deduplicated, record: inserted.record });
        if (!inserted.deduplicated) {
          affectedUsers.add(Number(inserted.user.id));
        }
      }
    });

    if (streamManager) {
      for (const userId of affectedUsers) {
        const dashboard = await getDashboard(userId);
        streamManager.emitToUser(userId, 'water.batch_recorded', {
          today: dashboard.today,
          streak: dashboard.streak,
        });
        emitSocialUpdatedToPeers(userId);
      }
    }

    return {
      totalReceived: events.length,
      insertedCount: processed.filter((p) => !p.deduplicated).length,
      deduplicatedCount: processed.filter((p) => p.deduplicated).length,
      items: processed,
    };
  }

  async function getProgressSnapshot(userId, targetDateKey = null, preloadedUser = null) {
    const user = preloadedUser ?? (await getUserOrThrow(db, userId));
    const goalMl = Number(user.daily_goal_ml);
    const todayKey = dateKeyInTimezone(new Date(), user.timezone || 'America/Sao_Paulo');
    const dayKey = targetDateKey ?? todayKey;

    const totalsMap = await loadDayTotalsMap(db, userId);
    const consumedMl = totalsMap.get(dayKey) ?? 0;
    const currentStreak = computeCurrentStreak(totalsMap, goalMl, todayKey);

    return {
      date: dayKey,
      consumedMl,
      goalMl,
      remainingMl: Math.max(0, goalMl - consumedMl),
      percentage: Math.min(100, Math.round((consumedMl / goalMl) * 100)),
      goalMet: consumedMl >= goalMl,
      currentStreak,
    };
  }

  async function getDashboard(userId) {
    const user = await getUserOrThrow(db, userId);
    const goalMl = Number(user.daily_goal_ml);
    const tz = user.timezone || 'America/Sao_Paulo';
    const todayKey = dateKeyInTimezone(new Date(), tz);
    const currentYear = Number(todayKey.slice(0, 4));

    const [totalsMap, todayRows, deviceRows] = await Promise.all([
      loadDayTotalsMap(db, userId),
      db.query(
        `SELECT wr.*, f.code AS fountain_code, b.name AS bottle_name
         FROM water_records wr
         LEFT JOIN fountains f ON f.id = wr.fountain_id
         LEFT JOIN bottles b ON b.id = wr.bottle_id
         WHERE wr.user_id = ? AND wr.consumed_date = ?
         ORDER BY wr.recorded_at DESC`,
        [userId, todayKey]
      ),
      db.query(
        `SELECT f.code, f.name, f.location, ud.paired_at
         FROM user_devices ud
         INNER JOIN fountains f ON f.id = ud.fountain_id
         WHERE ud.user_id = ?
         ORDER BY ud.paired_at DESC`,
        [userId]
      ),
    ]);

    const consumedMl = totalsMap.get(todayKey) ?? 0;
    const freezeInfo = computeStreakWithFreeze(totalsMap, goalMl, todayKey);
    const bestStreak = computeBestYearStreak(totalsMap, goalMl, currentYear, todayKey);

    return {
      today: {
        date: todayKey,
        consumedMl,
        goalMl,
        remainingMl: Math.max(0, goalMl - consumedMl),
        percentage: Math.min(100, Math.round((consumedMl / goalMl) * 100)),
        goalMet: consumedMl >= goalMl,
      },
      streak: {
        current: freezeInfo.streak,
        bestYear: bestStreak,
        freezeAvailable: freezeInfo.freezeAvailable,
        freezeUsedThisWeek: freezeInfo.freezeUsedThisWeek,
      },
      settings: {
        goal: goalMl,
        defaultCup: Number(user.default_cup_ml),
      },
      records: todayRows.map(mapWaterRecord),
      devices: deviceRows.map((d) => ({
        code: d.code,
        name: d.name,
        location: d.location,
        addedAt: toIsoTimestamp(d.paired_at),
      })),
    };
  }

  async function listRecords(userId, { date, from, to, limit = 100 }) {
    const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 500);
    if (date) {
      const rows = await db.query(
        `SELECT wr.*, f.code AS fountain_code, b.name AS bottle_name
         FROM water_records wr
         LEFT JOIN fountains f ON f.id = wr.fountain_id
         LEFT JOIN bottles b ON b.id = wr.bottle_id
         WHERE wr.user_id = ? AND wr.consumed_date = ?
         ORDER BY wr.recorded_at DESC
         LIMIT ?`,
        [userId, date, safeLimit]
      );
      return rows.map(mapWaterRecord);
    }

    if (from && to) {
      const rows = await db.query(
        `SELECT wr.*, f.code AS fountain_code, b.name AS bottle_name
         FROM water_records wr
         LEFT JOIN fountains f ON f.id = wr.fountain_id
         LEFT JOIN bottles b ON b.id = wr.bottle_id
         WHERE wr.user_id = ? AND wr.consumed_date BETWEEN ? AND ?
         ORDER BY wr.recorded_at DESC
         LIMIT ?`,
        [userId, from, to, safeLimit]
      );
      return rows.map(mapWaterRecord);
    }

    const rows = await db.query(
      `SELECT wr.*, f.code AS fountain_code, b.name AS bottle_name
       FROM water_records wr
       LEFT JOIN fountains f ON f.id = wr.fountain_id
       LEFT JOIN bottles b ON b.id = wr.bottle_id
       WHERE wr.user_id = ?
       ORDER BY wr.recorded_at DESC
       LIMIT ?`,
      [userId, safeLimit]
    );
    return rows.map(mapWaterRecord);
  }

  async function syncOfflineRecords(userId, items) {
    const user = await getUserOrThrow(db, userId);
    const results = [];
    let insertedCount = 0;
    let deduplicatedCount = 0;

    await db.withTransaction(async (tx) => {
      for (const item of items) {
        const timestamp = item.recordedAt ? new Date(item.recordedAt) : new Date();
        if (Number.isNaN(timestamp.getTime())) {
          throw new ValidationError('Timestamp recordedAt inválido na sincronização.');
        }

        const inserted = await insertIntakeTx(tx, {
          userId: user.id,
          amountMl: item.amountMl,
          source: item.source ?? 'manual',
          bottleId: item.bottleId ?? null,
          timestamp,
          dateOverride: item.date ?? null,
          idempotencyKey: item.idempotencyKey,
        });

        results.push({ deduplicated: inserted.deduplicated, record: inserted.record });
        if (inserted.deduplicated) deduplicatedCount += 1;
        else insertedCount += 1;
      }
    });

    const dashboard = await getDashboard(userId);
    if (insertedCount > 0 && streamManager) {
      streamManager.emitToUser(userId, 'water.batch_recorded', {
        today: dashboard.today,
        streak: dashboard.streak,
      });
      emitSocialUpdatedToPeers(userId);
    }

    return {
      insertedCount,
      deduplicatedCount,
      items: results,
      dashboard,
    };
  }

  async function updateRecordByExternalId(userId, externalId, { amountMl }) {
    const nextAmount = Math.round(amountMl);
    const updated = await db.withTransaction(async (tx) => {
      const rows = await tx.query(
        `SELECT wr.*, f.code AS fountain_code, b.name AS bottle_name
         FROM water_records wr
         LEFT JOIN fountains f ON f.id = wr.fountain_id
         LEFT JOIN bottles b ON b.id = wr.bottle_id
         WHERE wr.user_id = ? AND wr.external_id = ? LIMIT 1`,
        [userId, externalId]
      );
      if (rows.length === 0) {
        throw new NotFoundError('Registro de água não encontrado.');
      }

      const target = rows[0];
      const consumedDate = normalizeSqlDate(target.consumed_date);
      const prevAmount = Number(target.amount_ml);
      const delta = nextAmount - prevAmount;

      await tx.query('UPDATE water_records SET amount_ml = ? WHERE id = ?', [nextAmount, target.id]);
      if (delta !== 0) {
        await tx.query(
          `UPDATE daily_summaries
           SET total_ml = GREATEST(0, CAST(total_ml AS SIGNED) + ?)
           WHERE user_id = ? AND consumed_date = ?`,
          [delta, userId, consumedDate]
        );
      }

      return mapWaterRecord({ ...target, amount_ml: nextAmount });
    });

    const progress = await getProgressSnapshot(userId, updated.date);
    if (streamManager) {
      streamManager.emitToUser(userId, 'water.updated', { record: updated, progress });
      emitSocialUpdatedToPeers(userId);
    }
    return { record: updated, progress };
  }

  async function deleteRecordByExternalId(userId, externalId) {
    const deleted = await db.withTransaction(async (tx) => {
      const rows = await tx.query(
        'SELECT id, external_id, amount_ml, consumed_date FROM water_records WHERE user_id = ? AND external_id = ? LIMIT 1',
        [userId, externalId]
      );
      if (rows.length === 0) {
        throw new NotFoundError('Registro de água não encontrado.');
      }
      const target = rows[0];
      const consumedDate = normalizeSqlDate(target.consumed_date);
      const amount = Number(target.amount_ml);

      await tx.query('DELETE FROM water_records WHERE id = ?', [target.id]);
      await tx.query(
        `UPDATE daily_summaries
         SET total_ml = GREATEST(0, CAST(total_ml AS SIGNED) - ?),
             records_count = GREATEST(0, CAST(records_count AS SIGNED) - 1)
         WHERE user_id = ? AND consumed_date = ?`,
        [amount, userId, consumedDate]
      );
      await tx.query(
        'DELETE FROM daily_summaries WHERE user_id = ? AND consumed_date = ? AND records_count = 0',
        [userId, consumedDate]
      );

      return { id: target.external_id, date: consumedDate, amount };
    });

    const progress = await getProgressSnapshot(userId, deleted.date);
    if (streamManager) {
      streamManager.emitToUser(userId, 'water.deleted', { deleted, progress });
      emitSocialUpdatedToPeers(userId);
    }
    return { deleted, progress };
  }

  async function undoLastToday(userId) {
    const user = await getUserOrThrow(db, userId);
    const todayKey = dateKeyInTimezone(new Date(), user.timezone || 'America/Sao_Paulo');

    const rows = await db.query(
      `SELECT external_id FROM water_records
       WHERE user_id = ? AND consumed_date = ?
       ORDER BY recorded_at DESC, id DESC
       LIMIT 1`,
      [userId, todayKey]
    );

    if (rows.length === 0) {
      throw new NotFoundError('Nenhum registro hoje para desfazer.');
    }

    return deleteRecordByExternalId(userId, rows[0].external_id);
  }

  /**
   * RF04: Calendário indicando visualmente os dias em que a meta de água foi atingida.
   */
  async function getCalendar(userId, year, month) {
    const user = await getUserOrThrow(db, userId);
    const goalMl = Number(user.daily_goal_ml);
    const startDate = `${year}-${pad2(month)}-01`;
    const totalDays = daysInMonth(year, month);
    const endDate = `${year}-${pad2(month)}-${pad2(totalDays)}`;

    const rows = await db.query(
      `SELECT consumed_date, total_ml, records_count
       FROM daily_summaries
       WHERE user_id = ? AND consumed_date BETWEEN ? AND ?
       ORDER BY consumed_date ASC`,
      [userId, startDate, endDate]
    );

    const byDate = new Map();
    for (const row of rows) {
      byDate.set(normalizeSqlDate(row.consumed_date), {
        totalMl: Number(row.total_ml),
        recordsCount: Number(row.records_count),
      });
    }

    const days = [];
    for (let day = 1; day <= totalDays; day += 1) {
      const date = `${year}-${pad2(month)}-${pad2(day)}`;
      const entry = byDate.get(date);
      const totalMl = entry?.totalMl ?? 0;
      days.push({
        date,
        totalMl,
        recordsCount: entry?.recordsCount ?? 0,
        goalMl,
        goalMet: totalMl >= goalMl,
        percentage: Math.min(100, Math.round((totalMl / goalMl) * 100)),
      });
    }

    return {
      year,
      month,
      goalMl,
      daysGoalMet: days.filter((d) => d.goalMet).length,
      days,
    };
  }

  async function getStats(userId, yearInput = null) {
    const user = await getUserOrThrow(db, userId);
    const goalMl = Number(user.daily_goal_ml);
    const tz = user.timezone || 'America/Sao_Paulo';
    const todayKey = dateKeyInTimezone(new Date(), tz);
    const year = yearInput ?? Number(todayKey.slice(0, 4));
    const totalsMap = await loadDayTotalsMap(db, userId);

    const stats = computeYearStats(totalsMap, goalMl, year, todayKey);
    const currentStreak = computeCurrentStreak(totalsMap, goalMl, todayKey);
    const bestYearStreak = computeBestYearStreak(totalsMap, goalMl, year, todayKey);

    return {
      ...stats,
      goalMl,
      currentStreak,
      bestYearStreak,
    };
  }

  return {
    recordWaterIntake,
    recordDispenserFill,
    recordBatchIntake,
    syncOfflineRecords,
    updateRecordByExternalId,
    getDashboard,
    listRecords,
    deleteRecordByExternalId,
    undoLastToday,
    getCalendar,
    getStats,
  };
}
