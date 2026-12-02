import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { BottleIcon, NfcIcon } from '../components/Icons';
import { ModalSheet } from '../components/ModalSheet';
import { PressableScale } from '../components/PressableScale';
import { EmptyState } from '../components/StateViews';
import { getNfcMode, getNfcProvider } from '../nfc';
import { colors } from '../theme';
import { Bottle } from '../types';

type Props = {
  visible: boolean;
  bottles: Bottle[];
  initialBottle?: Bottle | null;
  onClose: () => void;
  onLogTap: (amountMl: number, bottle: Bottle) => void;
  onRegisterTag: (tagUid?: string) => void;
  onToast: (message: string) => void;
};

export function PhoneTapModal({
  visible,
  bottles,
  initialBottle = null,
  onClose,
  onLogTap,
  onRegisterTag,
  onToast,
}: Props) {
  const [selectedBottle, setSelectedBottle] = useState<Bottle | null>(null);
  const [customMl, setCustomMl] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) {
      setSelectedBottle(null);
      setCustomMl('');
      setError('');
      return;
    }
    if (initialBottle) {
      setSelectedBottle(initialBottle);
    }

    const provider = getNfcProvider();
    const unsub = provider.onTag((uid) => {
      const found = bottles.find((b) => b.tagUid === uid.toUpperCase());
      if (found) {
        setSelectedBottle(found);
        setError('');
      } else {
        onClose();
        onRegisterTag(uid);
      }
    });
    return unsub;
  }, [visible, bottles, onClose, onRegisterTag]);

  const handleSimulateTap = async () => {
    if (bottles.length > 0) {
      setSelectedBottle(bottles[0]);
      return;
    }
    const provider = getNfcProvider();
    const uid = await provider.readTagUid();
    onClose();
    onRegisterTag(uid ?? undefined);
  };

  const handlePickAmount = (amount: number) => {
    if (!selectedBottle) return;
    onLogTap(amount, selectedBottle);
    onToast(`${selectedBottle.name}: +${amount} ml`);
    onClose();
  };

  const handleCustomSubmit = () => {
    const val = Math.round(Number(customMl));
    if (!Number.isFinite(val) || val < 1 || val > 5000) {
      setError('Digite um valor entre 1 e 5000 ml.');
      return;
    }
    handlePickAmount(val);
  };

  const nfcMode = getNfcMode();

  return (
    <ModalSheet visible={visible} onClose={onClose}>
      <View style={styles.head}>
        <Text style={styles.title}>
          {selectedBottle ? 'Quanto bebeu?' : 'Toque na garrafa'}
        </Text>
        <PressableScale style={styles.closeBtn} onPress={onClose} activeScale={0.9} overlayRadius={13}>
          <Text style={styles.closeLabel}>×</Text>
        </PressableScale>
      </View>

      {!selectedBottle ? (
        <View style={styles.section}>
          <View style={styles.scanHintBox}>
            <NfcIcon size={32} color={colors.blue} />
            <Text style={styles.scanHintTitle}>
              {nfcMode === 'mock'
                ? 'Escolha uma garrafa ou simule o toque NFC'
                : 'Aproxime o celular da tag NFC da sua garrafa'}
            </Text>
          </View>

          {bottles.length === 0 ? (
            <EmptyState
              message="Você ainda não cadastrou nenhuma garrafa."
              actionLabel="Cadastrar garrafa"
              onAction={() => {
                onClose();
                onRegisterTag();
              }}
            />
          ) : (
            <View style={styles.bottleList}>
              {bottles.map((bottle) => (
                <PressableScale
                  key={bottle.id}
                  style={styles.bottleRow}
                  onPress={() => setSelectedBottle(bottle)}
                  activeScale={0.98}
                  overlayRadius={14}
                >
                  <View style={styles.bottleIcon}>
                    <BottleIcon size={20} color={colors.blue} />
                  </View>
                  <View style={styles.bottleInfo}>
                    <Text style={styles.bottleName}>{bottle.name}</Text>
                    <Text style={styles.bottleMeta}>
                      {bottle.capacityMl} ml · {bottle.tagUid}
                    </Text>
                  </View>
                </PressableScale>
              ))}
            </View>
          )}

          {nfcMode === 'mock' && bottles.length > 0 ? (
            <PressableScale style={styles.secondaryBtn} onPress={handleSimulateTap} activeScale={0.97}>
              <Text style={styles.secondaryBtnText}>Simular aproximação NFC</Text>
            </PressableScale>
          ) : null}
        </View>
      ) : (
        <View style={styles.section}>
          <View style={styles.selectedHeader}>
            <BottleIcon size={20} color={colors.aqua} />
            <Text style={styles.selectedName}>
              {selectedBottle.name} ({selectedBottle.capacityMl} ml)
            </Text>
          </View>

          <View style={styles.fractionGrid}>
            {[
              { label: 'Cheia', ml: selectedBottle.capacityMl },
              { label: '1/2', ml: Math.round(selectedBottle.capacityMl / 2) },
              { label: '1/4', ml: Math.round(selectedBottle.capacityMl / 4) },
            ].map((opt) => (
              <PressableScale
                key={opt.label}
                style={styles.fractionCard}
                onPress={() => handlePickAmount(opt.ml)}
                activeScale={0.96}
                overlayRadius={14}
              >
                <Text style={styles.fractionTitle}>{opt.label}</Text>
                <Text style={styles.fractionMl}>{opt.ml} ml</Text>
              </PressableScale>
            ))}
          </View>

          <Text style={styles.fieldLabel}>Ou valor livre (ml)</Text>
          <View style={styles.customRow}>
            <TextInput
              value={customMl}
              onChangeText={(v) => {
                setCustomMl(v);
                setError('');
              }}
              placeholder="Ex: 320"
              placeholderTextColor={colors.navInactive}
              keyboardType="number-pad"
              style={[styles.input, { flex: 1 }]}
            />
            <PressableScale onPress={handleCustomSubmit} activeScale={0.96} overlayRadius={13}>
              <LinearGradient
                colors={['#8cddff', '#53bcef']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.confirmBtn}
              >
                <Text style={styles.confirmLabel}>Registrar</Text>
              </LinearGradient>
            </PressableScale>
          </View>
          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          <PressableScale style={styles.backBtn} onPress={() => setSelectedBottle(null)} activeScale={0.96}>
            <Text style={styles.backText}>Trocar garrafa</Text>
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
  section: {
    gap: 12,
  },
  scanHintBox: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(114, 208, 250, 0.3)',
    backgroundColor: '#091720',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  scanHintTitle: {
    color: colors.muted,
    fontSize: 13.5,
    flex: 1,
    lineHeight: 19,
  },
  bottleList: {
    gap: 8,
  },
  bottleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  bottleIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(114, 208, 250, 0.1)',
  },
  bottleInfo: {
    flex: 1,
    gap: 2,
  },
  bottleName: {
    color: colors.text,
    fontSize: 15.5,
    fontWeight: '700',
  },
  bottleMeta: {
    color: colors.muted,
    fontSize: 12.5,
  },
  secondaryBtn: {
    minHeight: 48,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(114, 208, 250, 0.25)',
    backgroundColor: 'rgba(114, 208, 250, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    color: colors.blue,
    fontSize: 14.5,
    fontWeight: '700',
  },
  selectedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 13,
    backgroundColor: colors.surface2,
  },
  selectedName: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  fractionGrid: {
    flexDirection: 'row',
    gap: 9,
  },
  fractionCard: {
    flex: 1,
    paddingVertical: 16,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(114, 208, 250, 0.28)',
    backgroundColor: colors.surface,
    alignItems: 'center',
    gap: 4,
  },
  fractionTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
  },
  fractionMl: {
    color: colors.blue,
    fontSize: 13,
    fontWeight: '700',
  },
  fieldLabel: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '700',
  },
  customRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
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
  confirmBtn: {
    minHeight: 50,
    paddingHorizontal: 18,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmLabel: {
    color: colors.blueDark,
    fontSize: 15,
    fontWeight: '800',
  },
  errorText: {
    color: '#fca5a5',
    fontSize: 13,
  },
  backBtn: {
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: '700',
  },
});
