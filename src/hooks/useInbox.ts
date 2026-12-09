import { useCallback, useEffect, useRef, useState } from 'react';

import { apiRequest } from '../api/client';
import { useAppActive } from './useAppActive';

export type FriendRequestItem = {
  id: number;
  userId: number;
  name: string;
  friendCode: string | null;
  createdAt: string;
};

export type GroupInviteItem = {
  id: number;
  groupId: number;
  groupName: string;
  inviterName: string;
  createdAt: string;
};

export type CompetitionInviteItem = {
  id: number;
  competitionId: number;
  title: string;
  startDate: string;
  endDate: string;
  creatorName: string;
  groupName: string | null;
  createdAt: string;
};

export type InboxAlertItem = {
  id: number;
  kind: string;
  title: string;
  body: string;
  refType: string | null;
  refId: number | null;
  read: boolean;
  createdAt: string;
};

export type InboxState = {
  unreadCount: number;
  friendRequests: FriendRequestItem[];
  groupInvites: GroupInviteItem[];
  competitionInvites: CompetitionInviteItem[];
  alerts: InboxAlertItem[];
};

const EMPTY_INBOX: InboxState = {
  unreadCount: 0,
  friendRequests: [],
  groupInvites: [],
  competitionInvites: [],
  alerts: [],
};

export function useInbox(token: string | null) {
  const [inbox, setInbox] = useState<InboxState>(EMPTY_INBOX);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadedRef = useRef(false);
  const inFlightRef = useRef(false);
  const isActive = useAppActive();

  const refresh = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!token) {
        setInbox(EMPTY_INBOX);
        loadedRef.current = false;
        return;
      }
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      // Refresh silencioso (polling/SSE) não mostra spinner nem apaga dados em caso de erro.
      const silent = Boolean(opts?.silent && loadedRef.current);
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const res = await apiRequest<InboxState>('/api/v1/notifications/inbox', { token });
        setInbox(res);
        loadedRef.current = true;
        if (silent) setError(null);
      } catch {
        if (!silent) setError('Não foi possível carregar as notificações.');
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

  // Polling em primeiro plano + refresh imediato ao voltar do background.
  // É a rede de segurança quando o SSE cai (SO mata a conexão com o app fechado).
  useEffect(() => {
    if (!token || !isActive) return;
    refresh({ silent: true });
    const timer = setInterval(() => refresh({ silent: true }), 15_000);
    return () => clearInterval(timer);
  }, [token, isActive, refresh]);

  return { inbox, loading, error, refresh };
}
