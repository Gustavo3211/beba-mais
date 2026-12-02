import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';

import { ApiError, apiRequest } from '../api/client';
import { Bottle } from '../types';

const BOTTLES_CACHE_KEY = 'beba-plus-bottles-v1';

export function useBottles(token: string | null) {
  const [bottles, setBottles] = useState<Bottle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const saveCache = useCallback(async (list: Bottle[]) => {
    try {
      await AsyncStorage.setItem(BOTTLES_CACHE_KEY, JSON.stringify(list));
    } catch {
      // ignore
    }
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (!token) {
        const raw = await AsyncStorage.getItem(BOTTLES_CACHE_KEY);
        const parsed = raw ? (JSON.parse(raw) as Bottle[]) : [];
        setBottles(Array.isArray(parsed) ? parsed : []);
        return;
      }
      const res = await apiRequest<{ bottles: Bottle[] }>('/api/v1/bottles', { token });
      setBottles(res.bottles);
      await saveCache(res.bottles);
    } catch (err) {
      const raw = await AsyncStorage.getItem(BOTTLES_CACHE_KEY);
      if (raw) {
        try {
          setBottles(JSON.parse(raw) as Bottle[]);
        } catch {
          // ignore
        }
      }
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar suas garrafas.');
    } finally {
      setLoading(false);
    }
  }, [token, saveCache]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const createBottle = useCallback(
    async ({ tagUid, name, capacityMl }: { tagUid: string; name: string; capacityMl: number }) => {
      const normalizedTag = tagUid.trim().toUpperCase();
      if (!token) {
        if (bottles.some((b) => b.tagUid === normalizedTag)) {
          throw new Error('Já existe uma garrafa com esta tag NFC.');
        }
        const localBottle: Bottle = {
          id: Date.now(),
          tagUid: normalizedTag,
          name: name.trim(),
          capacityMl,
          active: true,
          createdAt: new Date().toISOString(),
        };
        const next = [localBottle, ...bottles];
        setBottles(next);
        await saveCache(next);
        return localBottle;
      }

      const res = await apiRequest<{ bottle: Bottle }>('/api/v1/bottles', {
        method: 'POST',
        token,
        body: { tagUid: normalizedTag, name: name.trim(), capacityMl },
      });
      const next = [res.bottle, ...bottles];
      setBottles(next);
      await saveCache(next);
      return res.bottle;
    },
    [token, bottles, saveCache]
  );

  const updateBottle = useCallback(
    async (bottleId: number, patch: { name?: string; capacityMl?: number }) => {
      if (!token) {
        const next = bottles.map((b) =>
          b.id === bottleId
            ? {
                ...b,
                name: patch.name !== undefined ? patch.name.trim() : b.name,
                capacityMl: patch.capacityMl ?? b.capacityMl,
              }
            : b
        );
        setBottles(next);
        await saveCache(next);
        return next.find((b) => b.id === bottleId)!;
      }

      const res = await apiRequest<{ bottle: Bottle }>(`/api/v1/bottles/${bottleId}`, {
        method: 'PATCH',
        token,
        body: patch,
      });
      const next = bottles.map((b) => (b.id === bottleId ? res.bottle : b));
      setBottles(next);
      await saveCache(next);
      return res.bottle;
    },
    [token, bottles, saveCache]
  );

  const deleteBottle = useCallback(
    async (bottleId: number) => {
      if (token) {
        await apiRequest(`/api/v1/bottles/${bottleId}`, { method: 'DELETE', token });
      }
      const next = bottles.filter((b) => b.id !== bottleId);
      setBottles(next);
      await saveCache(next);
    },
    [token, bottles, saveCache]
  );

  return {
    bottles,
    loading,
    error,
    refresh,
    createBottle,
    updateBottle,
    deleteBottle,
  };
}
