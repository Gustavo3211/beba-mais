import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { apiRequest } from '../api/client';
import { CheckIcon, TrophyIcon } from '../components/Icons';
import { ModalSheet } from '../components/ModalSheet';
import { PressableScale } from '../components/PressableScale';
import { RefreshButton } from '../components/RefreshButton';
import { EmptyState, ErrorRetry, SkeletonList } from '../components/StateViews';
import { colors } from '../theme';

type Achievement = {
  key: string;
  title: string;
  hint: string;
  unlocked: boolean;
  unlockedAt: string | null;
};

type Props = {
  visible: boolean;
  token: string | null;
  onClose: () => void;
};

export function AchievementsScreen({ visible, token, onClose }: Props) {
  const [items, setItems] = useState<Achievement[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ achievements: Achievement[] }>('/api/v1/social/achievements', {
        token,
      });
      // Garrafas saíram dos requisitos: esconde as conquistas delas (backend intacto).
      setItems(res.achievements.filter((a) => a.key !== 'first_bottle' && a.key !== 'bottles_10'));
    } catch {
      setError('Não foi possível carregar suas conquistas.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (visible) load();
  }, [visible, load]);

  return (
    <ModalSheet visible={visible} onClose={onClose}>
      <View style={styles.head}>
        <Text style={styles.title}>Conquistas</Text>
        <View style={styles.headActions}>
          <RefreshButton onPress={load} refreshing={loading} label="Atualizar conquistas" />
          <PressableScale style={styles.closeBtn} onPress={onClose} activeScale={0.9} overlayRadius={13}>
            <Text style={styles.closeLabel}>×</Text>
          </PressableScale>
        </View>
      </View>

      {loading ? (
        <SkeletonList count={4} height={74} />
      ) : error ? (
        <ErrorRetry message={error} onRetry={load} />
      ) : items.length === 0 ? (
        <EmptyState message="Nenhuma conquista disponível no momento." />
      ) : (
        <View style={styles.grid}>
          {items.map((item) => (
            <View
              key={item.key}
              style={[styles.card, item.unlocked ? styles.cardUnlocked : styles.cardLocked]}
            >
              <View style={styles.cardTop}>
                <View
                  style={[
                    styles.badge,
                    item.unlocked ? styles.badgeUnlocked : styles.badgeLocked,
                  ]}
                >
                  {item.unlocked ? (
                    <CheckIcon size={16} color={colors.aquaDark} />
                  ) : (
                    <TrophyIcon size={16} color={colors.muted} />
                  )}
                </View>
                <Text style={[styles.status, item.unlocked && styles.statusUnlocked]}>
                  {item.unlocked ? 'Conquistada' : 'Bloqueada'}
                </Text>
              </View>
              <Text style={[styles.cardTitle, !item.unlocked && styles.textMuted]}>
                {item.title}
              </Text>
              <Text style={styles.cardHint}>{item.hint}</Text>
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
  headActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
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
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  card: {
    width: '48%',
    padding: 13,
    borderRadius: 16,
    borderWidth: 1,
    gap: 6,
  },
  cardUnlocked: {
    borderColor: 'rgba(94, 234, 212, 0.35)',
    backgroundColor: 'rgba(94, 234, 212, 0.08)',
  },
  cardLocked: {
    borderColor: colors.line,
    backgroundColor: colors.surface,
    opacity: 0.72,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  badge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeUnlocked: {
    backgroundColor: colors.aqua,
  },
  badgeLocked: {
    backgroundColor: colors.surface2,
  },
  status: {
    color: colors.muted,
    fontSize: 10.5,
    fontWeight: '700',
  },
  statusUnlocked: {
    color: colors.aqua,
  },
  cardTitle: {
    color: colors.text,
    fontSize: 14.5,
    fontWeight: '800',
  },
  textMuted: {
    color: colors.muted,
  },
  cardHint: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 16,
  },
});
