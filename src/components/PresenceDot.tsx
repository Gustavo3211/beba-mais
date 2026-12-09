import React from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';

import { colors } from '../theme';

/**
 * Bolinha de presença: verde = app aberto/conectado no SSE agora,
 * cinza = offline. Opcionalmente posicionada no canto de um avatar
 * via `style` (position absolute no pai `position: 'relative'`).
 */
export function PresenceDot({ online, style }: { online?: boolean; style?: ViewStyle }) {
  return (
    <View
      style={[styles.dot, online ? styles.on : styles.off, style]}
      accessibilityLabel={online ? 'Online agora' : 'Offline'}
    />
  );
}

const styles = StyleSheet.create({
  dot: {
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  on: {
    backgroundColor: colors.online,
  },
  off: {
    backgroundColor: colors.low,
  },
});
