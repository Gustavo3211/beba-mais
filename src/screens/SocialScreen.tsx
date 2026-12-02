import * as Clipboard from 'expo-clipboard';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';

import { ApiError, apiRequest } from '../api/client';
import { CopyIcon, PlusIcon, TrophyIcon, UsersIcon } from '../components/Icons';
import { ModalSheet } from '../components/ModalSheet';
import { PressableScale } from '../components/PressableScale';
import { EmptyState, ErrorRetry, SkeletonList } from '../components/StateViews';
import { dayTotal, numberFormat, todayKey } from '../logic';
import { colors } from '../theme';
import { AppState, UserProfile } from '../types';
import { GroupCompetitionSummary, GroupDetailModal } from './GroupDetailModal';

type SubTab = 'friends' | 'groups' | 'competitions';

type FriendRankEntry = {
  position: number;
  userId: number;
  name: string;
  friendCode: string | null;
  consumedMl: number;
  goalMl: number;
  percentage: number;
  isMe: boolean;
};

type SearchUserResult = {
  id: number;
  name: string;
  friendCode: string | null;
  isFollowing: boolean;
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
  isFollowing: boolean;
  isTapMuted: boolean;
  privateProfile: boolean;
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
  myPosition: number | null;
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
  onRefreshSocialRef?: React.MutableRefObject<(() => void) | null>;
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
  onToast,
}: Props) {
  const [subTab, setSubTab] = useState<SubTab>('friends');
  const [ranking, setRanking] = useState<FriendRankEntry[]>([]);
  const [myPosition, setMyPosition] = useState<number | null>(null);
  const [hiddenByPrivacy, setHiddenByPrivacy] = useState(false);
  const [groups, setGroups] = useState<GroupItem[]>([]);
  const [followersCount, setFollowersCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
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

  // Listas seguidores/seguindo
  const [followListMode, setFollowListMode] = useState<'followers' | 'following' | null>(null);
  const [followList, setFollowList] = useState<Array<{ id: number; name: string; friendCode: string | null }>>([]);

  // Grupos
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupCode, setNewGroupCode] = useState('');
  const [groupFormErr, setGroupFormErr] = useState('');
  const [joinGroupOpen, setJoinGroupOpen] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState<number | null>(null);

  const loadAll = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const [rankRes, groupsRes, followersRes, followingRes] = await Promise.all([
        apiRequest<{
          hiddenByPrivacy: boolean;
          myPosition: number | null;
          ranking: FriendRankEntry[];
        }>('/api/v1/social/ranking', { token }),
        apiRequest<{ groups: GroupItem[] }>('/api/v1/groups', { token }),
        apiRequest<{ followers: Array<{ id: number }> }>('/api/v1/social/followers', { token }),
        apiRequest<{ following: Array<{ id: number }> }>('/api/v1/social/following', { token }),
      ]);
      setRanking(rankRes.ranking);
      setMyPosition(rankRes.myPosition);
      setHiddenByPrivacy(rankRes.hiddenByPrivacy);
      setGroups(groupsRes.groups);
      setFollowersCount(followersRes.followers.length);
      setFollowingCount(followingRes.following.length);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar o Social.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (token) loadAll();
  }, [token, loadAll]);

  useEffect(() => {
    if (onRefreshSocialRef) {
      onRefreshSocialRef.current = loadAll;
    }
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

  const toggleFollow = async (targetId: number, currentlyFollowing: boolean) => {
    if (!token) return;
    try {
      await apiRequest(`/api/v1/social/follow/${targetId}`, {
        method: currentlyFollowing ? 'DELETE' : 'POST',
        token,
      });
      setSearchResults((prev) =>
        prev.map((u) => (u.id === targetId ? { ...u, isFollowing: !currentlyFollowing } : u))
      );
      if (selectedProfile && selectedProfile.id === targetId) {
        setSelectedProfile({ ...selectedProfile, isFollowing: !currentlyFollowing });
      }
      onToast(currentlyFollowing ? 'Deixou de seguir.' : 'Seguindo!');
      loadAll();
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

  const handleSendTap = async (targetId: number) => {
    if (!token) return;
    try {
      await apiRequest(`/api/v1/social/tap/${targetId}`, { method: 'POST', token });
      onToast('Tapinha 💧 enviado!');
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Não foi possível enviar tapinha.');
    }
  };

  const handleToggleTapMute = async (targetId: number, currentlyMuted: boolean) => {
    if (!token) return;
    try {
      await apiRequest(`/api/v1/social/tap-mute/${targetId}`, {
        method: currentlyMuted ? 'DELETE' : 'POST',
        token,
      });
      if (selectedProfile) {
        setSelectedProfile({ ...selectedProfile, isTapMuted: !currentlyMuted });
      }
      onToast(currentlyMuted ? 'Tapinhas reativados.' : 'Tapinhas deste usuário silenciados.');
    } catch {
      onToast('Falha ao atualizar silenciamento.');
    }
  };

  const handleBlock = async (targetId: number) => {
    if (!token) return;
    try {
      await apiRequest(`/api/v1/social/block/${targetId}`, { method: 'POST', token });
      setSelectedUserId(null);
      onToast('Usuário bloqueado.');
      loadAll();
    } catch {
      onToast('Não foi possível bloquear.');
    }
  };

  const openFollowList = async (mode: 'followers' | 'following') => {
    if (!token) return;
    setFollowListMode(mode);
    setFollowList([]);
    try {
      const res = await apiRequest<
        { followers?: typeof followList; following?: typeof followList }
      >(`/api/v1/social/${mode}`, { token });
      setFollowList((mode === 'followers' ? res.followers : res.following) ?? []);
    } catch {
      onToast('Erro ao carregar lista.');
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
            Crie sua conta gratuita para seguir amigos, comparar seu ritmo em grupos e participar de competições semanais.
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
      </View>

      {/* Topo: Resumo do dia */}
      <LinearGradient
        colors={['#142631', '#101b25']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.summaryCard}
      >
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
      </LinearGradient>

      {/* Sub-abas */}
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
                <Text style={styles.friendCodeLabel}>Seu código: </Text>
                <Text style={styles.friendCodeValue}>{user.friendCode}</Text>
                <CopyIcon size={13} color={colors.blue} />
              </PressableScale>
            ) : <View />}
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

          <View style={styles.followStatsRow}>
            <PressableScale style={styles.followStatChip} onPress={() => openFollowList('followers')} activeScale={0.97}>
              <Text style={styles.followStatNum}>{followersCount}</Text>
              <Text style={styles.followStatText}>Seguidores</Text>
            </PressableScale>
            <PressableScale style={styles.followStatChip} onPress={() => openFollowList('following')} activeScale={0.97}>
              <Text style={styles.followStatNum}>{followingCount}</Text>
              <Text style={styles.followStatText}>Seguindo</Text>
            </PressableScale>
          </View>

          {loading ? (
            <SkeletonList count={3} height={64} />
          ) : ranking.length === 0 ? (
            <EmptyState
              message="Adicione amigos pelo nome, e-mail ou código para comparar o dia."
              actionLabel="+ Adicionar amigo"
              onAction={() => setSearchOpen(true)}
            />
          ) : (
            <View style={styles.list}>
              {ranking.map((entry) => (
                <PressableScale
                  key={entry.userId}
                  style={[styles.rankRow, entry.isMe && styles.rankRowMe]}
                  onPress={() => openUserProfile(entry.userId)}
                  activeScale={0.98}
                  overlayRadius={15}
                >
                  <Text style={styles.rankPos}>{entry.position}º</Text>
                  <View style={styles.rankAvatar}>
                    <Text style={styles.rankAvatarText}>{initials(entry.name)}</Text>
                  </View>
                  <View style={{ flex: 1, gap: 5 }}>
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
                  </View>
                </PressableScale>
              ))}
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
              message="Nenhuma competição cadastrada ainda."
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

      {/* Modal: Buscar e adicionar amigos */}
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
            searchResults.map((u) => (
              <View key={u.id} style={styles.searchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rankName}>{u.name}</Text>
                  {u.friendCode ? <Text style={styles.summarySub}>#{u.friendCode}</Text> : null}
                </View>
                <PressableScale
                  style={[styles.followBtn, u.isFollowing && styles.followingBtn]}
                  onPress={() => toggleFollow(u.id, u.isFollowing)}
                  activeScale={0.95}
                >
                  <Text style={[styles.followBtnText, u.isFollowing && { color: colors.muted }]}>
                    {u.isFollowing ? 'Seguindo' : 'Seguir'}
                  </Text>
                </PressableScale>
              </View>
            ))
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
              <View style={styles.profileAvatar}>
                <Text style={styles.profileAvatarText}>{initials(selectedProfile.name)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>{selectedProfile.name}</Text>
                {selectedProfile.friendCode ? (
                  <Text style={styles.summarySub}>Código #{selectedProfile.friendCode}</Text>
                ) : null}
              </View>
            </View>

            {selectedProfile.privateProfile ? (
              <EmptyState message="Este perfil é visível apenas para seguidores." />
            ) : selectedProfile.today ? (
              <View style={styles.todayStatsBox}>
                <Text style={styles.summarySub}>Consumo hoje</Text>
                <Text style={styles.summaryBig}>
                  {selectedProfile.today.percentage}% ({numberFormat(selectedProfile.today.consumedMl)} ml)
                </Text>
              </View>
            ) : null}

            <PressableScale
              onPress={() => toggleFollow(selectedProfile.id, selectedProfile.isFollowing)}
              activeScale={0.98}
            >
              <LinearGradient
                colors={['#8cddff', '#53bcef']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.primaryBtn}
              >
                <Text style={styles.primaryLabel}>
                  {selectedProfile.isFollowing ? 'Deixar de seguir' : 'Seguir'}
                </Text>
              </LinearGradient>
            </PressableScale>

            <PressableScale
              style={styles.secondaryBtn}
              onPress={() => handleSendTap(selectedProfile.id)}
              activeScale={0.97}
            >
              <Text style={styles.secondaryBtnText}>Mandar tapinha 💧</Text>
            </PressableScale>

            <PressableScale
              style={styles.secondaryBtn}
              onPress={() => handleToggleTapMute(selectedProfile.id, selectedProfile.isTapMuted)}
              activeScale={0.97}
            >
              <Text style={styles.secondaryBtnText}>
                {selectedProfile.isTapMuted ? 'Permitir tapinhas' : 'Silenciar tapinhas'}
              </Text>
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

      {/* Modal: Seguidores / Seguindo */}
      <ModalSheet visible={followListMode !== null} onClose={() => setFollowListMode(null)}>
        <Text style={styles.modalTitle}>
          {followListMode === 'followers' ? 'Seguidores' : 'Seguindo'}
        </Text>
        {followList.length === 0 ? (
          <EmptyState message="Nenhum usuário nesta lista." />
        ) : (
          <View style={styles.list}>
            {followList.map((u) => (
              <PressableScale
                key={u.id}
                style={styles.searchRow}
                onPress={() => {
                  setFollowListMode(null);
                  openUserProfile(u.id);
                }}
                activeScale={0.98}
              >
                <Text style={styles.rankName}>{u.name}</Text>
                {u.friendCode ? <Text style={styles.summarySub}>#{u.friendCode}</Text> : null}
              </PressableScale>
            ))}
          </View>
        )}
      </ModalSheet>

      {/* Modal: Criar grupo */}
      <ModalSheet visible={createGroupOpen} onClose={() => setCreateGroupOpen(false)}>
        <Text style={styles.modalTitle}>Criar grupo</Text>
        <TextInput
          value={newGroupName}
          onChangeText={setNewGroupName}
          placeholder="Nome do grupo (ex: UNIFACISA)"
          placeholderTextColor={colors.navInactive}
          style={styles.modalInput}
        />
        <TextInput
          value={newGroupCode}
          onChangeText={setNewGroupCode}
          placeholder="Código de convite (opcional, ex: UNIFACISA-2026)"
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
          placeholder="Ex: UNIFACISA-2026"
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
        competitions={competitions
          .filter((c) => c.groupId === selectedGroupId)
          .map((c) => ({
            id: c.id,
            title: c.title,
            startDate: c.startDate,
            endDate: c.endDate,
            status: c.status,
            myPosition: c.myPosition,
          }))}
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
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.line,
    marginBottom: 14,
  },
  summaryCol: {
    gap: 3,
  },
  summaryColRight: {
    alignItems: 'flex-end',
    gap: 3,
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
  followStatsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  followStatChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  followStatNum: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  followStatText: {
    color: colors.muted,
    fontSize: 13,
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
  secondaryBtn: {
    minHeight: 48,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    color: colors.text,
    fontSize: 14.5,
    fontWeight: '700',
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
