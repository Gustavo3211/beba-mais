import { useCallback, useEffect, useState } from 'react';

import { ApiError, apiRequest } from '../api/client';
import { CompetitionListItem } from '../screens/SocialScreen';

export function useCompetitions(token: string | null) {
  const [competitions, setCompetitions] = useState<CompetitionListItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!token) {
      setCompetitions([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ competitions: CompetitionListItem[] }>(
        '/api/v1/competitions',
        { token }
      );
      setCompetitions(res.competitions);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar competições.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { competitions, loading, error, refresh };
}
