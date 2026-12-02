import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';

import { ApiError, apiRequest } from '../api/client';
import { ModalSheet } from '../components/ModalSheet';
import { PressableScale } from '../components/PressableScale';
import { EmptyState } from '../components/StateViews';
import { colors } from '../theme';
import { Bottle } from '../types';

type Props = {
  visible: boolean;
  bottles: Bottle[];
  onClose: () => void;
  onOpenBottles: () => void;
};

const ML_PRESETS = [250, 500, 750];

export function DispenserSimulatorModal({ visible, bottles, onClose, onOpenBottles }: Props) {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [mlInput, setMlInput] = useState('480');
  const [busy, setBusy] = useState(false);
  const [responseText, setResponseText] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);

  useEffect(() => {
    if (!visible) return;
    if (bottles.length > 0 && (!selectedId || !bottles.some((b) => b.id === selectedId))) {
      setSelectedId(bottles[0].id);
    }
    setResponseText(null);
    setIsError(false);
  }, [visible, bottles, selectedId]);

  const selectedBottle = bottles.find((b) => b.id === selectedId) ?? bottles[0] ?? null;

  const handleTrigger = async () => {
    if (!selectedBottle || busy) return;
    const ml = Math.round(Number(mlInput));
    if (!Number.isFinite(ml) || ml < 1 || ml > 2000) {
      setIsError(true);
      setResponseText('Informe um valor entre 1 e 2000 ml.');
      return;
    }

    setBusy(true);
    setResponseText(null);
    setIsError(false);
    try {
      const deviceKey = process.env.EXPO_PUBLIC_DEVICE_KEY || 'dev-fountain-secret-b700';
      const res = await apiRequest('/api/v1/dispensers/fill', {
        method: 'POST',
        headers: { 'x-device-key': deviceKey },
        body: {
          dispenserId: 'BEBA-B700',
          tagUid: selectedBottle.tagUid,
          ml,
          eventId: `app-sim-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        },
      });
      setResponseText(JSON.stringify(res, null, 2));
    } catch (err) {
      setIsError(true);
      if (err instanceof ApiError) {
        setResponseText(`HTTP ${err.status} (${err.code}): ${err.message}`);
      } else {
        setResponseText('Erro ao chamar /api/v1/dispensers/fill.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalSheet visible={visible} onClose={onClose}>
      <View style={styles.head}>
        <Text style={styles.title}>Simulador de bebedouro</Text>
        <PressableScale style={styles.closeBtn} onPress={onClose} activeScale={0.9} overlayRadius={13}>
          <Text style={styles.closeLabel}>×</Text>
        </PressableScale>
      </View>

      {bottles.length === 0 ? (
        <EmptyState
          message="Cadastre uma garrafa com tag NFC para testar o bebedouro."
          actionLabel="Ir para Minhas garrafas"
          onAction={() => {
            onClose();
            onOpenBottles();
          }}
        />
      ) : (
        <View style={styles.section}>
          <View style={styles.devBanner}>
            <Text style={styles.devBannerText}>
              Modo desenvolvedor: simula o hardware físico do bebedouro (ESP32 + PN532) chamando /api/v1/dispensers/fill. Para registrar manualmente pelo celular no dia a dia, use Perfil → Minhas garrafas → Registrar.
            </Text>
          </View>
          <Text style={styles.label}>Garrafa</Text>
          <View style={styles.chips}>
            {bottles.map((bottle) => {
              const active = selectedBottle?.id === bottle.id;
              return (
                <PressableScale
                  key={bottle.id}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => setSelectedId(bottle.id)}
                  activeScale={0.95}
                  overlayRadius={11}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {bottle.name} ({bottle.tagUid})
                  </Text>
                </PressableScale>
              );
            })}
          </View>

          <Text style={styles.label}>Volume dispensado (ml)</Text>
          <View style={styles.presets}>
            {ML_PRESETS.map((preset) => {
              const active = Number(mlInput) === preset;
              return (
                <PressableScale
                  key={preset}
                  style={[styles.preset, active && styles.chipActive]}
                  onPress={() => setMlInput(String(preset))}
                  activeScale={0.95}
                  overlayRadius={11}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{preset} ml</Text>
                </PressableScale>
              );
            })}
          </View>

          <TextInput
            value={mlInput}
            onChangeText={setMlInput}
            keyboardType="number-pad"
            placeholder="ml (1–2000)"
            placeholderTextColor={colors.navInactive}
            style={styles.input}
          />

          <PressableScale onPress={handleTrigger} disabled={busy} activeScale={0.98} overlayRadius={14}>
            <LinearGradient
              colors={['#8cddff', '#53bcef']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.primaryBtn}
            >
              {busy ? (
                <ActivityIndicator color={colors.blueDark} />
              ) : (
                <Text style={styles.primaryLabel}>Encostar no bebedouro</Text>
              )}
            </LinearGradient>
          </PressableScale>

          {responseText ? (
            <View style={[styles.responseBox, isError && styles.responseError]}>
              <Text style={styles.responseLabel}>Resposta de /api/v1/dispensers/fill</Text>
              <Text style={styles.responseCode}>{responseText}</Text>
            </View>
          ) : null}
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
    fontSize: 20,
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
  section: {
    gap: 12,
  },
  devBanner: {
    padding: 11,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(94, 234, 212, 0.25)',
    backgroundColor: 'rgba(94, 234, 212, 0.08)',
  },
  devBannerText: {
    color: colors.muted,
    fontSize: 12.5,
    lineHeight: 17,
  },
  label: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '700',
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  presets: {
    flexDirection: 'row',
    gap: 8,
  },
  preset: {
    flex: 1,
    minHeight: 42,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
  },
  chipActive: {
    borderColor: colors.blue,
    backgroundColor: 'rgba(114, 208, 250, 0.14)',
  },
  chipText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '700',
  },
  chipTextActive: {
    color: colors.blue,
  },
  input: {
    minHeight: 50,
    paddingHorizontal: 14,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
    color: colors.text,
    fontSize: 15,
  },
  primaryBtn: {
    minHeight: 54,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryLabel: {
    color: colors.blueDark,
    fontSize: 16,
    fontWeight: '800',
  },
  responseBox: {
    padding: 12,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: '#091720',
    gap: 6,
  },
  responseError: {
    borderColor: 'rgba(248, 113, 113, 0.35)',
  },
  responseLabel: {
    color: colors.aqua,
    fontSize: 11.5,
    fontWeight: '800',
  },
  responseCode: {
    color: colors.text,
    fontSize: 12,
    fontFamily: 'monospace',
  },
});
