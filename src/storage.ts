import AsyncStorage from '@react-native-async-storage/async-storage';

import { DEFAULT_SETTINGS, sanitizeState } from './logic';
import { AppState, OfflineQueueItem, UserProfile } from './types';

export const STORAGE_KEY = 'beba-plus-state-v2';
const LEGACY_KEY = 'beba-plus-state-v1';
const AUTH_GUEST_KEY = 'beba-plus-guest-chosen-v1';
const USER_CACHE_KEY = 'beba-plus-user-cache-v1';
const SYNC_QUEUE_KEY = 'beba-plus-sync-queue-v1';
const FIRST_SYNC_USERS_KEY = 'beba-plus-first-sync-users-v1';

export function createEmptyState(): AppState {
  return {
    records: [],
    settings: { ...DEFAULT_SETTINGS },
    devices: [],
    lastSeen: new Date().toISOString(),
  };
}

export async function loadState(): Promise<AppState> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    const saved = sanitizeState(raw ? JSON.parse(raw) : null);
    if (saved) return saved;

    // Preserva apenas registros reais da versão anterior; descarta o histórico fictício.
    const legacyRaw = await AsyncStorage.getItem(LEGACY_KEY);
    const legacy = legacyRaw ? JSON.parse(legacyRaw) : null;
    if (legacy && legacy.demoMode === false) {
      const migrated = sanitizeState(legacy);
      if (migrated) return migrated;
    }
  } catch (error) {
    console.warn('Falha ao ler os dados salvos.', error);
  }
  return createEmptyState();
}

export async function saveState(state: AppState): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export async function getGuestChosen(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(AUTH_GUEST_KEY)) === '1';
  } catch {
    return false;
  }
}

export async function setGuestChosen(value: boolean): Promise<void> {
  try {
    if (value) await AsyncStorage.setItem(AUTH_GUEST_KEY, '1');
    else await AsyncStorage.removeItem(AUTH_GUEST_KEY);
  } catch {
    // ignore
  }
}

export async function loadCachedUser(): Promise<UserProfile | null> {
  try {
    const raw = await AsyncStorage.getItem(USER_CACHE_KEY);
    return raw ? (JSON.parse(raw) as UserProfile) : null;
  } catch {
    return null;
  }
}

export async function saveCachedUser(user: UserProfile | null): Promise<void> {
  try {
    if (user) await AsyncStorage.setItem(USER_CACHE_KEY, JSON.stringify(user));
    else await AsyncStorage.removeItem(USER_CACHE_KEY);
  } catch {
    // ignore
  }
}

export async function loadOfflineQueue(): Promise<OfflineQueueItem[]> {
  try {
    const raw = await AsyncStorage.getItem(SYNC_QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as OfflineQueueItem[]) : [];
  } catch {
    return [];
  }
}

export async function saveOfflineQueue(queue: OfflineQueueItem[]): Promise<void> {
  try {
    await AsyncStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // ignore
  }
}

export async function hasCompletedFirstSync(userId: number): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(FIRST_SYNC_USERS_KEY);
    const list = raw ? (JSON.parse(raw) as number[]) : [];
    return Array.isArray(list) && list.includes(userId);
  } catch {
    return false;
  }
}

export async function markFirstSyncCompleted(userId: number): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(FIRST_SYNC_USERS_KEY);
    const list = raw ? (JSON.parse(raw) as number[]) : [];
    const next = Array.isArray(list) ? list : [];
    if (!next.includes(userId)) {
      next.push(userId);
      await AsyncStorage.setItem(FIRST_SYNC_USERS_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore
  }
}
