import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';

import { apiRequest } from '../api/client';
import { ModalSheet } from '../components/ModalSheet';
import { PressableScale } from '../components/PressableScale';
import { EmptyState, ErrorRetry, SkeletonList } from '../components/StateViews';
import { colors } from '../theme';
import { BlockedUser, UserProfile } from '../types';

type Props = {
  visible: boolean;
  token: string | null;
  user: UserProfile | null;
  onClose: () => void;
  onUpdatePrivacy: (privacy: { hideFromRankings: boolean; followersOnly: boolean }) => Promise<unknown>;
  onToast: (message: string) => void;
};

export function PrivacyScreen({
  visible,
  token,
  user,
  onClose,
  onUpdatePrivacy,
  onToast,
}: Props) {
  const [hideFromRankings, setHideFromRankings] = useState(false);
  const [followersOnly, setFollowersOnly] = useState(false);
  const [blocked, setBlocked] = useState<BlockedUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadBlocked = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ blocked: BlockedUser[] }>('/api/v1/auth/me/blocks', { token });
      setBlocked(res.blocked);
    } catch {
      setError('Não foi possível carregar a lista de bloqueados.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!visible) return;
    setHideFromRankings(Boolean(user?.privacy.hideFromRankings));
    setFollowersOnly(Boolean(user?.privacy.followersOnly));
    loadBlocked();
  }, [visible, user, loadBlocked]);

  const toggleSetting = async (nextHide: boolean, nextFollowers: boolean) => {
    if (saving) return;
    setHideFromRankings(nextHide);
    setFollowersOnly(nextFollowers);
    setSaving(true);
    try {
      await onUpdatePrivacy({ hideFromRankings: nextHide, followersOnly: nextFollowers });
      onToast('Privacidade atualizada.');
    } catch {
      setHideFromRankings(Boolean(user?.privacy.hideFromRankings));
      setFollowersOnly(Boolean(user?.privacy.followersOnly));
      onToast('Não foi possível salvar a privacidade.');
    } finally {
      setSaving(false);
    }
  };

  const handleUnblock = async (targetId: number) => {
    if (!token) return;
    try {
      await apiRequest(`/api/v1/auth/me/blocks/${targetId}`, { method: 'DELETE', token });
      setBlocked((prev) => prev.filter((item) => item.id !== targetId));
      onToast('Usuário desbloqueado.');
    } catch {
      onToast('Não foi possível desbloquear agora.');
    }
  };

  return (
    <ModalSheet visible={visible} onClose={onClose}>
      <View style={styles.head}>
        <Text style={styles.title}>Privacidade</Text>
        <PressableScale style={styles.closeBtn} onPress={onClose} activeScale={0.9} overlayRadius={13}>
          <Text style={styles.closeLabel}>×</Text>
        </PressableScale>
      </View>

      <View style={styles.panel}>
        <View style={styles.switchRow}>
          <View style={styles.switchTextWrap}>
            <Text style={styles.rowTitle}>Aparecer nos rankings</Text>
            <Text style={styles.rowHint}>
              Desative para entrar no modo discreto e não aparecer nos rankings sociais.
            </Text>
          </View>
          <Switch
            value={!hideFromRankings}
            onValueChange={(show) => toggleSetting(!show, followersOnly)}
            trackColor={{ false: colors.surface3, true: colors.blue2 }}
            thumbColor={colors.text}
          />
        </View>

        <View style={styles.divider} />

        <View style={styles.switchRow}>
          <View style={styles.switchTextWrap}>
            <Text style={styles.rowTitle}>Perfil só para seguidores</Text>
            <Text style={styles.rowHint}>
              Apenas quem segue você pode ver seu perfil social detalhado.
            </Text>
          </View>
          <Switch
            value={followersOnly}
            onValueChange={(val) => toggleSetting(hideFromRankings, val)}
            trackColor={{ false: colors.surface3, true: colors.blue2 }}
            thumbColor={colors.text}
          />
        </View>
      </View>

      <Text style={styles.sectionTitle}>Usuários bloqueados</Text>
      {loading ? (
        <SkeletonList count={2} height={56} />
      ) : error ? (
        <ErrorRetry message={error} onRetry={loadBlocked} />
      ) : blocked.length === 0 ? (
        <EmptyState message="Nenhum usuário bloqueado." />
      ) : (
        <View style={styles.blockList}>
          {blocked.map((item) => (
            <View key={item.id} style={styles.blockRow}>
              <View style={styles.blockInfo}>
                <Text style={styles.rowTitle}>{item.name}</Text>
                {item.friendCode ? <Text style={styles.rowHint}>#{item.friendCode}</Text> : null}
              </View>
              <PressableScale
                style={styles.unblockBtn}
                onPress={() => handleUnblock(item.id)}
                activeScale={0.95}
                overlayRadius={10}
              >
                <Text style={styles.unblockText}>Desbloquear</Text>
              </PressableScale>
            </View>
          ))}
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
  title: {
    color: colors.text,
    fontSize: 21,
    fontWeight: '800',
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
  panel: {
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    marginBottom: 18,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  switchTextWrap: {
    flex: 1,
    gap: 3,
  },
  rowTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  rowHint: {
    color: colors.muted,
    fontSize: 12.5,
    lineHeight: 17,
  },
  divider: {
    height: 1,
    backgroundColor: colors.line,
    marginVertical: 12,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 10,
  },
  blockList: {
    gap: 8,
  },
  blockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  blockInfo: {
    flex: 1,
    gap: 2,
  },
  unblockBtn: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(114, 208, 250, 0.3)',
    backgroundColor: 'rgba(114, 208, 250, 0.1)',
  },
  unblockText: {
    color: colors.blue,
    fontSize: 13,
    fontWeight: '700',
  },
});
