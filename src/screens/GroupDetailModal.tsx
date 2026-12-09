import * as Clipboard from 'expo-clipboard';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useCallback, useEffect, useState } from 'react';
import { Share, StyleSheet, Text, View } from 'react-native';

import { ApiError, apiRequest } from '../api/client';
import { CopyIcon, PlusIcon, TrophyIcon } from '../components/Icons';
import { ModalSheet } from '../components/ModalSheet';
import { PresenceDot } from '../components/PresenceDot';
import { PressableScale } from '../components/PressableScale';
import { EmptyState, ErrorRetry, SkeletonList } from '../components/StateViews';
import { numberFormat } from '../logic';
import { colors } from '../theme';

type GroupCompetition = {
  id: number;
  title: string;
  startDate: string;
  endDate: string;
  status: 'scheduled' | 'active' | 'finished';
};

type GroupDetail = {
  id: number;
  name: string;
  inviteCode: string;
  ownerId: number;
  isOwner: boolean;
  period: 'day' | 'week';
  collective: {
    consumedMl: number;
    goalMl: number;
    percentage: number;
  };
  members: Array<{
    userId: number;
    name: string;
    friendCode: string | null;
    role: 'owner' | 'member';
    online?: boolean;
  }>;
  ranking: Array<{
    position: number;
    userId: number;
    name: string;
    consumedMl: number;
    goalMl: number;
    percentage: number;
    diffFromLeaderPct: number;
    diffFromMePct: number;
    diffFromMeMl: number;
  }>;
  competitions: GroupCompetition[];
  pendingInvites: Array<{
    userId: number;
    name: string;
    friendCode: string | null;
  }>;
};

type FriendSummary = {
  id: number;
  name: string;
  friendCode: string | null;
};

type Props = {
  visible: boolean;
  groupId: number | null;
  token: string | null;
  myUserId: number | null;
  onClose: () => void;
  onChanged: () => void;
  onOpenCompetition?: (compId: number) => void;
  onCreateCompetition?: (groupId: number) => void;
  onToast: (message: string) => void;
};

function statusLabel(status: GroupCompetition['status']): string {
  if (status === 'active') return 'Ativa';
  if (status === 'scheduled') return 'Agendada';
  return 'Encerrada';
}

export function GroupDetailModal({
  visible,
  groupId,
  token,
  myUserId,
  onClose,
  onChanged,
  onOpenCompetition,
  onCreateCompetition,
  onToast,
}: Props) {
  const [period, setPeriod] = useState<'day' | 'week'>('day');
  const [detail, setDetail] = useState<GroupDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [inviteMode, setInviteMode] = useState(false);
  const [friends, setFriends] = useState<FriendSummary[]>([]);
  const [friendsLoading, setFriendsLoading] = useState(false);

  const load = useCallback(async () => {
    if (!token || !groupId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ group: GroupDetail }>(
        `/api/v1/groups/${groupId}?period=${period}`,
        { token }
      );
      setDetail(res.group);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar o grupo.');
    } finally {
      setLoading(false);
    }
  }, [token, groupId, period]);

  useEffect(() => {
    if (visible && groupId) {
      setInviteMode(false);
      load();
    }
  }, [visible, groupId, load]);

  const openInvitePicker = async () => {
    if (!token) return;
    setInviteMode(true);
    setFriendsLoading(true);
    try {
      const res = await apiRequest<{ friends: FriendSummary[] }>('/api/v1/social/friends', {
        token,
      });
      setFriends(res.friends);
    } catch {
      onToast('Não foi possível carregar seus amigos.');
    } finally {
      setFriendsLoading(false);
    }
  };

  const handleInviteFriend = async (friendId: number) => {
    if (!token || !detail) return;
    try {
      await apiRequest(`/api/v1/groups/${detail.id}/invite`, {
        method: 'POST',
        token,
        body: { userId: friendId },
      });
      onToast('Convite enviado! O amigo verá no sino de notificações.');
      await load();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Não foi possível convidar.');
    }
  };

  const handleCopyCode = async () => {
    if (!detail) return;
    await Clipboard.setStringAsync(detail.inviteCode);
    onToast(`Código ${detail.inviteCode} copiado!`);
  };

  const handleShareCode = async () => {
    if (!detail) return;
    await Share.share({
      message: `Entre no grupo ${detail.name} no BEBA+ usando o código: ${detail.inviteCode}`,
    }).catch(() => {});
  };

  const handleRegenerateCode = async () => {
    if (!token || !detail) return;
    try {
      const res = await apiRequest<{ inviteCode: string }>(
        `/api/v1/groups/${detail.id}/regenerate-code`,
        { method: 'POST', token }
      );
      setDetail({ ...detail, inviteCode: res.inviteCode });
      onToast(`Novo código: ${res.inviteCode}`);
      onChanged();
    } catch {
      onToast('Não foi possível gerar um novo código.');
    }
  };

  const handleRemoveMember = async (targetUserId: number) => {
    if (!token || !detail) return;
    try {
      await apiRequest(`/api/v1/groups/${detail.id}/members/${targetUserId}`, {
        method: 'DELETE',
        token,
      });
      onToast('Membro removido.');
      await load();
      onChanged();
    } catch {
      onToast('Não foi possível remover o membro.');
    }
  };

  const handleLeave = async () => {
    if (!token || !detail) return;
    try {
      await apiRequest(`/api/v1/groups/${detail.id}/leave`, { method: 'DELETE', token });
      onToast(`Você saiu de ${detail.name}.`);
      onChanged();
      onClose();
    } catch {
      onToast('Não foi possível sair do grupo.');
    }
  };

  const memberIds = new Set(detail?.members.map((m) => m.userId) ?? []);
  const pendingIds = new Set(detail?.pendingInvites.map((p) => p.userId) ?? []);
  const invitableFriends = friends.filter((f) => !memberIds.has(f.id));

  return (
    <ModalSheet visible={visible} onClose={onClose}>
      <View style={styles.head}>
        <Text style={styles.title} numberOfLines={1}>
          {inviteMode ? 'Convidar amigo' : detail?.name ?? 'Grupo'}
        </Text>
        <View style={styles.headRight}>
          {!inviteMode && detail ? (
            <PressableScale style={styles.smallBtn} onPress={load} activeScale={0.95}>
              <Text style={styles.smallBtnText}>Atualizar</Text>
            </PressableScale>
          ) : null}
          <PressableScale style={styles.closeBtn} onPress={onClose} activeScale={0.9} overlayRadius={13}>
            <Text style={styles.closeLabel}>×</Text>
          </PressableScale>
        </View>
      </View>

      {inviteMode ? (
        <View style={styles.section}>
          {friendsLoading ? (
            <SkeletonList count={2} height={54} />
          ) : invitableFriends.length === 0 ? (
            <EmptyState message="Todos os seus amigos já estão no grupo ou você ainda não adicionou amigos." />
          ) : (
            <View style={styles.list}>
              {invitableFriends.map((f) => {
                const alreadyPending = pendingIds.has(f.id);
                return (
                  <View key={f.id} style={styles.memberRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rankName}>{f.name}</Text>
                      {f.friendCode ? <Text style={styles.collectiveSub}>#{f.friendCode}</Text> : null}
                    </View>
                    <PressableScale
                      style={[styles.smallBtn, alreadyPending && { opacity: 0.55 }]}
                      onPress={() => handleInviteFriend(f.id)}
                      disabled={alreadyPending}
                      activeScale={0.95}
                    >
                      <Text style={styles.smallBtnText}>
                        {alreadyPending ? 'Convidado' : 'Convidar'}
                      </Text>
                    </PressableScale>
                  </View>
                );
              })}
            </View>
          )}
          <PressableScale style={styles.backBtn} onPress={() => setInviteMode(false)} activeScale={0.96}>
            <Text style={styles.backText}>Voltar ao grupo</Text>
          </PressableScale>
        </View>
      ) : loading && !detail ? (
        <SkeletonList count={3} height={64} />
      ) : error && !detail ? (
        <ErrorRetry message={error} onRetry={load} />
      ) : detail ? (
        <View style={styles.section}>
          <View style={styles.codeCard}>
            <View style={{ flex: 1 }}>
              <Text style={styles.eyebrow}>CÓDIGO DE CONVITE</Text>
              <Text style={styles.inviteCode}>{detail.inviteCode}</Text>
            </View>
            <PressableScale style={styles.smallBtn} onPress={handleCopyCode} activeScale={0.95}>
              <CopyIcon size={14} color={colors.blue} />
              <Text style={styles.smallBtnText}>Copiar</Text>
            </PressableScale>
            <PressableScale style={styles.smallBtn} onPress={handleShareCode} activeScale={0.95}>
              <Text style={styles.smallBtnText}>Enviar</Text>
            </PressableScale>
          </View>

          <View style={styles.topLinks}>
            <PressableScale style={styles.smallBtn} onPress={openInvitePicker} activeScale={0.95}>
              <PlusIcon size={14} color={colors.blue} />
              <Text style={styles.smallBtnText}>Convidar amigo</Text>
            </PressableScale>
            {detail.isOwner ? (
              <PressableScale style={styles.linkAction} onPress={handleRegenerateCode} activeScale={0.96}>
                <Text style={styles.linkActionText}>Gerar novo código</Text>
              </PressableScale>
            ) : null}
          </View>

          <View style={styles.collectiveCard}>
            <View style={styles.collectiveRow}>
              <Text style={styles.eyebrow}>META COLETIVA DE HOJE</Text>
              <Text style={styles.collectivePct}>{detail.collective.percentage}%</Text>
            </View>
            <View style={styles.track}>
              <LinearGradient
                colors={['#36a9e2', '#8cddff']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={[styles.fill, { width: `${Math.min(100, detail.collective.percentage)}%` }]}
              />
            </View>
            <Text style={styles.collectiveSub}>
              {numberFormat(detail.collective.consumedMl)} ml de {numberFormat(detail.collective.goalMl)} ml somados
            </Text>
          </View>

          <View style={styles.tabs}>
            {(['day', 'week'] as const).map((p) => {
              const active = period === p;
              return (
                <PressableScale
                  key={p}
                  style={[styles.tab, active && styles.tabActive]}
                  onPress={() => setPeriod(p)}
                  activeScale={0.96}
                >
                  <Text style={[styles.tabText, active && styles.tabTextActive]}>
                    {p === 'day' ? 'Dia' : 'Semana'}
                  </Text>
                </PressableScale>
              );
            })}
          </View>

          <Text style={styles.sectionHeading}>Ranking</Text>
          {detail.ranking.length === 0 ? (
            <EmptyState message="Nenhum membro visível no ranking." />
          ) : (
            <View style={styles.list}>
              {detail.ranking.map((entry) => {
                const isMe = entry.userId === myUserId;
                const diffLabel = isMe
                  ? entry.position === 1
                    ? 'Na liderança'
                    : `${entry.diffFromLeaderPct}% atrás do 1º`
                  : entry.diffFromMePct > 0
                    ? `+${entry.diffFromMePct}% na sua frente`
                    : entry.diffFromMePct < 0
                      ? `${Math.abs(entry.diffFromMePct)}% atrás de você`
                      : 'Empatado com você';
                return (
                  <View key={entry.userId} style={[styles.rankRow, isMe && styles.rankRowMe]}>
                    <Text style={styles.rankPos}>{entry.position}º</Text>
                    <View style={{ flex: 1, gap: 4 }}>
                      <View style={styles.rankTop}>
                        <Text style={styles.rankName}>
                          {entry.name}
                          {isMe ? ' (você)' : ''}
                        </Text>
                        <Text style={styles.rankPct}>{entry.percentage}%</Text>
                      </View>
                      <View style={styles.miniTrack}>
                        <View
                          style={[
                            styles.miniFill,
                            { width: `${Math.min(100, entry.percentage)}%` },
                            isMe && { backgroundColor: colors.aqua },
                          ]}
                        />
                      </View>
                      <Text style={styles.collectiveSub}>
                        {numberFormat(entry.consumedMl)} ml · {diffLabel}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          )}

          <View style={styles.compHeader}>
            <Text style={styles.sectionHeading}>Competições do grupo</Text>
            {onCreateCompetition ? (
              <PressableScale
                style={styles.smallBtn}
                onPress={() => {
                  onClose();
                  onCreateCompetition(detail.id);
                }}
                activeScale={0.95}
              >
                <Text style={styles.smallBtnText}>Nova competição</Text>
              </PressableScale>
            ) : null}
          </View>
          {detail.competitions.length === 0 ? (
            <EmptyState message="Nenhuma competição criada neste grupo ainda." />
          ) : (
            <View style={styles.list}>
              {detail.competitions.map((c) => (
                <PressableScale
                  key={c.id}
                  style={styles.compRow}
                  onPress={() => {
                    onClose();
                    onOpenCompetition?.(c.id);
                  }}
                  activeScale={0.98}
                >
                  <TrophyIcon
                    size={18}
                    color={c.status === 'scheduled' ? colors.aqua : colors.blue}
                  />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.rankName}>{c.title}</Text>
                    <Text style={styles.collectiveSub}>
                      {c.startDate} até {c.endDate}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.statusBadge,
                      c.status === 'scheduled' && styles.statusScheduled,
                      c.status === 'active' && styles.statusActive,
                    ]}
                  >
                    <Text style={styles.statusBadgeText}>{statusLabel(c.status)}</Text>
                  </View>
                </PressableScale>
              ))}
            </View>
          )}

          <Text style={styles.sectionHeading}>Membros ({detail.members.length})</Text>
          <View style={styles.list}>
            {detail.members.map((m) => (
              <View key={m.userId} style={styles.memberRow}>
                <PresenceDot online={m.online} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.rankName}>
                    {m.name} {m.role === 'owner' ? '· Dono' : ''}
                  </Text>
                  {m.friendCode ? <Text style={styles.collectiveSub}>#{m.friendCode}</Text> : null}
                </View>
                {detail.isOwner && m.userId !== myUserId ? (
                  <PressableScale
                    style={styles.removeBtn}
                    onPress={() => handleRemoveMember(m.userId)}
                    activeScale={0.95}
                  >
                    <Text style={styles.removeBtnText}>Remover</Text>
                  </PressableScale>
                ) : null}
              </View>
            ))}
          </View>

          {detail.pendingInvites.length > 0 ? (
            <>
              <Text style={styles.sectionHeading}>
                Convites pendentes ({detail.pendingInvites.length})
              </Text>
              <View style={styles.list}>
                {detail.pendingInvites.map((p) => (
                  <View key={p.userId} style={styles.memberRow}>
                    <Text style={styles.collectiveSub}>{p.name} · aguardando aceitar</Text>
                  </View>
                ))}
              </View>
            </>
          ) : null}

          <PressableScale style={styles.leaveBtn} onPress={handleLeave} activeScale={0.97}>
            <Text style={styles.leaveText}>Sair do grupo</Text>
          </PressableScale>
        </View>
      ) : null}
    </ModalSheet>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 14,
  },
  headRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    color: colors.text,
    fontSize: 21,
    fontWeight: '800',
    flex: 1,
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
    gap: 12,
  },
  eyebrow: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  codeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 13,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  inviteCode: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
    marginTop: 2,
  },
  topLinks: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 8,
    paddingHorizontal: 11,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(114, 208, 250, 0.3)',
    backgroundColor: 'rgba(114, 208, 250, 0.1)',
  },
  smallBtnText: {
    color: colors.blue,
    fontSize: 12.5,
    fontWeight: '700',
  },
  linkAction: {
    paddingVertical: 6,
  },
  linkActionText: {
    color: colors.blue,
    fontSize: 13,
    fontWeight: '700',
  },
  collectiveCard: {
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    gap: 8,
  },
  collectiveRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  collectivePct: {
    color: colors.blue,
    fontSize: 15,
    fontWeight: '800',
  },
  track: {
    height: 8,
    borderRadius: 99,
    backgroundColor: colors.progressTrack,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 99,
  },
  collectiveSub: {
    color: colors.muted,
    fontSize: 12,
  },
  tabs: {
    flexDirection: 'row',
    gap: 6,
    padding: 4,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  tab: {
    flex: 1,
    minHeight: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabActive: {
    backgroundColor: 'rgba(114, 208, 250, 0.15)',
  },
  tabText: {
    color: colors.muted,
    fontSize: 13.5,
    fontWeight: '700',
  },
  tabTextActive: {
    color: colors.blue,
  },
  sectionHeading: {
    color: colors.text,
    fontSize: 15.5,
    fontWeight: '800',
    marginTop: 4,
  },
  compHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  list: {
    gap: 8,
  },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  rankRowMe: {
    borderColor: 'rgba(94, 234, 212, 0.45)',
    backgroundColor: 'rgba(94, 234, 212, 0.08)',
  },
  rankPos: {
    color: colors.blue,
    fontSize: 14,
    fontWeight: '800',
    width: 28,
  },
  rankTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  rankName: {
    color: colors.text,
    fontSize: 14.5,
    fontWeight: '700',
  },
  rankPct: {
    color: colors.blue,
    fontSize: 13.5,
    fontWeight: '800',
  },
  miniTrack: {
    height: 5,
    borderRadius: 99,
    backgroundColor: colors.progressTrack,
    overflow: 'hidden',
  },
  miniFill: {
    height: '100%',
    borderRadius: 99,
    backgroundColor: colors.blue,
  },
  compRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  statusBadge: {
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: colors.surface2,
  },
  statusScheduled: {
    backgroundColor: 'rgba(94, 234, 212, 0.14)',
  },
  statusActive: {
    backgroundColor: 'rgba(114, 208, 250, 0.16)',
  },
  statusBadgeText: {
    color: colors.text,
    fontSize: 11,
    fontWeight: '700',
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  removeBtn: {
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 9,
    backgroundColor: 'rgba(248, 113, 113, 0.12)',
  },
  removeBtnText: {
    color: '#fca5a5',
    fontSize: 12,
    fontWeight: '700',
  },
  leaveBtn: {
    minHeight: 48,
    marginTop: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.25)',
    backgroundColor: 'rgba(248, 113, 113, 0.07)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  leaveText: {
    color: '#fca5a5',
    fontSize: 14.5,
    fontWeight: '700',
  },
  backBtn: {
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: '700',
  },
});
