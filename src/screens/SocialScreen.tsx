import * as Clipboard from 'expo-clipboard';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';

import { ApiError, apiRequest } from '../api/client';
import { CopyIcon, PlusIcon, TrophyIcon, UsersIcon } from '../components/Icons';
import { ModalSheet } from '../components/ModalSheet';
import { PresenceDot } from '../components/PresenceDot';
import { PressableScale } from '../components/PressableScale';
import { RefreshButton } from '../components/RefreshButton';
import { EmptyState, ErrorRetry, SkeletonList } from '../components/StateViews';
import { useAppActive } from '../hooks/useAppActive';
import { dayTotal, numberFormat, todayKey } from '../logic';
import { colors } from '../theme';
import { AppState, UserProfile } from '../types';
import { GroupDetailModal } from './GroupDetailModal';

type SubTab = 'friends' | 'groups' | 'competitions';
type FriendshipStatus = 'none' | 'pending_sent' | 'pending_received' | 'friends';

type FriendRankEntry = {
  position: number;
  userId: number;
  name: string;
  friendCode: string | null;
  consumedMl: number;
  goalMl: number;
  percentage: number;
  isMe: boolean;
  online?: boolean;
  diffFromMePct: number;
  diffFromMeMl: number;
  diffFromLeaderPct: number;
};

type SearchUserResult = {
  id: number;
  name: string;
  friendCode: string | null;
  friendshipStatus: FriendshipStatus;
};

type GroupItem = {
  id: number;
  name: string;
  inviteCode: string;
  memberCount: number;
  myPosition: number | null;
};

type UserSocialProfile = {
  id: number;
  name: string;
  friendCode: string | null;
  friendshipStatus: FriendshipStatus;
  privateProfile: boolean;
  online?: boolean;
  today: { consumedMl: number; goalMl: number; percentage: number } | null;
};

export type CompetitionListItem = {
  id: number;
  title: string;
  groupId: number | null;
  groupName?: string | null;
  startDate: string;
  endDate: string;
  status: 'scheduled' | 'active' | 'finished';
  totalDays?: number;
  elapsedDays?: number;
  daysRemaining?: number;
  myPosition: number | null;
  advantageText?: string | null;
  participantsCount?: number;
  winnerName?: string | null;
};

type Props = {
  state: AppState;
  token: string | null;
  user: UserProfile | null;
  competitions?: CompetitionListItem[];
  competitionsLoading?: boolean;
  onOpenAuth: () => void;
  onOpenCompetition?: (compId: number) => void;
  onOpenCreateCompetition?: (presetGroupId?: number | null) => void;
  onRefreshSocialRef?: React.MutableRefObject<(() => Promise<void> | void) | null>;
  onRefreshCompetitions?: () => void;
  onChangedInbox?: () => void;
  onToast: (message: string) => void;
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function SocialScreen({
  state,
  token,
  user,
  competitions = [],
  competitionsLoading = false,
  onOpenAuth,
  onOpenCompetition,
  onOpenCreateCompetition,
  onRefreshSocialRef,
  onRefreshCompetitions,
  onChangedInbox,
  onToast,
}: Props) {
  const [subTab, setSubTab] = useState<SubTab>('friends');
  const [ranking, setRanking] = useState<FriendRankEntry[]>([]);
  const [myPosition, setMyPosition] = useState<number | null>(null);
  const [advantageText, setAdvantageText] = useState<string | null>(null);
  const [hiddenByPrivacy, setHiddenByPrivacy] = useState(false);
  const [groups, setGroups] = useState<GroupItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Busca de amigos
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchUserResult[]>([]);
  const [searching, setSearching] = useState(false);

  // Perfil do amigo
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [selectedProfile, setSelectedProfile] = useState<UserSocialProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  // Grupos
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupCode, setNewGroupCode] = useState('');
  const [groupFormErr, setGroupFormErr] = useState('');
  const [joinGroupOpen, setJoinGroupOpen] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState<number | null>(null);

  const loadedRef = useRef(false);
  const isAppActive = useAppActive();

  const loadAll = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!token) return;
      // Polling/SSE: sem skeleton e sem apagar dados atuais se a rede falhar.
      const silent = Boolean(opts?.silent && loadedRef.current);
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const [rankRes, groupsRes] = await Promise.all([
          apiRequest<{
            hiddenByPrivacy: boolean;
            myPosition: number | null;
            advantageText: string | null;
            ranking: FriendRankEntry[];
          }>('/api/v1/social/ranking', { token }),
          apiRequest<{ groups: GroupItem[] }>('/api/v1/groups', { token }),
        ]);
        setRanking(rankRes.ranking);
        setMyPosition(rankRes.myPosition);
        setAdvantageText(rankRes.advantageText ?? null);
        setHiddenByPrivacy(rankRes.hiddenByPrivacy);
        setGroups(groupsRes.groups);
        loadedRef.current = true;
        if (silent) setError(null);
      } catch (err) {
        if (!silent) {
          setError(err instanceof ApiError ? err.message : 'Não foi possível carregar o Social.');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    loadedRef.current = false;
    if (token) loadAll();
  }, [token, loadAll]);

  // Tempo real sem fechar o app: polling enquanto a tela está visível +
  // refresh ao voltar do background. O SSE social (via App) chama loadAll
  // na hora; o polling cobre quando o SSE cai.
  const pollPrimedRef = useRef(false);
  useEffect(() => {
    if (!token || !isAppActive) return;
    // Na primeira vez o efeito de mount já está buscando; nas próximas
    // (volta do background) busca na hora e segue no intervalo.
    if (pollPrimedRef.current) {
      loadAll({ silent: true });
    } else {
      pollPrimedRef.current = true;
    }
    const timer = setInterval(() => loadAll({ silent: true }), 30_000);
    return () => clearInterval(timer);
  }, [token, isAppActive, loadAll]);

  useEffect(() => {
    if (!onRefreshSocialRef) return;
    onRefreshSocialRef.current = loadAll;
    // Sem isto, aceitar um pedido com a tela Social desmontada chamava o
    // loadAll de uma instância morta e o amigo só aparecia ao reabrir o app.
    return () => {
      if (onRefreshSocialRef.current === loadAll) {
        onRefreshSocialRef.current = null;
      }
    };
  }, [onRefreshSocialRef, loadAll]);

  const handleCopyCode = async () => {
    if (!user?.friendCode) return;
    await Clipboard.setStringAsync(user.friendCode);
    onToast(`Código ${user.friendCode} copiado!`);
  };

  const runSearch = async (queryText: string) => {
    setSearchQuery(queryText);
    if (!token || queryText.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    setSearching(true);
    try {
      const res = await apiRequest<{ users: SearchUserResult[] }>(
        `/api/v1/social/users/search?q=${encodeURIComponent(queryText.trim())}`,
        { token }
      );
      setSearchResults(res.users);
    } catch {
      // ignore
    } finally {
      setSearching(false);
    }
  };

  const handleFriendAction = async (targetId: number, currentStatus: FriendshipStatus) => {
    if (!token) return;
    try {
      if (currentStatus === 'none') {
        const res = await apiRequest<{ status: FriendshipStatus }>(
          `/api/v1/social/friends/request/${targetId}`,
          { method: 'POST', token }
        );
        setSearchResults((prev) =>
          prev.map((u) => (u.id === targetId ? { ...u, friendshipStatus: res.status } : u))
        );
        if (selectedProfile?.id === targetId) {
          setSelectedProfile({ ...selectedProfile, friendshipStatus: res.status });
        }
        onToast(res.status === 'friends' ? 'Amizade confirmada!' : 'Pedido de amizade enviado!');
        if (res.status === 'friends') loadAll();
      } else if (currentStatus === 'pending_received') {
        await apiRequest(`/api/v1/social/friends/requests/${targetId}/respond`, {
          method: 'POST',
          token,
          body: { accept: true },
        });
        setSearchResults((prev) =>
          prev.map((u) => (u.id === targetId ? { ...u, friendshipStatus: 'friends' } : u))
        );
        if (selectedProfile?.id === targetId) {
          setSelectedProfile({ ...selectedProfile, friendshipStatus: 'friends' });
        }
        onToast('Amizade aceita!');
        onChangedInbox?.();
        loadAll();
      } else if (currentStatus === 'friends') {
        await apiRequest(`/api/v1/social/friends/${targetId}`, {
          method: 'DELETE',
          token,
        });
        setSearchResults((prev) =>
          prev.map((u) => (u.id === targetId ? { ...u, friendshipStatus: 'none' } : u))
        );
        if (selectedProfile?.id === targetId) {
          setSelectedProfile({ ...selectedProfile, friendshipStatus: 'none' });
        }
        onToast('Amizade removida.');
        loadAll();
      }
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Não foi possível atualizar.');
    }
  };

  const openUserProfile = async (userId: number) => {
    if (!token || userId === user?.id) return;
    setSelectedUserId(userId);
    setSelectedProfile(null);
    setProfileLoading(true);
    try {
      const res = await apiRequest<{ profile: UserSocialProfile }>(
        `/api/v1/social/users/${userId}`,
        { token }
      );
      setSelectedProfile(res.profile);
    } catch {
      onToast('Não foi possível abrir o perfil.');
      setSelectedUserId(null);
    } finally {
      setProfileLoading(false);
    }
  };

  const handleBlock = async (targetId: number) => {
    if (!token) return;
    try {
      await apiRequest(`/api/v1/social/block/${targetId}`, { method: 'POST', token });
      setSelectedUserId(null);
      onToast('Usuário bloqueado.');
      onChangedInbox?.();
      loadAll();
    } catch {
      onToast('Não foi possível bloquear.');
    }
  };

  const submitCreateGroup = async () => {
    if (!token) return;
    if (newGroupName.trim().length < 2) {
      setGroupFormErr('Nome deve ter pelo menos 2 caracteres.');
      return;
    }
    setGroupFormErr('');
    try {
      const res = await apiRequest<{ group: { id: number } }>('/api/v1/groups', {
        method: 'POST',
        token,
        body: {
          name: newGroupName.trim(),
          ...(newGroupCode.trim() ? { inviteCode: newGroupCode.trim() } : {}),
        },
      });
      setCreateGroupOpen(false);
      setNewGroupName('');
      setNewGroupCode('');
      onToast('Grupo criado!');
      loadAll();
      setSelectedGroupId(res.group.id);
    } catch (err) {
      setGroupFormErr(err instanceof ApiError ? err.message : 'Erro ao criar grupo.');
    }
  };

  const submitJoinGroup = async () => {
    if (!token) return;
    if (joinCode.trim().length < 3) {
      setGroupFormErr('Digite o código de convite.');
      return;
    }
    setGroupFormErr('');
    try {
      const res = await apiRequest<{ group: { id: number; name: string } }>('/api/v1/groups/join', {
        method: 'POST',
        token,
        body: { inviteCode: joinCode.trim() },
      });
      setJoinGroupOpen(false);
      setJoinCode('');
      onToast(`Entrou em ${res.group.name}!`);
      loadAll();
      setSelectedGroupId(res.group.id);
    } catch (err) {
      setGroupFormErr(err instanceof ApiError ? err.message : 'Código não encontrado.');
    }
  };

  if (!token || !user) {
    return (
      <View>
        <View style={styles.head}>
          <Text style={styles.title}>Social</Text>
        </View>
        <View style={styles.inviteCard}>
          <View style={styles.inviteIcon}>
            <UsersIcon size={30} color={colors.blue} />
          </View>
          <Text style={styles.inviteTitle}>Hidrate-se junto com amigos</Text>
          <Text style={styles.inviteText}>
            Crie sua conta gratuita para adicionar amigos, acompanhar grupos e participar de competições.
          </Text>
          <PressableScale onPress={onOpenAuth} activeScale={0.98} overlayRadius={14} style={{ width: '100%' }}>
            <LinearGradient
              colors={['#8cddff', '#53bcef']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryLabel}>Criar conta</Text>
            </LinearGradient>
          </PressableScale>
        </View>
      </View>
    );
  }

  const todayMl = dayTotal(state.records, todayKey());
  const todayPct = Math.round((todayMl / Math.max(1, state.settings.goal)) * 100);

  return (
    <View>
      <View style={styles.head}>
        <Text style={styles.title}>Social</Text>
        <RefreshButton
          onPress={() => {
            void loadAll();
            onRefreshCompetitions?.();
          }}
          refreshing={loading}
          label="Atualizar social"
        />
      </View>

      <LinearGradient
        colors={['#142631', '#101b25']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.summaryCard}
      >
        <View style={styles.summaryTop}>
          <View style={styles.summaryCol}>
            <Text style={styles.eyebrow}>SEU DIA</Text>
            <Text style={styles.summaryBig}>{todayPct}% da meta</Text>
            <Text style={styles.summarySub}>{numberFormat(todayMl)} ml hoje</Text>
          </View>
          <View style={styles.summaryColRight}>
            <Text style={styles.eyebrow}>POSIÇÃO</Text>
            <Text style={styles.summaryBig}>
              {hiddenByPrivacy ? 'Discreto' : myPosition ? `${myPosition}º` : '—'}
            </Text>
            <Text style={styles.summarySub}>entre amigos</Text>
          </View>
        </View>
        {advantageText ? <Text style={styles.advantageBanner}>{advantageText}</Text> : null}
      </LinearGradient>

      <View style={styles.tabs}>
        {(
          [
            { key: 'friends', label: 'Amigos' },
            { key: 'groups', label: 'Grupos' },
            { key: 'competitions', label: 'Competições' },
          ] as const
        ).map((item) => {
          const active = subTab === item.key;
          return (
            <PressableScale
              key={item.key}
              style={[styles.tab, active && styles.tabActive]}
              onPress={() => setSubTab(item.key)}
              activeScale={0.96}
              overlayRadius={11}
            >
              <Text style={[styles.tabText, active && styles.tabTextActive]}>{item.label}</Text>
            </PressableScale>
          );
        })}
      </View>

      {error ? <ErrorRetry message={error} onRetry={loadAll} /> : null}

      {/* Aba Amigos */}
      {subTab === 'friends' ? (
        <View style={styles.section}>
          <View style={styles.friendsTopBar}>
            {user.friendCode ? (
              <PressableScale style={styles.friendCodeChip} onPress={handleCopyCode} activeScale={0.96}>
                <Text style={styles.friendCodeLabel}>Código: </Text>
                <Text style={styles.friendCodeValue}>{user.friendCode}</Text>
                <CopyIcon size={13} color={colors.blue} />
              </PressableScale>
            ) : (
              <View />
            )}
            <PressableScale
              style={styles.addFriendBtn}
              onPress={() => {
                setSearchQuery('');
                setSearchResults([]);
                setSearchOpen(true);
              }}
              activeScale={0.95}
            >
              <PlusIcon size={15} color={colors.blueDark} />
              <Text style={styles.addFriendLabel}>Adicionar</Text>
            </PressableScale>
          </View>

          {loading ? (
            <SkeletonList count={3} height={64} />
          ) : ranking.length === 0 ? (
            <EmptyState
              message="Adicione amigos pelo nome, e-mail ou código. Quando eles aceitarem no sino de notificações, aparecem aqui."
              actionLabel="+ Adicionar amigo"
              onAction={() => setSearchOpen(true)}
            />
          ) : (
            <View style={styles.list}>
              {ranking.map((entry) => {
                const diffSub = entry.isMe
                  ? entry.position === 1
                    ? 'Líder do dia'
                    : `${entry.diffFromLeaderPct}% atrás do 1º`
                  : entry.diffFromMePct > 0
                    ? `+${entry.diffFromMePct}% (${numberFormat(entry.diffFromMeMl)} ml) à sua frente`
                    : entry.diffFromMePct < 0
                      ? `${Math.abs(entry.diffFromMePct)}% atrás de você`
                      : 'Empatado com você';
                return (
                  <PressableScale
                    key={entry.userId}
                    style={[styles.rankRow, entry.isMe && styles.rankRowMe]}
                    onPress={() => openUserProfile(entry.userId)}
                    activeScale={0.98}
                    overlayRadius={15}
                  >
                    <Text style={styles.rankPos}>{entry.position}º</Text>
                    <View>
                      <View style={styles.rankAvatar}>
                        <Text style={styles.rankAvatarText}>{initials(entry.name)}</Text>
                      </View>
                      <PresenceDot online={entry.online} style={styles.avatarDot} />
                    </View>
                    <View style={{ flex: 1, gap: 4 }}>
                      <View style={styles.rankTopRow}>
                        <Text style={styles.rankName} numberOfLines={1}>
                          {entry.name}
                          {entry.isMe ? ' (você)' : ''}
                        </Text>
                        <Text style={styles.rankPct}>{entry.percentage}%</Text>
                      </View>
                      <View style={styles.track}>
                        <View
                          style={[
                            styles.fill,
                            { width: `${Math.min(100, entry.percentage)}%` },
                            entry.isMe && { backgroundColor: colors.aqua },
                          ]}
                        />
                      </View>
                      <Text style={styles.summarySub}>
                        {numberFormat(entry.consumedMl)} ml · {diffSub}
                      </Text>
                    </View>
                  </PressableScale>
                );
              })}
            </View>
          )}
        </View>
      ) : null}

      {/* Aba Grupos */}
      {subTab === 'groups' ? (
        <View style={styles.section}>
          <View style={styles.groupActions}>
            <PressableScale
              style={[styles.groupActionBtn, styles.groupCreateBtn]}
              onPress={() => {
                setGroupFormErr('');
                setCreateGroupOpen(true);
              }}
              activeScale={0.97}
            >
              <Text style={styles.groupCreateText}>Criar</Text>
            </PressableScale>
            <PressableScale
              style={styles.groupActionBtn}
              onPress={() => {
                setGroupFormErr('');
                setJoinGroupOpen(true);
              }}
              activeScale={0.97}
            >
              <Text style={styles.groupJoinText}>Entrar com código</Text>
            </PressableScale>
          </View>

          {loading ? (
            <SkeletonList count={2} height={70} />
          ) : groups.length === 0 ? (
            <EmptyState
              message="Você ainda não participa de nenhum grupo."
              actionLabel="Entrar com código"
              onAction={() => setJoinGroupOpen(true)}
            />
          ) : (
            <View style={styles.list}>
              {groups.map((g) => (
                <PressableScale
                  key={g.id}
                  style={styles.groupCard}
                  onPress={() => setSelectedGroupId(g.id)}
                  activeScale={0.98}
                  overlayRadius={15}
                >
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={styles.rankName}>{g.name}</Text>
                    <Text style={styles.summarySub}>
                      {g.memberCount} {g.memberCount === 1 ? 'membro' : 'membros'} · {g.inviteCode}
                    </Text>
                  </View>
                  <Text style={styles.rankPct}>{g.myPosition ? `${g.myPosition}º` : '—'}</Text>
                </PressableScale>
              ))}
            </View>
          )}
        </View>
      ) : null}

      {/* Aba Competições */}
      {subTab === 'competitions' ? (
        <View style={styles.section}>
          {onOpenCreateCompetition ? (
            <PressableScale
              onPress={() => onOpenCreateCompetition(null)}
              activeScale={0.98}
              overlayRadius={14}
            >
              <LinearGradient
                colors={['#8cddff', '#53bcef']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.primaryBtn}
              >
                <PlusIcon size={17} color={colors.blueDark} />
                <Text style={styles.primaryLabel}>Nova competição</Text>
              </LinearGradient>
            </PressableScale>
          ) : null}

          {competitionsLoading ? (
            <SkeletonList count={3} height={72} />
          ) : competitions.length === 0 ? (
            <EmptyState
              message="Nenhuma competição ativa, agendada ou encerrada."
              actionLabel={onOpenCreateCompetition ? 'Criar competição' : undefined}
              onAction={onOpenCreateCompetition ? () => onOpenCreateCompetition(null) : undefined}
            />
          ) : (
            (['active', 'scheduled', 'finished'] as const).map((statusKey) => {
              const filtered = competitions.filter((c) => c.status === statusKey);
              if (filtered.length === 0) return null;
              const heading =
                statusKey === 'active'
                  ? 'Ativas'
                  : statusKey === 'scheduled'
                    ? 'Agendadas'
                    : 'Encerradas';
              return (
                <View key={statusKey} style={{ gap: 8 }}>
                  <Text style={styles.compGroupTitle}>{heading}</Text>
                  {filtered.map((c) => (
                    <PressableScale
                      key={c.id}
                      style={styles.groupCard}
                      onPress={() => onOpenCompetition?.(c.id)}
                      activeScale={0.98}
                      overlayRadius={15}
                    >
                      <TrophyIcon
                        size={19}
                        color={statusKey === 'finished' ? colors.aqua : colors.blue}
                      />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={styles.rankName}>{c.title}</Text>
                        <Text style={styles.summarySub}>
                          {c.startDate} até {c.endDate}
                          {c.groupName ? ` · ${c.groupName}` : ''}
                        </Text>
                        {c.advantageText ? (
                          <Text style={styles.compAdvantage}>{c.advantageText}</Text>
                        ) : null}
                      </View>
                      {c.myPosition ? <Text style={styles.rankPct}>{c.myPosition}º</Text> : null}
                    </PressableScale>
                  ))}
                </View>
              );
            })
          )}
        </View>
      ) : null}

      {/* Modal: Buscar e enviar pedido de amizade */}
      <ModalSheet visible={searchOpen} onClose={() => setSearchOpen(false)}>
        <Text style={styles.modalTitle}>Adicionar amigo</Text>
        <TextInput
          value={searchQuery}
          onChangeText={runSearch}
          placeholder="Buscar por nome, e-mail ou código"
          placeholderTextColor={colors.navInactive}
          style={styles.modalInput}
          autoCapitalize="none"
        />
        <View style={{ marginTop: 12, gap: 8 }}>
          {searching ? (
            <ActivityIndicator color={colors.blue} />
          ) : searchQuery.trim().length < 2 ? (
            <Text style={styles.summarySub}>Digite pelo menos 2 caracteres para buscar.</Text>
          ) : searchResults.length === 0 ? (
            <EmptyState message="Nenhum usuário encontrado." />
          ) : (
            searchResults.map((u) => {
              const btnLabel =
                u.friendshipStatus === 'friends'
                  ? 'Amigos'
                  : u.friendshipStatus === 'pending_sent'
                    ? 'Solicitado'
                    : u.friendshipStatus === 'pending_received'
                      ? 'Aceitar'
                      : 'Adicionar';
              return (
                <View key={u.id} style={styles.searchRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rankName}>{u.name}</Text>
                    {u.friendCode ? <Text style={styles.summarySub}>#{u.friendCode}</Text> : null}
                  </View>
                  <PressableScale
                    style={[
                      styles.followBtn,
                      (u.friendshipStatus === 'friends' || u.friendshipStatus === 'pending_sent') &&
                        styles.followingBtn,
                    ]}
                    disabled={u.friendshipStatus === 'pending_sent'}
                    onPress={() => handleFriendAction(u.id, u.friendshipStatus)}
                    activeScale={0.95}
                  >
                    <Text
                      style={[
                        styles.followBtnText,
                        (u.friendshipStatus === 'friends' ||
                          u.friendshipStatus === 'pending_sent') && { color: colors.muted },
                      ]}
                    >
                      {btnLabel}
                    </Text>
                  </PressableScale>
                </View>
              );
            })
          )}
        </View>
      </ModalSheet>

      {/* Modal: Perfil social do usuário */}
      <ModalSheet visible={selectedUserId !== null} onClose={() => setSelectedUserId(null)}>
        {profileLoading || !selectedProfile ? (
          <SkeletonList count={2} height={60} />
        ) : (
          <View style={styles.section}>
            <View style={styles.profileHead}>
              <View>
                <View style={styles.profileAvatar}>
                  <Text style={styles.profileAvatarText}>{initials(selectedProfile.name)}</Text>
                </View>
                <PresenceDot online={selectedProfile.online} style={styles.avatarDot} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>{selectedProfile.name}</Text>
                <Text style={styles.summarySub}>
                  {selectedProfile.online ? 'Online agora' : 'Offline'}
                </Text>
                {selectedProfile.friendCode ? (
                  <Text style={styles.summarySub}>Código #{selectedProfile.friendCode}</Text>
                ) : null}
              </View>
            </View>

            {selectedProfile.privateProfile ? (
              <EmptyState message="Este perfil é visível apenas para amigos." />
            ) : selectedProfile.today ? (
              <View style={styles.todayStatsBox}>
                <Text style={styles.summarySub}>Consumo hoje</Text>
                <Text style={styles.summaryBig}>
                  {selectedProfile.today.percentage}% ({numberFormat(selectedProfile.today.consumedMl)} ml)
                </Text>
              </View>
            ) : null}

            <PressableScale
              onPress={() =>
                handleFriendAction(selectedProfile.id, selectedProfile.friendshipStatus)
              }
              disabled={selectedProfile.friendshipStatus === 'pending_sent'}
              activeScale={0.98}
            >
              <LinearGradient
                colors={['#8cddff', '#53bcef']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={[
                  styles.primaryBtn,
                  selectedProfile.friendshipStatus === 'pending_sent' && { opacity: 0.6 },
                ]}
              >
                <Text style={styles.primaryLabel}>
                  {selectedProfile.friendshipStatus === 'friends'
                    ? 'Remover amigo'
                    : selectedProfile.friendshipStatus === 'pending_sent'
                      ? 'Pedido enviado'
                      : selectedProfile.friendshipStatus === 'pending_received'
                        ? 'Aceitar pedido'
                        : 'Enviar pedido de amizade'}
                </Text>
              </LinearGradient>
            </PressableScale>

            <PressableScale
              style={styles.blockBtn}
              onPress={() => handleBlock(selectedProfile.id)}
              activeScale={0.97}
            >
              <Text style={styles.blockBtnText}>Bloquear usuário</Text>
            </PressableScale>
          </View>
        )}
      </ModalSheet>

      {/* Modal: Criar grupo */}
      <ModalSheet visible={createGroupOpen} onClose={() => setCreateGroupOpen(false)}>
        <Text style={styles.modalTitle}>Criar grupo</Text>
        <TextInput
          value={newGroupName}
          onChangeText={setNewGroupName}
          placeholder="Nome do grupo (ex: Clube da Água)"
          placeholderTextColor={colors.navInactive}
          style={styles.modalInput}
        />
        <TextInput
          value={newGroupCode}
          onChangeText={setNewGroupCode}
          placeholder="Código de convite (opcional, ex: AGUA-2026)"
          placeholderTextColor={colors.navInactive}
          style={[styles.modalInput, { marginTop: 10 }]}
          autoCapitalize="characters"
        />
        {groupFormErr ? <Text style={styles.errorText}>{groupFormErr}</Text> : null}
        <PressableScale onPress={submitCreateGroup} activeScale={0.98} style={{ marginTop: 14 }}>
          <LinearGradient colors={['#8cddff', '#53bcef']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.primaryBtn}>
            <Text style={styles.primaryLabel}>Criar grupo</Text>
          </LinearGradient>
        </PressableScale>
      </ModalSheet>

      {/* Modal: Entrar com código */}
      <ModalSheet visible={joinGroupOpen} onClose={() => setJoinGroupOpen(false)}>
        <Text style={styles.modalTitle}>Entrar com código</Text>
        <TextInput
          value={joinCode}
          onChangeText={setJoinCode}
          placeholder="Ex: AGUA-2026"
          placeholderTextColor={colors.navInactive}
          style={styles.modalInput}
          autoCapitalize="characters"
        />
        {groupFormErr ? <Text style={styles.errorText}>{groupFormErr}</Text> : null}
        <PressableScale onPress={submitJoinGroup} activeScale={0.98} style={{ marginTop: 14 }}>
          <LinearGradient colors={['#8cddff', '#53bcef']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.primaryBtn}>
            <Text style={styles.primaryLabel}>Entrar</Text>
          </LinearGradient>
        </PressableScale>
      </ModalSheet>

      <GroupDetailModal
        visible={selectedGroupId !== null}
        groupId={selectedGroupId}
        token={token}
        myUserId={user.id}
        onClose={() => setSelectedGroupId(null)}
        onChanged={loadAll}
        onOpenCompetition={onOpenCompetition}
        onCreateCompetition={onOpenCreateCompetition}
        onToast={onToast}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 17,
  },
  title: {
    color: colors.text,
    fontSize: 27,
    lineHeight: 30,
    fontWeight: '800',
    letterSpacing: -1.2,
  },
  inviteCard: {
    padding: 22,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: 'center',
    gap: 12,
  },
  inviteIcon: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: 'rgba(114, 208, 250, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  inviteTitle: {
    color: colors.text,
    fontSize: 19,
    fontWeight: '800',
    textAlign: 'center',
  },
  inviteText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 4,
  },
  primaryBtn: {
    minHeight: 52,
    borderRadius: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryLabel: {
    color: colors.blueDark,
    fontSize: 15.5,
    fontWeight: '800',
  },
  summaryCard: {
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.line,
    marginBottom: 14,
    gap: 10,
  },
  summaryTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  summaryCol: {
    gap: 3,
  },
  summaryColRight: {
    alignItems: 'flex-end',
    gap: 3,
  },
  advantageBanner: {
    color: colors.aqua,
    fontSize: 13,
    fontWeight: '700',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  eyebrow: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  summaryBig: {
    color: colors.text,
    fontSize: 21,
    fontWeight: '800',
  },
  summarySub: {
    color: colors.muted,
    fontSize: 12.5,
  },
  tabs: {
    flexDirection: 'row',
    gap: 6,
    padding: 4,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    marginBottom: 14,
  },
  tab: {
    flex: 1,
    minHeight: 42,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabActive: {
    backgroundColor: 'rgba(114, 208, 250, 0.14)',
  },
  tabText: {
    color: colors.muted,
    fontSize: 13.5,
    fontWeight: '700',
  },
  tabTextActive: {
    color: colors.blue,
  },
  section: {
    gap: 12,
  },
  friendsTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  friendCodeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  friendCodeLabel: {
    color: colors.muted,
    fontSize: 12.5,
  },
  friendCodeValue: {
    color: colors.blue,
    fontSize: 13.5,
    fontWeight: '800',
  },
  addFriendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 13,
    borderRadius: 12,
    backgroundColor: colors.blue,
  },
  addFriendLabel: {
    color: colors.blueDark,
    fontSize: 13.5,
    fontWeight: '800',
  },
  avatarDot: {
    position: 'absolute',
    right: -3,
    bottom: -3,
  },
  list: {
    gap: 8,
  },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  rankRowMe: {
    borderColor: 'rgba(94, 234, 212, 0.45)',
    backgroundColor: 'rgba(94, 234, 212, 0.07)',
  },
  rankPos: {
    color: colors.blue,
    fontSize: 14,
    fontWeight: '800',
    width: 26,
  },
  rankAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankAvatarText: {
    color: colors.blue,
    fontSize: 13,
    fontWeight: '800',
  },
  rankTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  rankName: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
    flexShrink: 1,
  },
  rankPct: {
    color: colors.blue,
    fontSize: 14,
    fontWeight: '800',
  },
  track: {
    height: 6,
    borderRadius: 99,
    backgroundColor: colors.progressTrack,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 99,
    backgroundColor: colors.blue,
  },
  groupActions: {
    flexDirection: 'row',
    gap: 10,
  },
  groupActionBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(114, 208, 250, 0.3)',
    backgroundColor: 'rgba(114, 208, 250, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupCreateBtn: {
    backgroundColor: colors.blue,
    borderColor: colors.blue,
  },
  groupCreateText: {
    color: colors.blueDark,
    fontSize: 14.5,
    fontWeight: '800',
  },
  groupJoinText: {
    color: colors.blue,
    fontSize: 14.5,
    fontWeight: '700',
  },
  groupCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  compGroupTitle: {
    color: colors.muted,
    fontSize: 12.5,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginTop: 4,
  },
  compAdvantage: {
    color: colors.aqua,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
  modalTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 12,
  },
  modalInput: {
    minHeight: 50,
    paddingHorizontal: 14,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
    color: colors.text,
    fontSize: 15,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  followBtn: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: colors.blue,
  },
  followingBtn: {
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.line,
  },
  followBtnText: {
    color: colors.blueDark,
    fontSize: 13,
    fontWeight: '800',
  },
  profileHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  profileAvatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: 'rgba(114, 208, 250, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileAvatarText: {
    color: colors.blue,
    fontSize: 17,
    fontWeight: '800',
  },
  todayStatsBox: {
    padding: 13,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    gap: 3,
  },
  blockBtn: {
    minHeight: 46,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.28)',
    backgroundColor: 'rgba(248, 113, 113, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  blockBtnText: {
    color: '#fca5a5',
    fontSize: 14,
    fontWeight: '700',
  },
  errorText: {
    color: '#fca5a5',
    fontSize: 13,
    marginTop: 8,
  },
});
