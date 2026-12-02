import { dateKeyInTimezone, shiftDateKey } from '../utils/dates.js';
import { DEFAULT_SOCIAL_PUSH } from './reminderService.js';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

export function createPushService(db, { fetchImpl = globalThis.fetch } = {}) {
  async function registerToken(userId, { token, platform = 'unknown' }) {
    const cleanToken = token.trim();
    await db.query(
      `INSERT INTO push_tokens (user_id, expo_push_token, platform)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE
         user_id = VALUES(user_id),
         platform = VALUES(platform)`,
      [userId, cleanToken, platform]
    );
    return { registered: true };
  }

  async function removeToken(userId, token) {
    await db.query('DELETE FROM push_tokens WHERE user_id = ? AND expo_push_token = ?', [
      userId,
      token.trim(),
    ]);
    return { removed: true };
  }

  async function isPushTypeEnabled(userId, type) {
    const rows = await db.query(
      'SELECT config_json FROM user_reminders WHERE user_id = ? LIMIT 1',
      [userId]
    );
    if (rows.length === 0) {
      return Boolean(DEFAULT_SOCIAL_PUSH[type]);
    }
    const raw = rows[0].config_json;
    const config = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const socialPush = config?.socialPush ?? DEFAULT_SOCIAL_PUSH;
    return Boolean(socialPush[type]);
  }

  async function sendRemotePush(userId, { type, title, body, data = {} }) {
    try {
      const allowed = await isPushTypeEnabled(userId, type);
      if (!allowed) return { sent: 0, skipped: 'disabled_by_user' };

      const tokenRows = await db.query(
        'SELECT expo_push_token FROM push_tokens WHERE user_id = ?',
        [userId]
      );
      if (tokenRows.length === 0) return { sent: 0, skipped: 'no_tokens' };

      const messages = tokenRows.map((row) => ({
        to: row.expo_push_token,
        sound: 'default',
        title,
        body,
        data: { type, ...data },
      }));

      await fetchImpl(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(messages),
      });

      return { sent: messages.length };
    } catch {
      // Falha silenciosa conforme requisito
      return { sent: 0, failedSilently: true };
    }
  }

  async function runWeeklySummariesIfSunday(now = new Date()) {
    const users = await db.query('SELECT id, name, timezone, daily_goal_ml FROM users');
    let sentUsers = 0;

    for (const user of users) {
      try {
        const tz = user.timezone || 'America/Sao_Paulo';
        const todayKey = dateKeyInTimezone(now, tz);
        const dayOfWeek = new Date(`${todayKey}T12:00:00Z`).getUTCDay();
        if (dayOfWeek !== 0) continue; // Somente domingo

        const existing = await db.query(
          'SELECT week_key FROM weekly_push_logs WHERE user_id = ? AND week_key = ? LIMIT 1',
          [user.id, todayKey]
        );
        if (existing.length > 0) continue;

        const weekStart = shiftDateKey(todayKey, -6);
        const sumRows = await db.query(
          `SELECT COALESCE(SUM(total_ml), 0) AS week_total
           FROM daily_summaries
           WHERE user_id = ? AND consumed_date BETWEEN ? AND ?`,
          [user.id, weekStart, todayKey]
        );
        const weekTotalMl = Number(sumRows[0]?.week_total ?? 0);
        const litres = (weekTotalMl / 1000).toFixed(1).replace('.', ',');

        const res = await sendRemotePush(Number(user.id), {
          type: 'weeklySummary',
          title: 'Seu resumo da semana 💧',
          body: `Você registrou ${litres} L nos últimos 7 dias. Continue no seu ritmo!`,
          data: { weekStart, weekEnd: todayKey },
        });

        await db.query(
          'INSERT IGNORE INTO weekly_push_logs (user_id, week_key) VALUES (?, ?)',
          [user.id, todayKey]
        );
        if (res.sent > 0) sentUsers += 1;
      } catch {
        // Falha silenciosa por usuário
      }
    }

    return { sentUsers };
  }

  return {
    registerToken,
    removeToken,
    sendRemotePush,
    runWeeklySummariesIfSunday,
  };
}
