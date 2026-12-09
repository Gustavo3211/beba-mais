import { LinearGradient } from 'expo-linear-gradient';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';

import { ApiError, apiRequest } from '../api/client';
import { CheckIcon, PencilIcon, TrashIcon, TrophyIcon } from '../components/Icons';
import { ModalSheet } from '../components/ModalSheet';
import { PresenceDot } from '../components/PresenceDot';
import { PressableScale } from '../components/PressableScale';
import { EmptyState, ErrorRetry, SkeletonList } from '../components/StateViews';
import { dateKey, litresFormat, numberFormat, shiftDate } from '../logic';
import { colors } from '../theme';

type ScoreEntry = {
  position: number;
  userId: number;
  name: string;
  online?: boolean;
  avgPercentage: number;
  goalDays: number;
  totalMl: number;
  avgMlPerDay: number;
  todayMl: number;
  todayPct: number;
  diffFromLeaderPct: number;
  diffFromMePct: number;
};

type CompetitionDetail = {
  id: number;
  title: string;
  creatorId: number;
  groupId: number | null;
  groupName: string | null;
  startDate: string;
  endDate: string;
  status: 'scheduled' | 'active' | 'finished';
  totalDays: number;
  elapsedDays: number;
  daysRemaining: number;
  frozen: boolean;
  isCreator: boolean;
  canEdit: boolean;
  myPosition: number | null;
  advantageText: string | null;
  winner: ScoreEntry | null;
  pendingParticipants: Array<{ userId: number; name: string; friendCode: string | null }>;
  scoreboard: ScoreEntry[];
};

type Props = {
  visible: boolean;
  token: string | null;
  myUserId: number | null;
  competitionId: number | null;
  createMode: boolean;
  presetGroupId?: number | null;
  onClose: () => void;
  onSaved: () => void;
  onToast: (message: string) => void;
};

export function CompetitionModal({
  visible,
  token,
  myUserId,
  competitionId,
  createMode,
  presetGroupId = null,
  onClose,
  onSaved,
  onToast,
}: Props) {
  const [mode, setMode] = useState<'detail' | 'create' | 'edit'>('detail');
  const [detail, setDetail] = useState<CompetitionDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [groupId, setGroupId] = useState<number | null>(null);
  const [groups, setGroups] = useState<Array<{ id: number; name: string }>>([]);
  const [friends, setFriends] = useState<Array<{ id: number; name: string }>>([]);
  const [selectedFriends, setSelectedFriends] = useState<number[]>([]);
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);

  const loadFormOptions = useCallback(async () => {
    if (!token) return;
    try {
      const [gRes, fRes] = await Promise.all([
        apiRequest<{ groups: Array<{ id: number; name: string }> }>('/api/v1/groups', { token }),
        apiRequest<{ friends: Array<{ id: number; name: string }> }>('/api/v1/social/friends', {
          token,
        }),
      ]);
      setGroups(gRes.groups);
      setFriends(fRes.friends);
    } catch {
      // ignore
    }
  }, [token]);

  const loadDetail = useCallback(async () => {
    if (!token || !competitionId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ competition: CompetitionDetail }>(
        `/api/v1/competitions/${competitionId}`,
        { token }
      );
      setDetail(res.competition);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar a competição.');
    } finally {
      setLoading(false);
    }
  }, [token, competitionId]);

  useEffect(() => {
    if (!visible) return;
    setFormErr('');
    if (createMode) {
      const today = new Date();
      setMode('create');
      setTitle('');
      setStartDate(dateKey(today));
      setEndDate(dateKey(shiftDate(today, 6)));
      setGroupId(presetGroupId ?? null);
      setSelectedFriends([]);
      loadFormOptions();
    } else {
      setMode('detail');
      loadDetail();
    }
  }, [visible, createMode, presetGroupId, loadDetail, loadFormOptions]);

  const applyPresetRange = (offsetStart: number, durationDays: number) => {
    const start = shiftDate(new Date(), offsetStart);
    const end = shiftDate(start, durationDays - 1);
    setStartDate(dateKey(start));
    setEndDate(dateKey(end));
  };

  const openEdit = () => {
    if (!detail) return;
    setTitle(detail.title);
    setStartDate(detail.startDate);
    setEndDate(detail.endDate);
    setFormErr('');
    setMode('edit');
  };

  const toggleFriend = (id: number) => {
    setSelectedFriends((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = async () => {
    if (!token || busy) return;
    if (title.trim().length < 2) {
      setFormErr('Informe um título (mín. 2 caracteres).');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      setFormErr('Use datas no formato AAAA-MM-DD.');
      return;
    }
    if (startDate > endDate) {
      setFormErr('A data inicial deve ser menor ou igual à final.');
      return;
    }

    setBusy(true);
    setFormErr('');
    try {
      if (mode === 'create') {
        await apiRequest('/api/v1/competitions', {
          method: 'POST',
          token,
          body: {
            title: title.trim(),
            startDate,
            endDate,
            groupId: groupId ?? null,
            participantIds: groupId ? [] : selectedFriends,
          },
        });
        onToast('Competição criada! Os convidados receberam o convite no sino.');
        onSaved();
        onClose();
      } else if (mode === 'edit' && detail) {
        const res = await apiRequest<{ competition: CompetitionDetail }>(
          `/api/v1/competitions/${detail.id}`,
          {
            method: 'PATCH',
            token,
            body: { title: title.trim(), startDate, endDate },
          }
        );
        setDetail(res.competition);
        setMode('detail');
        onToast('Competição atualizada.');
        onSaved();
      }
    } catch (err) {
      setFormErr(err instanceof ApiError ? err.message : 'Erro ao salvar competição.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!token || !detail || busy) return;
    setBusy(true);
    try {
      await apiRequest(`/api/v1/competitions/${detail.id}`, { method: 'DELETE', token });
      onToast('Competição excluída.');
      onSaved();
      onClose();
    } catch {
      onToast('Não foi possível excluir a competição.');
    } finally {
      setBusy(false);
    }
  };

  const progressRatio =
    detail && detail.totalDays > 0
      ? Math.min(100, Math.round((detail.elapsedDays / detail.totalDays) * 100))
      : 0;

  return (
    <ModalSheet visible={visible} onClose={onClose}>
      <View style={styles.head}>
        <Text style={styles.title} numberOfLines={1}>
          {mode === 'create'
            ? 'Nova competição'
            : mode === 'edit'
              ? 'Editar competição'
              : detail?.title ?? 'Competição'}
        </Text>
        <View style={styles.headRight}>
          {mode === 'detail' && detail ? (
            <PressableScale style={styles.refreshBtn} onPress={loadDetail} activeScale={0.95}>
              <Text style={styles.refreshText}>Atualizar</Text>
            </PressableScale>
          ) : null}
          <PressableScale style={styles.closeBtn} onPress={onClose} activeScale={0.9} overlayRadius={13}>
            <Text style={styles.closeLabel}>×</Text>
          </PressableScale>
        </View>
      </View>

      {mode === 'detail' ? (
        loading && !detail ? (
          <SkeletonList count={3} height={60} />
        ) : error && !detail ? (
          <ErrorRetry message={error} onRetry={loadDetail} />
        ) : detail ? (
          <View style={styles.section}>
            <View style={styles.metaCard}>
              <View style={styles.metaTop}>
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={styles.metaPeriod}>
                    {detail.startDate} até {detail.endDate}
                    {detail.groupName ? ` · ${detail.groupName}` : ''}
                  </Text>
                  <Text style={styles.metaCountdown}>
                    {detail.status === 'finished'
                      ? 'Encerrada · Placar congelado'
                      : detail.status === 'scheduled'
                        ? `Agendada · começa em ${detail.daysRemaining} ${detail.daysRemaining === 1 ? 'dia' : 'dias'}`
                        : `Dia ${detail.elapsedDays} de ${detail.totalDays} · termina em ${detail.daysRemaining} ${detail.daysRemaining === 1 ? 'dia' : 'dias'}`}
                  </Text>
                </View>
                {detail.canEdit ? (
                  <PressableScale style={styles.editChip} onPress={openEdit} activeScale={0.95}>
                    <PencilIcon size={14} color={colors.blue} />
                    <Text style={styles.editChipText}>Editar</Text>
                  </PressableScale>
                ) : null}
              </View>

              <View style={styles.periodTrack}>
                <View style={[styles.periodFill, { width: `${progressRatio}%` }]} />
              </View>

              {detail.advantageText ? (
                <Text style={styles.advantageText}>{detail.advantageText}</Text>
              ) : null}
            </View>

            {detail.status === 'finished' && detail.winner ? (
              <View style={styles.winnerCard}>
                <TrophyIcon size={24} color={colors.aqua} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.winnerLabel}>VENCEDOR</Text>
                  <Text style={styles.winnerName}>{detail.winner.name}</Text>
                  <Text style={styles.winnerSub}>
                    Média de {detail.winner.avgPercentage}% · {detail.winner.goalDays} dias na meta
                  </Text>
                </View>
              </View>
            ) : null}

            <Text style={styles.sectionTitle}>Placar ({detail.scoreboard.length})</Text>
            {detail.scoreboard.length === 0 ? (
              <EmptyState message="Nenhum participante visível." />
            ) : (
              <View style={styles.list}>
                {detail.scoreboard.map((entry) => {
                  const isMe = entry.userId === myUserId;
                  const diffLabel = isMe
                    ? entry.position === 1
                      ? 'Líder'
                      : `${entry.diffFromLeaderPct}% atrás do 1º`
                    : entry.diffFromMePct > 0
                      ? `+${entry.diffFromMePct}% à sua frente`
                      : entry.diffFromMePct < 0
                        ? `${Math.abs(entry.diffFromMePct)}% atrás de você`
                        : 'Empatado com você';
                  return (
                    <View key={entry.userId} style={[styles.scoreRow, isMe && styles.scoreRowMe]}>
                      <View
                        style={[
                          styles.posBadge,
                          entry.position === 1 && styles.posFirst,
                          entry.position === 2 && styles.posSecond,
                        ]}
                      >
                        <Text style={styles.scorePos}>{entry.position}º</Text>
                      </View>
                      <View style={{ flex: 1, gap: 4 }}>
                        <View style={styles.scoreTop}>
                          <PresenceDot online={entry.online} />
                          <Text style={styles.scoreName}>
                            {entry.name}
                            {isMe ? ' (você)' : ''}
                          </Text>
                          <Text style={styles.scorePct}>{entry.avgPercentage}%</Text>
                        </View>
                        <View style={styles.track}>
                          <View
                            style={[
                              styles.fill,
                              { width: `${Math.min(100, entry.avgPercentage)}%` },
                              isMe && { backgroundColor: colors.aqua },
                            ]}
                          />
                        </View>
                        <View style={styles.metricsRow}>
                          <Text style={styles.goalDaysText}>
                            {entry.goalDays}d na meta · {litresFormat(entry.totalMl)} L · {numberFormat(entry.avgMlPerDay)} ml/dia
                          </Text>
                        </View>
                        <Text style={styles.diffTag}>{diffLabel}</Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}

            {detail.pendingParticipants.length > 0 ? (
              <View style={{ gap: 6 }}>
                <Text style={styles.sectionTitle}>
                  Convites pendentes ({detail.pendingParticipants.length})
                </Text>
                <View style={styles.chipsWrap}>
                  {detail.pendingParticipants.map((p) => (
                    <View key={p.userId} style={styles.pendingChip}>
                      <Text style={styles.pendingChipText}>{p.name}</Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {detail.isCreator ? (
              <PressableScale style={styles.deleteBtn} onPress={handleDelete} activeScale={0.97}>
                <TrashIcon size={16} color="#f87171" />
                <Text style={styles.deleteText}>Excluir competição</Text>
              </PressableScale>
            ) : null}
          </View>
        ) : null
      ) : (
        <View style={styles.section}>
          <Text style={styles.label}>Título</Text>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="Ex: Desafio 7 dias"
            placeholderTextColor={colors.navInactive}
            style={styles.input}
          />

          <View style={styles.presets}>
            <PressableScale
              style={styles.presetChip}
              onPress={() => applyPresetRange(0, 7)}
              activeScale={0.95}
            >
              <Text style={styles.presetText}>Hoje + 7 dias</Text>
            </PressableScale>
            <PressableScale
              style={styles.presetChip}
              onPress={() => applyPresetRange(1, 7)}
              activeScale={0.95}
            >
              <Text style={styles.presetText}>Amanhã + 7 dias</Text>
            </PressableScale>
          </View>

          <View style={styles.datesRow}>
            <View style={{ flex: 1, gap: 5 }}>
              <Text style={styles.label}>Início</Text>
              <TextInput
                value={startDate}
                onChangeText={setStartDate}
                placeholder="AAAA-MM-DD"
                placeholderTextColor={colors.navInactive}
                style={styles.input}
              />
            </View>
            <View style={{ flex: 1, gap: 5 }}>
              <Text style={styles.label}>Término</Text>
              <TextInput
                value={endDate}
                onChangeText={setEndDate}
                placeholder="AAAA-MM-DD"
                placeholderTextColor={colors.navInactive}
                style={styles.input}
              />
            </View>
          </View>

          {mode === 'create' ? (
            <>
              {groups.length > 0 ? (
                <>
                  <Text style={styles.label}>Participantes</Text>
                  <View style={styles.chipsWrap}>
                    <PressableScale
                      style={[styles.choiceChip, groupId === null && styles.choiceChipActive]}
                      onPress={() => setGroupId(null)}
                      activeScale={0.95}
                    >
                      <Text style={[styles.choiceText, groupId === null && styles.choiceTextActive]}>
                        Escolher amigos
                      </Text>
                    </PressableScale>
                    {groups.map((g) => {
                      const active = groupId === g.id;
                      return (
                        <PressableScale
                          key={g.id}
                          style={[styles.choiceChip, active && styles.choiceChipActive]}
                          onPress={() => setGroupId(g.id)}
                          activeScale={0.95}
                        >
                          <Text style={[styles.choiceText, active && styles.choiceTextActive]}>
                            Grupo: {g.name}
                          </Text>
                        </PressableScale>
                      );
                    })}
                  </View>
                </>
              ) : null}

              {groupId === null ? (
                <>
                  <Text style={styles.label}>Convidar amigos</Text>
                  {friends.length === 0 ? (
                    <Text style={styles.metaPeriod}>
                      Você ainda não tem amigos adicionados. Você pode criar mesmo assim ou adicionar amigos na aba Social primeiro.
                    </Text>
                  ) : (
                    <View style={styles.chipsWrap}>
                      {friends.map((f) => {
                        const active = selectedFriends.includes(f.id);
                        return (
                          <PressableScale
                            key={f.id}
                            style={[styles.choiceChip, active && styles.choiceChipActive]}
                            onPress={() => toggleFriend(f.id)}
                            activeScale={0.95}
                          >
                            {active ? <CheckIcon size={13} color={colors.blue} /> : null}
                            <Text style={[styles.choiceText, active && styles.choiceTextActive]}>
                              {f.name}
                            </Text>
                          </PressableScale>
                        );
                      })}
                    </View>
                  )}
                </>
              ) : null}
            </>
          ) : null}

          {formErr ? <Text style={styles.errorText}>{formErr}</Text> : null}

          <PressableScale onPress={handleSubmit} disabled={busy} activeScale={0.98}>
            <LinearGradient
              colors={['#8cddff', '#53bcef']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.primaryBtn}
            >
              {busy ? (
                <ActivityIndicator color={colors.blueDark} />
              ) : (
                <Text style={styles.primaryLabel}>
                  {mode === 'create' ? 'Criar competição' : 'Salvar alterações'}
                </Text>
              )}
            </LinearGradient>
          </PressableScale>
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
    fontSize: 20,
    fontWeight: '800',
    flex: 1,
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
    gap: 12,
  },
  metaCard: {
    padding: 13,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    gap: 9,
  },
  metaTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  metaPeriod: {
    color: colors.muted,
    fontSize: 12.5,
  },
  metaCountdown: {
    color: colors.blue,
    fontSize: 14.5,
    fontWeight: '800',
  },
  periodTrack: {
    height: 5,
    borderRadius: 99,
    backgroundColor: colors.progressTrack,
    overflow: 'hidden',
  },
  periodFill: {
    height: '100%',
    borderRadius: 99,
    backgroundColor: colors.aqua,
  },
  advantageText: {
    color: colors.aqua,
    fontSize: 13,
    fontWeight: '700',
  },
  editChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(114, 208, 250, 0.3)',
    backgroundColor: 'rgba(114, 208, 250, 0.1)',
  },
  editChipText: {
    color: colors.blue,
    fontSize: 12.5,
    fontWeight: '700',
  },
  winnerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(94, 234, 212, 0.4)',
    backgroundColor: 'rgba(94, 234, 212, 0.1)',
  },
  winnerLabel: {
    color: colors.aqua,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  winnerName: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
  },
  winnerSub: {
    color: colors.muted,
    fontSize: 12.5,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 15.5,
    fontWeight: '800',
  },
  list: {
    gap: 8,
  },
  scoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  scoreRowMe: {
    borderColor: 'rgba(94, 234, 212, 0.45)',
    backgroundColor: 'rgba(94, 234, 212, 0.08)',
  },
  posBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  posFirst: {
    backgroundColor: 'rgba(94, 234, 212, 0.2)',
  },
  posSecond: {
    backgroundColor: 'rgba(114, 208, 250, 0.18)',
  },
  scorePos: {
    color: colors.blue,
    fontSize: 13.5,
    fontWeight: '800',
  },
  scoreTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  scoreName: {
    color: colors.text,
    fontSize: 14.5,
    fontWeight: '700',
  },
  scorePct: {
    color: colors.blue,
    fontSize: 14,
    fontWeight: '800',
  },
  track: {
    height: 5,
    borderRadius: 99,
    backgroundColor: colors.progressTrack,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 99,
    backgroundColor: colors.blue,
  },
  metricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  goalDaysText: {
    color: colors.muted,
    fontSize: 11.5,
  },
  diffTag: {
    color: colors.aqua,
    fontSize: 11.5,
    fontWeight: '700',
  },
  pendingChip: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  pendingChipText: {
    color: colors.muted,
    fontSize: 12,
  },
  deleteBtn: {
    minHeight: 46,
    marginTop: 4,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.28)',
    backgroundColor: 'rgba(248, 113, 113, 0.08)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  deleteText: {
    color: '#fca5a5',
    fontSize: 14,
    fontWeight: '700',
  },
  label: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '700',
  },
  input: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
    color: colors.text,
    fontSize: 15,
  },
  presets: {
    flexDirection: 'row',
    gap: 8,
  },
  presetChip: {
    flex: 1,
    minHeight: 38,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetText: {
    color: colors.blue,
    fontSize: 12.5,
    fontWeight: '700',
  },
  datesRow: {
    flexDirection: 'row',
    gap: 10,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  choiceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
  },
  choiceChipActive: {
    borderColor: colors.blue,
    backgroundColor: 'rgba(114, 208, 250, 0.14)',
  },
  choiceText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '700',
  },
  choiceTextActive: {
    color: colors.blue,
  },
  errorText: {
    color: '#fca5a5',
    fontSize: 13,
  },
  primaryBtn: {
    minHeight: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryLabel: {
    color: colors.blueDark,
    fontSize: 15.5,
    fontWeight: '800',
  },
});
