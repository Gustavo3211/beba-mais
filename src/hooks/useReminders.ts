import { useCallback, useEffect, useRef, useState } from 'react';

import {
  createDefaultReminderSettings,
  loadReminderSettings,
  registerRemotePushToken,
  saveReminderSettingsLocal,
  syncNotifications,
  syncRemindersWithServer,
} from '../notifications';
import { AppState, ReminderSettings } from '../types';

export function useReminders(token: string | null, appState: AppState | null) {
  const [reminders, setReminders] = useState<ReminderSettings>(createDefaultReminderSettings);
  const [loading, setLoading] = useState(true);
  const remindersRef = useRef(reminders);
  remindersRef.current = reminders;

  useEffect(() => {
    let active = true;
    loadReminderSettings().then(async (local) => {
      if (!active) return;
      setReminders(local);
      setLoading(false);
      if (token) {
        registerRemotePushToken(token).catch(() => {});
        const merged = await syncRemindersWithServer(token, local);
        if (!active) return;
        setReminders(merged);
        if (appState) syncNotifications(appState, merged);
      }
    });
    return () => {
      active = false;
    };
  }, [token]);

  const updateReminders = useCallback(
    async (updater: (prev: ReminderSettings) => ReminderSettings) => {
      const next: ReminderSettings = {
        ...updater(remindersRef.current),
        updatedAt: new Date().toISOString(),
      };
      setReminders(next);
      await saveReminderSettingsLocal(next);
      if (appState) {
        syncNotifications(appState, next);
      }
      if (token) {
        syncRemindersWithServer(token, next).catch(() => {});
      }
    },
    [appState, token]
  );

  return { reminders, loading, updateReminders };
}
