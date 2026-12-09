import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError, apiRequest } from '../api/client';
import { CompetitionListItem } from '../screens/SocialScreen';
import { useAppActive } from './useAppActive';

export function useCompetitions(token: string | null) {
  const [competitions, setCompetitions] = useState<CompetitionListItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadedRef = useRef(false);
  const inFlightRef = useRef(false);
  const isActive = useAppActive();

  const refresh = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!token) {
        setCompetitions([]);
        loadedRef.current = false;
        return;
      }
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      const silent = Boolean(opts?.silent && loadedRef.current);
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const res = await apiRequest<{ competitions: CompetitionListItem[] }>(
          '/api/v1/competitions',
          { token }
        );
        setCompetitions(res.competitions);
        loadedRef.current = true;
        if (silent) setError(null);
      } catch (err) {
        if (!silent) {
          setError(err instanceof ApiError ? err.message : 'Erro ao carregar competições.');
        }
      } finally {
        inFlightRef.current = false;
        if (!silent) setLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    loadedRef.current = false;
    refresh();
  }, [token, refresh]);

  useEffect(() => {
    if (!token || !isActive) return;
    refresh({ silent: true });
    const timer = setInterval(() => refresh({ silent: true }), 20_000);
    return () => clearInterval(timer);
  }, [token, isActive, refresh]);

  return { competitions, loading, error, refresh };
}
