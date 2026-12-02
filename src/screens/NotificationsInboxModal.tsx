import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ApiError, apiRequest } from '../api/client';
import { BellIcon, TrophyIcon, UsersIcon } from '../components/Icons';
import { ModalSheet } from '../components/ModalSheet';
import { PressableScale } from '../components/PressableScale';
import { EmptyState, ErrorRetry, SkeletonList } from '../components/StateViews';
import { InboxState } from '../hooks/useInbox';
import { colors } from '../theme';

type Props = {
  visible: boolean;
  token: string | null;
  inbox: InboxState;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onChanged: () => void;
  onOpenAuth: () => void;
  onClose: () => void;
  onToast: (message: string) => void;
};

export function NotificationsInboxModal({
  visible,
  token,
  inbox,
  loading,
  error,
  onRefresh,
  onChanged,
  onOpenAuth,
  onClose,
  onToast,
}: Props) {
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const respondFriend = async (userId: number, accept: boolean) => {
    if (!token || busyKey) return;
    setBusyKey(`friend-${userId}`);
    try {
      await apiRequest(`/api/v1/social/friends/requests/${userId}/respond`, {
        method: 'POST',
        token,
        body: { accept },
      });
      onToast(accept ? 'Amizade aceita!' : 'Pedido recusado.');
      onChanged();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Erro ao responder pedido.');
    } finally {
      setBusyKey(null);
    }
  };

  const respondGroup = async (inviteId: number, accept: boolean) => {
    if (!token || busyKey) return;
    setBusyKey(`group-${inviteId}`);
    try {
      await apiRequest(`/api/v1/groups/invites/${inviteId}/respond`, {
        method: 'POST',
        token,
        body: { accept },
      });
      onToast(accept ? 'Você entrou no grupo!' : 'Convite recusado.');
      onChanged();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Erro ao responder convite.');
    } finally {
      setBusyKey(null);
    }
  };

  const respondCompetition = async (competitionId: number, accept: boolean) => {
    if (!token || busyKey) return;
    setBusyKey(`comp-${competitionId}`);
    try {
      await apiRequest(`/api/v1/competitions/${competitionId}/respond`, {
        method: 'POST',
        token,
        body: { accept },
      });
      onToast(accept ? 'Você entrou na competição!' : 'Convite recusado.');
      onChanged();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Erro ao responder convite.');
    } finally {
      setBusyKey(null);
    }
  };

  const markAlertsRead = async () => {
    if (!token) return;
    try {
      await apiRequest('/api/v1/notifications/inbox/read', { method: 'POST', token });
      onChanged();
    } catch {
      // ignore
    }
  };

  const hasPending =
    inbox.friendRequests.length > 0 ||
    inbox.groupInvites.length > 0 ||
    inbox.competitionInvites.length > 0 ||
    inbox.alerts.length > 0;

  return (
    <ModalSheet visible={visible} onClose={onClose}>
      <View style={styles.head}>
        <View style={styles.headLeft}>
          <BellIcon size={20} color={colors.blue} />
          <Text style={styles.title}>Notificações</Text>
        </View>
        <View style={styles.headActions}>
          {token ? (
            <PressableScale style={styles.refreshBtn} onPress={onRefresh} activeScale={0.95}>
              <Text style={styles.refreshText}>Atualizar</Text>
            </PressableScale>
          ) : null}
          <PressableScale style={styles.closeBtn} onPress={onClose} activeScale={0.9} overlayRadius={13}>
            <Text style={styles.closeLabel}>×</Text>
          </PressableScale>
        </View>
      </View>

      {!token ? (
        <EmptyState
          message="Entre na sua conta para receber pedidos de amizade e convites de grupos e competições."
          actionLabel="Entrar ou criar conta"
          onAction={() => {
            onClose();
            onOpenAuth();
          }}
        />
      ) : loading && !hasPending ? (
        <SkeletonList count={3} height={68} />
      ) : error && !hasPending ? (
        <ErrorRetry message={error} onRetry={onRefresh} />
      ) : !hasPending ? (
        <EmptyState message="Nenhuma notificação ou convite pendente." />
      ) : (
        <View style={styles.section}>
          {inbox.friendRequests.length > 0 ? (
            <View style={styles.group}>
              <Text style={styles.sectionHeading}>Pedidos de amizade</Text>
              {inbox.friendRequests.map((req) => (
                <View key={req.id} style={styles.card}>
                  <View style={styles.rowTop}>
                    <UsersIcon size={18} color={colors.blue} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cardTitle}>{req.name}</Text>
                      <Text style={styles.cardSub}>
                        Quer adicionar você como amigo{req.friendCode ? ` · #${req.friendCode}` : ''}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.btnRow}>
                    <PressableScale
                      style={styles.acceptBtn}
                      onPress={() => respondFriend(req.userId, true)}
                      disabled={busyKey === `friend-${req.userId}`}
                      activeScale={0.96}
                    >
                      <Text style={styles.acceptText}>Aceitar</Text>
                    </PressableScale>
                    <PressableScale
                      style={styles.declineBtn}
                      onPress={() => respondFriend(req.userId, false)}
                      disabled={busyKey === `friend-${req.userId}`}
                      activeScale={0.96}
                    >
                      <Text style={styles.declineText}>Recusar</Text>
                    </PressableScale>
                  </View>
                </View>
              ))}
            </View>
          ) : null}

          {inbox.groupInvites.length > 0 ? (
            <View style={styles.group}>
              <Text style={styles.sectionHeading}>Convites para grupos</Text>
              {inbox.groupInvites.map((inv) => (
                <View key={inv.id} style={styles.card}>
                  <View style={styles.rowTop}>
                    <UsersIcon size={18} color={colors.aqua} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cardTitle}>{inv.groupName}</Text>
                      <Text style={styles.cardSub}>{inv.inviterName} convidou você</Text>
                    </View>
                  </View>
                  <View style={styles.btnRow}>
                    <PressableScale
                      style={styles.acceptBtn}
                      onPress={() => respondGroup(inv.id, true)}
                      disabled={busyKey === `group-${inv.id}`}
                      activeScale={0.96}
                    >
                      <Text style={styles.acceptText}>Aceitar</Text>
                    </PressableScale>
                    <PressableScale
                      style={styles.declineBtn}
                      onPress={() => respondGroup(inv.id, false)}
                      disabled={busyKey === `group-${inv.id}`}
                      activeScale={0.96}
                    >
                      <Text style={styles.declineText}>Recusar</Text>
                    </PressableScale>
                  </View>
                </View>
              ))}
            </View>
          ) : null}

          {inbox.competitionInvites.length > 0 ? (
            <View style={styles.group}>
              <Text style={styles.sectionHeading}>Convites para competições</Text>
              {inbox.competitionInvites.map((comp) => (
                <View key={comp.id} style={styles.card}>
                  <View style={styles.rowTop}>
                    <TrophyIcon size={18} color={colors.blue} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cardTitle}>{comp.title}</Text>
                      <Text style={styles.cardSub}>
                        {comp.creatorName} · {comp.startDate} até {comp.endDate}
                        {comp.groupName ? ` · ${comp.groupName}` : ''}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.btnRow}>
                    <PressableScale
                      style={styles.acceptBtn}
                      onPress={() => respondCompetition(comp.competitionId, true)}
                      disabled={busyKey === `comp-${comp.competitionId}`}
                      activeScale={0.96}
                    >
                      <Text style={styles.acceptText}>Aceitar</Text>
                    </PressableScale>
                    <PressableScale
                      style={styles.declineBtn}
                      onPress={() => respondCompetition(comp.competitionId, false)}
                      disabled={busyKey === `comp-${comp.competitionId}`}
                      activeScale={0.96}
                    >
                      <Text style={styles.declineText}>Recusar</Text>
                    </PressableScale>
                  </View>
                </View>
              ))}
            </View>
          ) : null}

          {inbox.alerts.length > 0 ? (
            <View style={styles.group}>
              <View style={styles.alertsHead}>
                <Text style={styles.sectionHeading}>Avisos</Text>
                {inbox.alerts.some((a) => !a.read) ? (
                  <PressableScale onPress={markAlertsRead} activeScale={0.95}>
                    <Text style={styles.markReadText}>Marcar lidos</Text>
                  </PressableScale>
                ) : null}
              </View>
              {inbox.alerts.map((alert) => (
                <View key={alert.id} style={[styles.card, !alert.read && styles.cardUnread]}>
                  <Text style={styles.cardTitle}>{alert.title}</Text>
                  <Text style={styles.cardSub}>{alert.body}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      )}
    </ModalSheet>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  headLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    color: colors.text,
    fontSize: 21,
    fontWeight: '800',
  },
  refreshBtn: {
    paddingVertical: 8,
    paddingHorizontal: 11,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  refreshText: {
    color: colors.blue,
    fontSize: 12.5,
    fontWeight: '700',
  },
  closeBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
  },
  closeLabel: {
    color: colors.muted,
    fontSize: 23,
    lineHeight: 26,
  },
  section: {
    gap: 16,
  },
  group: {
    gap: 8,
  },
  sectionHeading: {
    color: colors.muted,
    fontSize: 11.5,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.9,
  },
  alertsHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  markReadText: {
    color: colors.blue,
    fontSize: 12.5,
    fontWeight: '700',
  },
  card: {
    padding: 13,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    gap: 10,
  },
  cardUnread: {
    borderColor: 'rgba(114, 208, 250, 0.35)',
    backgroundColor: 'rgba(114, 208, 250, 0.08)',
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cardTitle: {
    color: colors.text,
    fontSize: 14.5,
    fontWeight: '700',
  },
  cardSub: {
    color: colors.muted,
    fontSize: 12.5,
    marginTop: 2,
  },
  btnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  acceptBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: 11,
    backgroundColor: colors.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  acceptText: {
    color: colors.blueDark,
    fontSize: 13.5,
    fontWeight: '800',
  },
  declineBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  declineText: {
    color: colors.muted,
    fontSize: 13.5,
    fontWeight: '700',
  },
});
