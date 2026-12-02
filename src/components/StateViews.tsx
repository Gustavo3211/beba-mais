import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { colors } from '../theme';
import { PressableScale } from './PressableScale';

export function SkeletonList({ count = 3, height = 64 }: { count?: number; height?: number }) {
  const pulse = useRef(new Animated.Value(0.35)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.75, duration: 750, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.35, duration: 750, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <View style={styles.skeletonWrap}>
      {Array.from({ length: count }).map((_, index) => (
        <Animated.View key={index} style={[styles.skeletonBox, { height, opacity: pulse }]} />
      ))}
    </View>
  );
}

export function EmptyState({
  message,
  actionLabel,
  onAction,
}: {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.dashedBox}>
      <Text style={styles.mutedText}>{message}</Text>
      {actionLabel && onAction ? (
        <PressableScale style={styles.actionBtn} onPress={onAction} activeScale={0.95} overlayRadius={12}>
          <Text style={styles.actionLabel}>{actionLabel}</Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

export function ErrorRetry({
  message = 'Não foi possível carregar agora.',
  onRetry,
}: {
  message?: string;
  onRetry: () => void;
}) {
  return (
    <View style={styles.errorBox}>
      <Text style={styles.errorText}>{message}</Text>
      <PressableScale style={styles.actionBtn} onPress={onRetry} activeScale={0.95} overlayRadius={12}>
        <Text style={styles.actionLabel}>Tentar de novo</Text>
      </PressableScale>
    </View>
  );
}

export function OfflineBanner({ pendingCount = 0 }: { pendingCount?: number }) {
  return (
    <View style={styles.offlineBanner}>
      <View style={styles.offlineDot} />
      <Text style={styles.offlineText}>
        {pendingCount > 0
          ? `Sem conexão · ${pendingCount} alteração(ões) aguardando envio`
          : 'Sem conexão · exibindo dados salvos'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  skeletonWrap: {
    gap: 10,
  },
  skeletonBox: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  dashedBox: {
    paddingVertical: 22,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.lineDashed,
    alignItems: 'center',
    gap: 12,
  },
  errorBox: {
    paddingVertical: 18,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.3)',
    backgroundColor: 'rgba(248, 113, 113, 0.08)',
    alignItems: 'center',
    gap: 10,
  },
  errorText: {
    color: '#fca5a5',
    fontSize: 13.5,
    textAlign: 'center',
  },
  mutedText: {
    color: colors.muted,
    fontSize: 14,
    textAlign: 'center',
  },
  actionBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(114, 208, 250, 0.3)',
    backgroundColor: 'rgba(114, 208, 250, 0.12)',
  },
  actionLabel: {
    color: colors.blue,
    fontSize: 13.5,
    fontWeight: '700',
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(114, 208, 250, 0.2)',
    backgroundColor: 'rgba(17, 29, 39, 0.9)',
  },
  offlineDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#fbbf24',
  },
  offlineText: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
  },
});
