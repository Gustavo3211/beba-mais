import { useCallback, useEffect, useState } from 'react';

import { apiRequest } from '../api/client';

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

  const refresh = useCallback(async () => {
    if (!token) {
      setInbox(EMPTY_INBOX);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<InboxState>('/api/v1/notifications/inbox', { token });
      setInbox(res);
    } catch {
      setError('Não foi possível carregar as notificações.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { inbox, loading, error, refresh };
}
