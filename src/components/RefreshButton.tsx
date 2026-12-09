import React from 'react';
import { ActivityIndicator, StyleSheet } from 'react-native';

import { colors } from '../theme';
import { RefreshIcon } from './Icons';
import { PressableScale } from './PressableScale';

type Props = {
  onPress: () => void;
  refreshing?: boolean;
  label?: string;
};

/**
 * Botão manual de atualizar para as partes dinâmicas (rankings, inbox,
 * calendário...). Existe porque o "arrastar pra baixo" (RefreshControl)
 * nem sempre dispara no Android quando o conteúdo é curto.
 */
export function RefreshButton({ onPress, refreshing = false, label = 'Atualizar' }: Props) {
  return (
    <PressableScale
      style={styles.button}
      onPress={onPress}
      disabled={refreshing}
      activeScale={0.92}
      overlayRadius={12}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Busca os dados mais recentes do servidor"
    >
      {refreshing ? (
        <ActivityIndicator size="small" color={colors.blue} />
      ) : (
        <RefreshIcon size={18} color={colors.blue} />
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
});
