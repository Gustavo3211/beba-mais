import { useCallback, useEffect, useRef, useState } from 'react';

import {
  ApiError,
  apiRequest,
  getStoredToken,
  setStoredToken,
  subscribeSse,
} from './api/client';
import { dateKey, dayRecords } from './logic';
import {
  createEmptyState,
  getGuestChosen,
  hasCompletedFirstSync,
  loadCachedUser,
  loadOfflineQueue,
  loadState,
  markFirstSyncCompleted,
  saveCachedUser,
  saveOfflineQueue,
  saveState,
  setGuestChosen,
} from './storage';
import {
  AppState,
  AuthMode,
  OfflineQueueItem,
  Settings,
  UserProfile,
  WaterRecord,
  WaterSource,
} from './types';

type DashboardResponse = {
  today: {
    date: string;
    consumedMl: number;
    goalMl: number;
    remainingMl: number;
    percentage: number;
    goalMet: boolean;
  };
  streak: { current: number; bestYear: number };
  settings: Settings;
  records: WaterRecord[];
  devices: Array<{ code: string; addedAt: string }>;
};

function createClientId(): string {
  const ts = Date.now();
  const rand = Math.random().toString(36).slice(2, 10);
  const rand2 = Math.random().toString(36).slice(2, 6);
  return `r-${ts}-${rand}${rand2}`;
}

export type AddWaterOptions = {
  source?: 'manual' | 'phone_tap';
  bottleId?: number | null;
  bottleName?: string | null;
};

export function useWaterStore({
  onExternalWaterRecorded,
  onSocialUpdated,
}: {
  onExternalWaterRecorded?: (record: WaterRecord) => void;
  onSocialUpdated?: () => void;
} = {}) {
  const [state, setState] = useState<AppState | null>(null);
  const [authMode, setAuthMode] = useState<AuthMode>('loading');
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);

  const stateRef = useRef<AppState | null>(null);
  const tokenRef = useRef<string | null>(null);
  const queueRef = useRef<OfflineQueueItem[]>([]);
  const externalCallbackRef = useRef(onExternalWaterRecorded);
  externalCallbackRef.current = onExternalWaterRecorded;
  const socialCallbackRef = useRef(onSocialUpdated);
  socialCallbackRef.current = onSocialUpdated;

  const commit = useCallback((next: AppState) => {
    stateRef.current = next;
    setState(next);
    saveState(next).catch((error) => {
      console.warn('Não foi possível salvar os dados.', error);
    });
  }, []);

  const enqueue = useCallback(async (item: OfflineQueueItem) => {
    const next = [...queueRef.current, item];
    queueRef.current = next;
    setPendingSyncCount(next.length);
    await saveOfflineQueue(next);
  }, []);

  const flushQueue = useCallback(async (activeToken: string): Promise<boolean> => {
    if (queueRef.current.length === 0) return true;
    const remaining: OfflineQueueItem[] = [];
    let failedNetwork = false;

    for (let i = 0; i < queueRef.current.length; i += 1) {
      const item = queueRef.current[i];
      if (failedNetwork) {
        remaining.push(item);
        continue;
      }
      try {
        if (item.type === 'add') {
          await apiRequest('/api/v1/water/records', {
            method: 'POST',
            token: activeToken,
            body: item.payload,
          });
        } else if (item.type === 'edit') {
          await apiRequest(`/api/v1/water/records/${encodeURIComponent(item.payload.recordId)}`, {
            method: 'PATCH',
            token: activeToken,
            body: { amountMl: item.payload.amountMl },
          });
        } else if (item.type === 'delete') {
          await apiRequest(`/api/v1/water/records/${encodeURIComponent(item.payload.recordId)}`, {
            method: 'DELETE',
            token: activeToken,
          });
        } else if (item.type === 'settings') {
          await apiRequest('/api/v1/settings', {
            method: 'PUT',
            token: activeToken,
            body: item.payload,
          });
        }
      } catch (err) {
        if (err instanceof ApiError && err.isNetworkError) {
          failedNetwork = true;
          remaining.push(item);
        }
        // Erros 4xx (ex: registro já deletado) são descartados da fila.
      }
    }

    queueRef.current = remaining;
    setPendingSyncCount(remaining.length);
    await saveOfflineQueue(remaining);
    setIsOffline(failedNetwork);
    return !failedNetwork;
  }, []);

  const syncDown = useCallback(
    async (activeToken: string) => {
      setSyncing(true);
      try {
        await flushQueue(activeToken);
        const [meRes, dashRes, recordsRes] = await Promise.all([
          apiRequest<{ user: UserProfile }>('/api/v1/auth/me', { token: activeToken }),
          apiRequest<DashboardResponse>('/api/v1/water/dashboard', { token: activeToken }),
          apiRequest<{ records: WaterRecord[] }>('/api/v1/water/records?limit=500', {
            token: activeToken,
          }),
        ]);
        setUser(meRes.user);
        await saveCachedUser(meRes.user);
        setIsOffline(false);

        const current = stateRef.current ?? createEmptyState();
        commit({
          ...current,
          records: recordsRes.records,
          settings: dashRes.settings,
          devices: dashRes.devices,
        });
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          await setStoredToken(null);
          await saveCachedUser(null);
          tokenRef.current = null;
          setToken(null);
          setUser(null);
          setAuthMode('prompt');
        } else if (error instanceof ApiError && error.isNetworkError) {
          setIsOffline(true);
        }
      } finally {
        setSyncing(false);
      }
    },
    [commit, flushQueue]
  );

  // Boot inicial: carrega cache local + sessão salva
  useEffect(() => {
    let active = true;
    Promise.all([loadState(), getStoredToken(), loadCachedUser(), getGuestChosen(), loadOfflineQueue()]).then(
      async ([loadedState, storedToken, cachedUser, guestChosen, queue]) => {
        if (!active) return;
        stateRef.current = loadedState;
        setState(loadedState);
        queueRef.current = queue;
        setPendingSyncCount(queue.length);

        if (storedToken) {
          tokenRef.current = storedToken;
          setToken(storedToken);
          setUser(cachedUser);
          setAuthMode('authenticated');
          await syncDown(storedToken);
        } else {
          setAuthMode(guestChosen ? 'guest' : 'prompt');
        }
      }
    );
    return () => {
      active = false;
    };
  }, [syncDown]);

  // Canal SSE em tempo real quando autenticado
  useEffect(() => {
    if (!token) return;
    const unsubscribe = subscribeSse(token, {
      onEvent: (eventName, payload) => {
        setIsOffline(false);
        const current = stateRef.current;
        if (!current) return;

        if (eventName === 'water.recorded') {
          const data = payload as { record?: WaterRecord };
          const incoming = data?.record;
          if (!incoming) return;
          const exists = current.records.some((r) => r.id === incoming.id);
          if (!exists) {
            commit({ ...current, records: [incoming, ...current.records] });
          }
          if (incoming.source === 'dispenser' || incoming.source === 'iot') {
            externalCallbackRef.current?.(incoming);
          }
        } else if (eventName === 'water.updated') {
          const data = payload as { record?: WaterRecord };
          const updated = data?.record;
          if (!updated) return;
          commit({
            ...current,
            records: current.records.map((r) => (r.id === updated.id ? updated : r)),
          });
        } else if (eventName === 'water.deleted') {
          const data = payload as { deleted?: { id: string } };
          const deletedId = data?.deleted?.id;
          if (!deletedId) return;
          commit({
            ...current,
            records: current.records.filter((r) => r.id !== deletedId),
          });
        } else if (eventName === 'water.batch_recorded') {
          syncDown(token);
        } else if (eventName === 'settings.updated') {
          const data = payload as { settings?: Settings };
          if (data?.settings) {
            commit({ ...current, settings: data.settings });
          }
        } else if (eventName === 'social.updated' || eventName === 'inbox.updated') {
          // Pedido/aceite de amizade, convites de grupo/competição, avisos:
          // quem recebe só precisa refazer as buscas (App escuta este callback).
          socialCallbackRef.current?.();
        }
      },
    });
    return unsubscribe;
  }, [token, commit, syncDown]);

  const finalizeAuthSession = useCallback(
    async (newToken: string, authUser: UserProfile, isNewRegistration: boolean) => {
      await setStoredToken(newToken);
      await saveCachedUser(authUser);
      await setGuestChosen(false);
      tokenRef.current = newToken;
      setToken(newToken);
      setUser(authUser);
      setAuthMode('authenticated');
      setIsOffline(false);

      // No primeiro login do aparelho, sobe registros locais com idempotência sem duplicar
      const current = stateRef.current ?? createEmptyState();
      const alreadySynced = await hasCompletedFirstSync(authUser.id);
      if (!alreadySynced) {
        if (current.records.length > 0) {
          try {
            await apiRequest('/api/v1/water/records/sync', {
              method: 'POST',
              token: newToken,
              body: {
                records: current.records.map((r) => ({
                  idempotencyKey: r.id,
                  amountMl: Math.round(r.amount),
                  recordedAt: r.timestamp,
                  date: r.date,
                  source: r.source === 'phone_tap' ? 'phone_tap' : 'manual',
                })),
              },
            });
          } catch {
            // Se falhar rede, fica para próxima tentativa
          }
        }
        if (isNewRegistration) {
          try {
            await apiRequest('/api/v1/settings', {
              method: 'PUT',
              token: newToken,
              body: current.settings,
            });
          } catch {
            // ignore
          }
        }
        await markFirstSyncCompleted(authUser.id);
      }

      await syncDown(newToken);
    },
    [syncDown]
  );

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/v1/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      await finalizeAuthSession(res.token, res.user, false);
      return res.user;
    },
    [finalizeAuthSession]
  );

  const register = useCallback(
    async (name: string, email: string, password: string) => {
      const current = stateRef.current;
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/v1/auth/register', {
        method: 'POST',
        body: {
          name,
          email,
          password,
          dailyGoalMl: current?.settings.goal ?? 2000,
          defaultCupMl: current?.settings.defaultCup ?? 250,
        },
      });
      await finalizeAuthSession(res.token, res.user, true);
      return res.user;
    },
    [finalizeAuthSession]
  );

  const continueOffline = useCallback(async () => {
    await setGuestChosen(true);
    setAuthMode('guest');
  }, []);

  const openAuth = useCallback(() => {
    setAuthMode('prompt');
  }, []);

  const logout = useCallback(
    async (goToOffline = false) => {
      await setStoredToken(null);
      await saveCachedUser(null);
      queueRef.current = [];
      setPendingSyncCount(0);
      await saveOfflineQueue([]);
      tokenRef.current = null;
      setToken(null);
      setUser(null);
      setIsOffline(false);
      await setGuestChosen(goToOffline);
      setAuthMode(goToOffline ? 'guest' : 'prompt');
    },
    []
  );

  const updateProfile = useCallback(
    async (patch: { name?: string; privacy?: Partial<UserProfile['privacy']> }) => {
      const activeToken = tokenRef.current;
      if (!activeToken) throw new Error('Faça login para editar o perfil.');
      const res = await apiRequest<{ user: UserProfile }>('/api/v1/auth/me', {
        method: 'PATCH',
        token: activeToken,
        body: patch,
      });
      setUser(res.user);
      await saveCachedUser(res.user);
      return res.user;
    },
    []
  );

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const activeToken = tokenRef.current;
    if (!activeToken) throw new Error('Faça login para alterar a senha.');
    await apiRequest('/api/v1/auth/me/password', {
      method: 'PATCH',
      token: activeToken,
      body: { currentPassword, newPassword },
    });
  }, []);

  const forgotPassword = useCallback(async (email: string) => {
    return apiRequest<{ ok: boolean; message: string }>('/api/v1/auth/forgot-password', {
      method: 'POST',
      body: { email },
    });
  }, []);

  const resetPassword = useCallback(async (resetToken: string, newPassword: string) => {
    return apiRequest<{ reset: boolean }>('/api/v1/auth/reset-password', {
      method: 'POST',
      body: { token: resetToken, newPassword },
    });
  }, []);

  const deleteAccount = useCallback(
    async (password: string) => {
      const activeToken = tokenRef.current;
      if (!activeToken) throw new Error('Não autenticado.');
      await apiRequest('/api/v1/auth/me', {
        method: 'DELETE',
        token: activeToken,
        body: { password },
      });
      commit(createEmptyState());
      await logout(false);
    },
    [commit, logout]
  );

  const addWater = useCallback(
    (amount: number, options: AddWaterOptions = {}) => {
      const current = stateRef.current;
      if (!current) return;
      const value = Number(amount);
      if (!Number.isFinite(value) || value <= 0) return;

      const now = new Date();
      const source: WaterSource = options.source ?? 'manual';
      const record: WaterRecord = {
        id: createClientId(),
        date: dateKey(now),
        amount: Math.round(value),
        timestamp: now.toISOString(),
        source,
        bottleId: options.bottleId ?? null,
        bottleName: options.bottleName ?? null,
      };
      commit({ ...current, records: [record, ...current.records] });

      const activeToken = tokenRef.current;
      if (activeToken) {
        apiRequest<{ record: WaterRecord }>('/api/v1/water/records', {
          method: 'POST',
          token: activeToken,
          body: {
            idempotencyKey: record.id,
            amountMl: record.amount,
            recordedAt: record.timestamp,
            date: record.date,
            source,
          },
        })
          .then(() => {
            setIsOffline(false);
            if (queueRef.current.length > 0) flushQueue(activeToken);
          })
          .catch((error) => {
            if (error instanceof ApiError && error.isNetworkError) {
              setIsOffline(true);
              enqueue({
                id: record.id,
                type: 'add',
                payload: {
                  idempotencyKey: record.id,
                  amountMl: record.amount,
                  recordedAt: record.timestamp,
                  date: record.date,
                  source,
                  bottleId: options.bottleId ?? null,
                },
              });
            }
          });
      }
    },
    [commit, enqueue, flushQueue]
  );

  const editWater = useCallback(
    (id: string, amount: number) => {
      const current = stateRef.current;
      if (!current) return;
      const value = Math.round(Number(amount));
      if (!Number.isFinite(value) || value <= 0) return;

      commit({
        ...current,
        records: current.records.map((r) => (r.id === id ? { ...r, amount: value } : r)),
      });

      const activeToken = tokenRef.current;
      if (activeToken) {
        apiRequest(`/api/v1/water/records/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          token: activeToken,
          body: { amountMl: value },
        })
          .then(() => setIsOffline(false))
          .catch((error) => {
            if (error instanceof ApiError && error.isNetworkError) {
              setIsOffline(true);
              enqueue({
                id: `edit-${id}-${Date.now()}`,
                type: 'edit',
                payload: { recordId: id, amountMl: value },
              });
            }
          });
      }
    },
    [commit, enqueue]
  );

  const deleteWater = useCallback(
    (id: string) => {
      const current = stateRef.current;
      if (!current) return;
      commit({
        ...current,
        records: current.records.filter((record) => record.id !== id),
      });

      const activeToken = tokenRef.current;
      if (activeToken) {
        apiRequest(`/api/v1/water/records/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          token: activeToken,
        })
          .then(() => setIsOffline(false))
          .catch((error) => {
            if (error instanceof ApiError && error.isNetworkError) {
              setIsOffline(true);
              enqueue({
                id: `del-${id}-${Date.now()}`,
                type: 'delete',
                payload: { recordId: id },
              });
            }
          });
      }
    },
    [commit, enqueue]
  );

  const undoLast = useCallback(() => {
    const current = stateRef.current;
    if (!current) return;
    const last = dayRecords(current.records, dateKey(new Date()))[0];
    if (!last) return;
    deleteWater(last.id);
  }, [deleteWater]);

  const updateSettings = useCallback(
    (settings: Settings) => {
      const current = stateRef.current;
      if (!current) return;
      commit({ ...current, settings });

      const activeToken = tokenRef.current;
      if (activeToken) {
        apiRequest('/api/v1/settings', {
          method: 'PUT',
          token: activeToken,
          body: settings,
        })
          .then(() => setIsOffline(false))
          .catch((error) => {
            if (error instanceof ApiError && error.isNetworkError) {
              setIsOffline(true);
              enqueue({
                id: `settings-${Date.now()}`,
                type: 'settings',
                payload: settings,
              });
            }
          });
      }
    },
    [commit, enqueue]
  );

  const addDevice = useCallback(
    (code: string): boolean => {
      const current = stateRef.current;
      if (!current) return false;
      const trimmed = code.trim();
      if (trimmed.length < 3) return false;
      if (current.devices.some((device) => device.code === trimmed)) return true;
      commit({
        ...current,
        devices: [...current.devices, { code: trimmed, addedAt: new Date().toISOString() }],
      });
      return true;
    },
    [commit]
  );

  /** Marca que o app foi aberto agora (usado pelas notificações). Sem loop se já for recente. */
  const touch = useCallback(() => {
    const current = stateRef.current;
    if (!current) return;
    const last = Date.parse(current.lastSeen);
    if (Number.isFinite(last) && Date.now() - last < 5 * 60 * 1000) return;
    commit({ ...current, lastSeen: new Date().toISOString() });
  }, [commit]);

  const refreshFromServer = useCallback(async () => {
    if (!tokenRef.current) return;
    await syncDown(tokenRef.current);
  }, [syncDown]);

  return {
    state,
    authMode,
    token,
    user,
    isOffline,
    syncing,
    pendingSyncCount,
    addWater,
    editWater,
    deleteWater,
    undoLast,
    updateSettings,
    addDevice,
    touch,
    login,
    register,
    continueOffline,
    openAuth,
    logout,
    refreshFromServer,
    updateProfile,
    changePassword,
    forgotPassword,
    resetPassword,
    deleteAccount,
  };
}
