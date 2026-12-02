import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { apiRequest } from './api/client';
import { dateKey, dayTotal, pad2, timeFormat } from './logic';
import {
  AppState,
  AutomaticRuleConfig,
  AutomaticRuleId,
  ReminderSettings,
  WaterRecord,
} from './types';

export const IDLE_HOURS = 2;
export const CRITICAL_HOURS = 5;
export const MUTED_DAYS = 7;

const MIN_GAP_MS = 45 * 60 * 1000;
const HABIT_LOOKBACK_DAYS = 30;
const REMINDER_SETTINGS_KEY = 'beba-plus-reminder-settings-v1';
const IGNORED_STREAK_KEY = 'beba-plus-ignored-streak-v1';
const HYDRATION_CATEGORY_ID = 'hydration_reminder';

export const DEFAULT_AUTOMATIC_RULES: Record<AutomaticRuleId, AutomaticRuleConfig> = {
  idle: {
    enabled: true,
    value: IDLE_HOURS,
    title: 'Hora de um gole 💧',
    body: 'Seu corpo agradece um pouco de água agora.',
  },
  critical: {
    enabled: true,
    value: CRITICAL_HOURS,
    title: 'Que tal se hidratar? 🌊',
    body: 'Já faz {hours} horas desde o último gole. Vamos dar uma pausa para a água?',
  },
  habit: {
    enabled: true,
    value: 2,
    title: 'Seu horário de sempre',
    body: 'Você costuma beber água por volta das {HH}h. Bora manter o ritmo?',
  },
  muted: {
    enabled: true,
    value: MUTED_DAYS,
    title: 'Sentimos sua falta 💧',
    body: 'Você ficou {days} dias sem abrir o BEBA+. Pausamos os avisos até você voltar.',
  },
};

export function createDefaultReminderSettings(): ReminderSettings {
  return {
    quietStart: '22:00',
    quietEnd: '07:00',
    dailyCap: 6,
    automatic: {
      idle: { ...DEFAULT_AUTOMATIC_RULES.idle },
      critical: { ...DEFAULT_AUTOMATIC_RULES.critical },
      habit: { ...DEFAULT_AUTOMATIC_RULES.habit },
      muted: { ...DEFAULT_AUTOMATIC_RULES.muted },
    },
    custom: [],
    socialPush: {
      tap: false,
      groupInvite: true,
      competition: false,
      weeklySummary: false,
    },
    updatedAt: new Date(0).toISOString(),
  };
}

export type PlannedNotification = {
  id: string;
  at: Date;
  title: string;
  body: string;
};

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export async function configureNotifications(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('lembretes', {
      name: 'Lembretes de hidratação',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#5eead4',
    });
  }

  await Notifications.setNotificationCategoryAsync(HYDRATION_CATEGORY_ID, [
    {
      identifier: 'ADD_250',
      buttonTitle: '+250 ml',
      options: { opensAppToForeground: false },
    },
    {
      identifier: 'ADD_500',
      buttonTitle: '+500 ml',
      options: { opensAppToForeground: false },
    },
  ]).catch(() => {});

  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const asked = await Notifications.requestPermissionsAsync();
  return asked.granted;
}

export function registerQuickActionListeners(onQuickAdd: (ml: number) => void): () => void {
  if (Platform.OS === 'web') return () => {};

  const receivedSub = Notifications.addNotificationReceivedListener(() => {
    incrementIgnoredStreak().catch(() => {});
  });

  const responseSub = Notifications.addNotificationResponseReceivedListener((response) => {
    const actionId = response.actionIdentifier;
    if (actionId === 'ADD_250') {
      resetIgnoredStreak().catch(() => {});
      onQuickAdd(250);
    } else if (actionId === 'ADD_500') {
      resetIgnoredStreak().catch(() => {});
      onQuickAdd(500);
    } else {
      resetIgnoredStreak().catch(() => {});
    }
  });

  return () => {
    receivedSub.remove();
    responseSub.remove();
  };
}

export async function registerRemotePushToken(authToken: string): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const perms = await Notifications.getPermissionsAsync();
    if (!perms.granted) return;
    const tokenRes = await Notifications.getExpoPushTokenAsync().catch(() => null);
    const expoToken = tokenRes?.data;
    if (!expoToken) return;
    await apiRequest('/api/v1/push-tokens', {
      method: 'POST',
      token: authToken,
      body: { token: expoToken, platform: Platform.OS },
    });
  } catch {
    // Falha silenciosa conforme requisito
  }
}

export async function getIgnoredStreak(): Promise<number> {
  try {
    const raw = await AsyncStorage.getItem(IGNORED_STREAK_KEY);
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export async function incrementIgnoredStreak(): Promise<void> {
  const current = await getIgnoredStreak();
  await AsyncStorage.setItem(IGNORED_STREAK_KEY, String(current + 1));
}

export async function resetIgnoredStreak(): Promise<void> {
  await AsyncStorage.setItem(IGNORED_STREAK_KEY, '0').catch(() => {});
}

export async function loadReminderSettings(): Promise<ReminderSettings> {
  try {
    const raw = await AsyncStorage.getItem(REMINDER_SETTINGS_KEY);
    if (!raw) return createDefaultReminderSettings();
    const parsed = JSON.parse(raw) as Partial<ReminderSettings>;
    const defaults = createDefaultReminderSettings();
    return {
      quietStart: parsed.quietStart || defaults.quietStart,
      quietEnd: parsed.quietEnd || defaults.quietEnd,
      dailyCap: parsed.dailyCap ?? defaults.dailyCap,
      automatic: {
        idle: { ...defaults.automatic.idle, ...parsed.automatic?.idle },
        critical: { ...defaults.automatic.critical, ...parsed.automatic?.critical },
        habit: { ...defaults.automatic.habit, ...parsed.automatic?.habit },
        muted: { ...defaults.automatic.muted, ...parsed.automatic?.muted },
      },
      custom: Array.isArray(parsed.custom) ? parsed.custom : [],
      socialPush: { ...defaults.socialPush, ...parsed.socialPush },
      updatedAt: parsed.updatedAt || defaults.updatedAt,
    };
  } catch {
    return createDefaultReminderSettings();
  }
}

export async function saveReminderSettingsLocal(settings: ReminderSettings): Promise<void> {
  await AsyncStorage.setItem(REMINDER_SETTINGS_KEY, JSON.stringify(settings));
}

export async function syncRemindersWithServer(
  authToken: string,
  localSettings: ReminderSettings
): Promise<ReminderSettings> {
  try {
    const isUntouchedDefault =
      localSettings.updatedAt === new Date(0).toISOString() && localSettings.custom.length === 0;
    if (isUntouchedDefault) {
      const serverRes = await apiRequest<{ config: ReminderSettings | null }>('/api/v1/reminders', {
        token: authToken,
      });
      if (serverRes.config) {
        await saveReminderSettingsLocal(serverRes.config);
        return serverRes.config;
      }
      return localSettings;
    }

    const syncRes = await apiRequest<{ winner: 'client' | 'server'; config: ReminderSettings }>(
      '/api/v1/reminders',
      {
        method: 'PUT',
        token: authToken,
        body: localSettings,
      }
    );
    if (syncRes.winner === 'server' && syncRes.config) {
      await saveReminderSettingsLocal(syncRes.config);
      return syncRes.config;
    }
  } catch {
    // Offline: mantém local
  }
  return localSettings;
}

function parseMinutes(hhmm: string, fallback: number): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isInteger(h) || !Number.isInteger(m)) return fallback;
  return h * 60 + m;
}

export function isInQuietHours(date: Date, quietStart: string, quietEnd: string): boolean {
  const start = parseMinutes(quietStart, 22 * 60);
  const end = parseMinutes(quietEnd, 7 * 60);
  if (start === end) return false;
  const mins = date.getHours() * 60 + date.getMinutes();
  if (start < end) {
    return mins >= start && mins < end;
  }
  // Atravessa meia-noite (ex: 22:00 -> 07:00)
  return mins >= start || mins < end;
}

function parseTime(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function latestDrink(records: WaterRecord[]): number {
  let latest = 0;
  records.forEach((record) => {
    const time = parseTime(record.timestamp, 0);
    if (time > latest) latest = time;
  });
  return latest;
}

export function typicalHours(records: WaterRecord[], now: Date, minHits = 2): number[] {
  const cutoff = now.getTime() - HABIT_LOOKBACK_DAYS * 24 * 60 * 60 * 1000;
  const counts = new Map<number, number>();
  records.forEach((record) => {
    const time = parseTime(record.timestamp, 0);
    if (time < cutoff) return;
    const hour = new Date(time).getHours();
    counts.set(hour, (counts.get(hour) ?? 0) + 1);
  });
  return [...counts.entries()]
    .filter(([, hits]) => hits >= minHits)
    .sort((a, b) => b[1] - a[1])
    .map(([hour]) => hour);
}

function nextHabitMoment(
  records: WaterRecord[],
  hours: number[],
  now: Date
): { at: Date; hour: number } | null {
  const earliest = now.getTime() + 60 * 60 * 1000;
  for (let dayOffset = 0; dayOffset <= 7; dayOffset += 1) {
    const day = new Date(now);
    day.setDate(day.getDate() + dayOffset);
    for (const hour of hours) {
      const candidate = new Date(day);
      candidate.setHours(hour, 0, 0, 0);
      if (candidate.getTime() < earliest) continue;
      const alreadyDrank = records.some(
        (record) =>
          record.date === dateKey(candidate) &&
          new Date(parseTime(record.timestamp, 0)).getHours() === hour
      );
      if (alreadyDrank) continue;
      return { at: candidate, hour };
    }
  }
  return null;
}

function interpolateTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key) =>
    vars[key] !== undefined ? String(vars[key]) : `{${key}}`
  );
}

/**
 * Calcula quais notificações agendar respeitando:
 * - Meta do dia batida (não notifica mais hoje)
 * - Gap mínimo após registro e entre notificações (45 min)
 * - Backoff (dobra intervalo se >= 3 ignorados seguidos)
 * - Horário de silêncio global
 * - Teto diário (padrão 6/dia)
 */
export function planNotifications(
  state: AppState,
  now = new Date(),
  settings: ReminderSettings = createDefaultReminderSettings(),
  ignoredStreak = 0
): PlannedNotification[] {
  const nowMs = now.getTime();
  const todayStr = dateKey(now);
  const goalMetToday = dayTotal(state.records, todayStr) >= state.settings.goal;

  const mutedDays = settings.automatic.muted.value || MUTED_DAYS;
  const lastSeen = parseTime(state.lastSeen, nowMs);
  const mutedAt = lastSeen + mutedDays * 24 * 60 * 60 * 1000;
  if (nowMs >= mutedAt) return [];

  const multiplier = ignoredStreak >= 3 ? 2 : 1;
  const drink = latestDrink(state.records);
  const earliestAfterDrink = drink > 0 ? drink + MIN_GAP_MS : nowMs;
  const planned: PlannedNotification[] = [];

  if (drink > 0 && !goalMetToday) {
    const idleHours = (settings.automatic.idle.value || IDLE_HOURS) * multiplier;
    const criticalHours = (settings.automatic.critical.value || CRITICAL_HOURS) * multiplier;
    const idleAt = drink + idleHours * 60 * 60 * 1000;
    const criticalAt = drink + criticalHours * 60 * 60 * 1000;
    const sinceLabel = timeFormat(new Date(drink).toISOString());

    if (settings.automatic.critical.enabled && criticalAt <= nowMs) {
      planned.push({
        id: 'critical',
        at: new Date(Math.max(nowMs + 15 * 1000, earliestAfterDrink)),
        title: settings.automatic.critical.title,
        body: interpolateTemplate(settings.automatic.critical.body, {
          hours: criticalHours,
          time: sinceLabel,
        }),
      });
    } else {
      if (settings.automatic.idle.enabled) {
        const scheduledIdle =
          idleAt <= nowMs ? Math.max(nowMs + 15 * 1000, earliestAfterDrink) : idleAt;
        planned.push({
          id: 'idle',
          at: new Date(scheduledIdle),
          title: settings.automatic.idle.title,
          body: interpolateTemplate(settings.automatic.idle.body, {
            hours: idleHours,
            time: sinceLabel,
          }),
        });
      }
      if (settings.automatic.critical.enabled) {
        planned.push({
          id: 'critical',
          at: new Date(Math.max(criticalAt, earliestAfterDrink)),
          title: settings.automatic.critical.title,
          body: interpolateTemplate(settings.automatic.critical.body, {
            hours: criticalHours,
            time: sinceLabel,
          }),
        });
      }
    }
  }

  if (settings.automatic.habit.enabled) {
    const minHits = Math.max(1, settings.automatic.habit.value || 2);
    const habit = nextHabitMoment(state.records, typicalHours(state.records, now, minHits), now);
    if (habit && !(goalMetToday && dateKey(habit.at) === todayStr)) {
      planned.push({
        id: 'habit',
        at: habit.at,
        title: settings.automatic.habit.title,
        body: interpolateTemplate(settings.automatic.habit.body, {
          HH: pad2(habit.hour),
        }),
      });
    }
  }

  // Personalizados nos próximos 7 dias
  for (const rule of settings.custom) {
    if (!rule.enabled || rule.days.length === 0) continue;
    for (let dayOffset = 0; dayOffset <= 7; dayOffset += 1) {
      const candidate = new Date(now);
      candidate.setDate(candidate.getDate() + dayOffset);
      candidate.setHours(rule.hour, rule.minute, 0, 0);
      if (candidate.getTime() <= nowMs + 10_000) continue;
      if (!rule.days.includes(candidate.getDay())) continue;
      if (goalMetToday && dateKey(candidate) === todayStr) continue;
      if (candidate.getTime() < earliestAfterDrink) continue;
      planned.push({
        id: `custom-${rule.id}-${dateKey(candidate)}`,
        at: candidate,
        title: rule.title,
        body: rule.message,
      });
    }
  }

  if (settings.automatic.muted.enabled) {
    planned.push({
      id: 'muted',
      at: new Date(mutedAt),
      title: settings.automatic.muted.title,
      body: interpolateTemplate(settings.automatic.muted.body, { days: mutedDays }),
    });
  }

  // Filtra horário de silêncio, gap mínimo de 45 min e teto diário
  planned.sort((a, b) => a.at.getTime() - b.at.getTime());
  const kept: PlannedNotification[] = [];
  const countsByDay = new Map<string, number>();

  for (const item of planned) {
    if (item.id !== 'muted' && isInQuietHours(item.at, settings.quietStart, settings.quietEnd)) {
      continue;
    }
    const previous = kept[kept.length - 1];
    if (previous && item.at.getTime() - previous.at.getTime() < MIN_GAP_MS) {
      continue;
    }
    const day = dateKey(item.at);
    const dayCount = countsByDay.get(day) ?? 0;
    if (item.id !== 'muted' && dayCount >= settings.dailyCap) {
      continue;
    }
    countsByDay.set(day, dayCount + 1);
    kept.push(item);
  }

  return kept;
}

export async function syncNotifications(
  state: AppState,
  overrideSettings?: ReminderSettings
): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
    const permission = await Notifications.getPermissionsAsync();
    if (!permission.granted) return;

    const settings = overrideSettings ?? (await loadReminderSettings());
    const ignoredStreak = await getIgnoredStreak();
    const planned = planNotifications(state, new Date(), settings, ignoredStreak);

    for (const item of planned) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: item.title,
          body: item.body,
          sound: true,
          categoryIdentifier: HYDRATION_CATEGORY_ID,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: item.at,
          channelId: 'lembretes',
        },
      });
    }
  } catch (error) {
    console.warn('Não foi possível agendar as notificações.', error);
  }
}
