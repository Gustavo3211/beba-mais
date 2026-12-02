import * as Clipboard from 'expo-clipboard';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useCallback, useEffect, useState } from 'react';
import { Share, StyleSheet, Text, View } from 'react-native';

import { ApiError, apiRequest } from '../api/client';
import { CopyIcon, TrophyIcon } from '../components/Icons';
import { ModalSheet } from '../components/ModalSheet';
import { PressableScale } from '../components/PressableScale';
import { EmptyState, ErrorRetry, SkeletonList } from '../components/StateViews';
import { numberFormat } from '../logic';
import { colors } from '../theme';

export type GroupCompetitionSummary = {
  id: number;
  title: string;
  startDate: string;
  endDate: string;
  status: 'scheduled' | 'active' | 'finished';
  myPosition: number | null;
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
  }>;
  ranking: Array<{
    position: number;
    userId: number;
    name: string;
    consumedMl: number;
    goalMl: number;
    percentage: number;
  }>;
};

type Props = {
  visible: boolean;
  groupId: number | null;
  token: string | null;
  myUserId: number | null;
  competitions?: GroupCompetitionSummary[];
  onClose: () => void;
  onChanged: () => void;
  onOpenCompetition?: (compId: number) => void;
  onCreateCompetition?: (groupId: number) => void;
  onToast: (message: string) => void;
};

export function GroupDetailModal({
  visible,
  groupId,
  token,
  myUserId,
  competitions = [],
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
    if (visible && groupId) load();
  }, [visible, groupId, load]);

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

  return (
    <ModalSheet visible={visible} onClose={onClose}>
      <View style={styles.head}>
        <Text style={styles.title} numberOfLines={1}>
          {detail?.name ?? 'Grupo'}
        </Text>
        <PressableScale style={styles.closeBtn} onPress={onClose} activeScale={0.9} overlayRadius={13}>
          <Text style={styles.closeLabel}>×</Text>
        </PressableScale>
      </View>

      {loading && !detail ? (
        <SkeletonList count={3} height={64} />
      ) : error && !detail ? (
        <ErrorRetry message={error} onRetry={load} />
      ) : detail ? (
        <View style={styles.section}>
          {/* Código de convite */}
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

          {detail.isOwner ? (
            <PressableScale style={styles.linkAction} onPress={handleRegenerateCode} activeScale={0.96}>
              <Text style={styles.linkActionText}>Gerar novo código de convite</Text>
            </PressableScale>
          ) : null}

          {/* Meta coletiva */}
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

          {/* Seletor Dia | Semana */}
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

          {/* Ranking */}
          <Text style={styles.sectionHeading}>Ranking</Text>
          {detail.ranking.length === 0 ? (
            <EmptyState message="Nenhum membro visível no ranking." />
          ) : (
            <View style={styles.list}>
              {detail.ranking.map((entry) => {
                const isMe = entry.userId === myUserId;
                return (
                  <View key={entry.userId} style={[styles.rankRow, isMe && styles.rankRowMe]}>
                    <Text style={styles.rankPos}>#{entry.position}</Text>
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
                          ]}
                        />
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          )}

          {/* Competições do grupo */}
          <View style={styles.compHeader}>
            <Text style={styles.sectionHeading}>Competições</Text>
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
          {competitions.length === 0 ? (
            <EmptyState message="Nenhuma competição criada neste grupo ainda." />
          ) : (
            <View style={styles.list}>
              {competitions.map((c) => (
                <PressableScale
                  key={c.id}
                  style={styles.compRow}
                  onPress={() => {
                    onClose();
                    onOpenCompetition?.(c.id);
                  }}
                  activeScale={0.98}
                >
                  <TrophyIcon size={17} color={colors.blue} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rankName}>{c.title}</Text>
                    <Text style={styles.collectiveSub}>
                      {c.startDate} até {c.endDate} · {c.status}
                    </Text>
                  </View>
                  {c.myPosition ? <Text style={styles.rankPct}>#{c.myPosition}</Text> : null}
                </PressableScale>
              ))}
            </View>
          )}

          {/* Membros */}
          <Text style={styles.sectionHeading}>Membros ({detail.members.length})</Text>
          <View style={styles.list}>
            {detail.members.map((m) => (
              <View key={m.userId} style={styles.memberRow}>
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
    alignSelf: 'flex-start',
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
    borderColor: 'rgba(114, 208, 250, 0.45)',
    backgroundColor: 'rgba(114, 208, 250, 0.08)',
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
});
