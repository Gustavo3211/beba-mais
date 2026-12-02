export const DEFAULT_SOCIAL_PUSH = {
  tap: false,
  groupInvite: true,
  competition: false,
  weeklySummary: false,
};

export function createReminderService(db) {
  async function getReminders(userId) {
    const rows = await db.query(
      'SELECT config_json, client_updated_at FROM user_reminders WHERE user_id = ? LIMIT 1',
      [userId]
    );
    if (rows.length === 0) return { config: null };
    const raw = rows[0].config_json;
    const config = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return { config };
  }

  /**
   * Sincronização Last-Write-Wins (LWW) comparando `updatedAt`.
   */
  async function syncReminders(userId, incomingConfig) {
    const incomingTime = Date.parse(incomingConfig.updatedAt) || Date.now();
    const incomingDate = new Date(incomingTime);

    const rows = await db.query(
      'SELECT config_json, client_updated_at FROM user_reminders WHERE user_id = ? LIMIT 1',
      [userId]
    );

    if (rows.length > 0) {
      const serverTime = new Date(rows[0].client_updated_at).getTime();
      if (Number.isFinite(serverTime) && serverTime > incomingTime) {
        const raw = rows[0].config_json;
        const serverConfig = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return { winner: 'server', config: serverConfig };
      }
    }

    const serialized = JSON.stringify(incomingConfig);
    await db.query(
      `INSERT INTO user_reminders (user_id, config_json, client_updated_at)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE
         config_json = VALUES(config_json),
         client_updated_at = VALUES(client_updated_at)`,
      [userId, serialized, incomingDate]
    );

    return { winner: 'client', config: incomingConfig };
  }

  return { getReminders, syncReminders };
}
