import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { ApiError } from '../api/client';
import { BottleIcon, NfcIcon, PlusIcon, TrashIcon } from '../components/Icons';
import { ModalSheet } from '../components/ModalSheet';
import { PressableScale } from '../components/PressableScale';
import { EmptyState, ErrorRetry, SkeletonList } from '../components/StateViews';
import { getNfcMode, getNfcProvider } from '../nfc';
import { colors } from '../theme';
import { Bottle } from '../types';

type Props = {
  visible: boolean;
  initialTagUid?: string | null;
  bottles: Bottle[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onCreate: (input: { tagUid: string; name: string; capacityMl: number }) => Promise<Bottle>;
  onUpdate: (id: number, patch: { name?: string; capacityMl?: number }) => Promise<Bottle>;
  onDelete: (id: number) => Promise<void>;
  onQuickTapBottle?: (bottle: Bottle) => void;
  onClose: () => void;
  onToast: (message: string) => void;
};

type Step = 'list' | 'scan' | 'form' | 'edit';

const CAPACITY_PRESETS = [500, 750, 1000];

export function BottlesModal({
  visible,
  initialTagUid,
  bottles,
  loading,
  error,
  onRefresh,
  onCreate,
  onUpdate,
  onDelete,
  onQuickTapBottle,
  onClose,
  onToast,
}: Props) {
  const [step, setStep] = useState<Step>('list');
  const [tagUid, setTagUid] = useState('');
  const [name, setName] = useState('');
  const [capacity, setCapacity] = useState('500');
  const [editingBottle, setEditingBottle] = useState<Bottle | null>(null);
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const pulse = useRef(new Animated.Value(0)).current;
  const nfcMode = getNfcMode();

  useEffect(() => {
    if (!visible) {
      setStep('list');
      setFormError('');
      setEditingBottle(null);
      return;
    }
    if (initialTagUid) {
      setTagUid(initialTagUid);
      setName('');
      setCapacity('500');
      setStep('form');
    } else {
      setStep('list');
    }
  }, [visible, initialTagUid]);

  useEffect(() => {
    if (!visible || step !== 'scan') return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 750, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 750, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      ])
    );
    loop.start();

    const provider = getNfcProvider();
    const unsubscribe = provider.onTag((uid) => {
      setTagUid(uid);
      setName('');
      setCapacity('500');
      setFormError('');
      setStep('form');
    });

    return () => {
      loop.stop();
      unsubscribe();
    };
  }, [visible, step, pulse]);

  const handleSimulateTag = async () => {
    const provider = getNfcProvider();
    const uid = await provider.readTagUid();
    if (uid) {
      setTagUid(uid);
      setName('');
      setCapacity('500');
      setFormError('');
      setStep('form');
    }
  };

  const handleContinueWithManualTag = () => {
    if (tagUid.trim().length < 3) {
      setFormError('Digite uma tag NFC válida (mín. 3 caracteres).');
      return;
    }
    setTagUid(tagUid.trim().toUpperCase());
    setFormError('');
    setStep('form');
  };

  const submitCreate = async () => {
    if (busy) return;
    const cap = Number(capacity);
    if (!name.trim()) {
      setFormError('Informe o nome da garrafa.');
      return;
    }
    if (!Number.isInteger(cap) || cap < 50 || cap > 5000) {
      setFormError('Capacidade deve ficar entre 50 e 5000 ml.');
      return;
    }
    setBusy(true);
    setFormError('');
    try {
      await onCreate({ tagUid, name: name.trim(), capacityMl: cap });
      onToast('Garrafa adicionada!');
      setStep('list');
    } catch (err) {
      setFormError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Não foi possível salvar a garrafa.'
      );
    } finally {
      setBusy(false);
    }
  };

  const submitEdit = async () => {
    if (!editingBottle || busy) return;
    const cap = Number(capacity);
    if (!name.trim()) {
      setFormError('Informe o nome da garrafa.');
      return;
    }
    if (!Number.isInteger(cap) || cap < 50 || cap > 5000) {
      setFormError('Capacidade deve ficar entre 50 e 5000 ml.');
      return;
    }
    setBusy(true);
    setFormError('');
    try {
      await onUpdate(editingBottle.id, { name: name.trim(), capacityMl: cap });
      onToast('Garrafa atualizada.');
      setStep('list');
    } catch (err) {
      setFormError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Não foi possível atualizar.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!editingBottle || busy) return;
    setBusy(true);
    try {
      await onDelete(editingBottle.id);
      onToast('Garrafa removida.');
      setStep('list');
    } catch {
      setFormError('Não foi possível remover a garrafa.');
    } finally {
      setBusy(false);
    }
  };

  const openEdit = (bottle: Bottle) => {
    setEditingBottle(bottle);
    setName(bottle.name);
    setCapacity(String(bottle.capacityMl));
    setFormError('');
    setStep('edit');
  };

  return (
    <ModalSheet visible={visible} onClose={onClose}>
      <View style={styles.head}>
        <Text style={styles.title}>
          {step === 'list' && 'Minhas garrafas'}
          {step === 'scan' && 'Adicionar garrafa'}
          {step === 'form' && 'Dados da garrafa'}
          {step === 'edit' && 'Editar garrafa'}
        </Text>
        <PressableScale style={styles.closeBtn} onPress={onClose} activeScale={0.9} overlayRadius={13}>
          <Text style={styles.closeLabel}>×</Text>
        </PressableScale>
      </View>

      {step === 'list' ? (
        <View style={styles.section}>
          <View style={styles.infoBanner}>
            <Text style={styles.infoBannerText}>
              Cadastre suas garrafas e toque em <Text style={{ color: colors.text, fontWeight: '700' }}>Registrar</Text> para lançar o consumo pela garrafa (Cheia, 1/2, 1/4 ou livre). O simulador de bebedouro no Perfil é apenas para testes em modo dev.
            </Text>
          </View>
          {loading ? (
            <SkeletonList count={2} height={64} />
          ) : error && bottles.length === 0 ? (
            <ErrorRetry message={error} onRetry={onRefresh} />
          ) : bottles.length === 0 ? (
            <EmptyState
              message="Nenhuma garrafa com tag NFC cadastrada ainda."
              actionLabel="Adicionar garrafa"
              onAction={() => {
                setTagUid('');
                setFormError('');
                setStep('scan');
              }}
            />
          ) : (
            <View style={styles.list}>
              {bottles.map((bottle) => (
                <View key={bottle.id} style={styles.bottleRow}>
                  <PressableScale
                    style={styles.bottleMainTap}
                    onPress={() => openEdit(bottle)}
                    activeScale={0.98}
                  >
                    <View style={styles.bottleIcon}>
                      <BottleIcon size={21} color={colors.blue} />
                    </View>
                    <View style={styles.bottleInfo}>
                      <Text style={styles.bottleName}>{bottle.name}</Text>
                      <Text style={styles.bottleMeta}>
                        {bottle.capacityMl} ml · {bottle.tagUid}
                      </Text>
                    </View>
                  </PressableScale>
                  {onQuickTapBottle ? (
                    <PressableScale
                      style={styles.registerChip}
                      onPress={() => {
                        onClose();
                        onQuickTapBottle(bottle);
                      }}
                      activeScale={0.95}
                    >
                      <Text style={styles.registerChipText}>Registrar</Text>
                    </PressableScale>
                  ) : null}
                </View>
              ))}
            </View>
          )}

          <PressableScale
            onPress={() => {
              setTagUid('');
              setFormError('');
              setStep('scan');
            }}
            activeScale={0.98}
            overlayRadius={14}
          >
            <LinearGradient colors={['#8cddff', '#53bcef']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.primaryBtn}>
              <PlusIcon size={18} color={colors.blueDark} />
              <Text style={styles.primaryLabel}>Adicionar garrafa</Text>
            </LinearGradient>
          </PressableScale>
        </View>
      ) : null}

      {step === 'scan' ? (
        <View style={styles.section}>
          <View style={styles.nfcBox}>
            <View style={styles.ring}>
              <Animated.View
                style={[
                  styles.pulse,
                  {
                    opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }),
                    transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1.55] }) }],
                  },
                ]}
              />
              <View style={styles.nfcCore}>
                <NfcIcon size={40} color={colors.blue} />
              </View>
            </View>
            <Text style={styles.nfcText}>Encoste a tag na garrafa</Text>
            <Text style={styles.nfcSubtext}>
              {nfcMode === 'mock'
                ? 'Modo simulado ativo — simule ou digite o UID da tag.'
                : 'Aproxime o celular da etiqueta NFC da garrafa.'}
            </Text>
          </View>

          {nfcMode === 'mock' ? (
            <PressableScale onPress={handleSimulateTag} activeScale={0.98} overlayRadius={14}>
              <LinearGradient colors={['#8cddff', '#53bcef']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.primaryBtn}>
                <Text style={styles.primaryLabel}>Simular tag</Text>
              </LinearGradient>
            </PressableScale>
          ) : null}

          <Text style={styles.fieldLabel}>Ou digite o UID da tag manualmente</Text>
          <View style={styles.inlineInputRow}>
            <TextInput
              value={tagUid}
              onChangeText={setTagUid}
              placeholder="Ex: NFC-GARRAFA-01"
              placeholderTextColor={colors.navInactive}
              style={[styles.input, { flex: 1 }]}
              autoCapitalize="characters"
              autoCorrect={false}
            />
            <PressableScale style={styles.smallBtn} onPress={handleContinueWithManualTag} activeScale={0.95} overlayRadius={12}>
              <Text style={styles.smallBtnText}>Usar</Text>
            </PressableScale>
          </View>
          {formError ? <Text style={styles.errorText}>{formError}</Text> : null}

          <PressableScale style={styles.backBtn} onPress={() => setStep('list')} activeScale={0.96}>
            <Text style={styles.backText}>Voltar</Text>
          </PressableScale>
        </View>
      ) : null}

      {step === 'form' || step === 'edit' ? (
        <View style={styles.section}>
          <View style={styles.tagBadge}>
            <NfcIcon size={16} color={colors.aqua} />
            <Text style={styles.tagBadgeText}>
              {step === 'form' ? tagUid : editingBottle?.tagUid}
            </Text>
          </View>

          <Text style={styles.fieldLabel}>Nome da garrafa</Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Ex: Térmica Azul"
            placeholderTextColor={colors.navInactive}
            style={styles.input}
          />

          <Text style={styles.fieldLabel}>Capacidade (ml)</Text>
          <View style={styles.presets}>
            {CAPACITY_PRESETS.map((preset) => {
              const active = Number(capacity) === preset;
              return (
                <PressableScale
                  key={preset}
                  style={[styles.presetChip, active && styles.presetChipActive]}
                  onPress={() => setCapacity(String(preset))}
                  activeScale={0.95}
                  overlayRadius={11}
                >
                  <Text style={[styles.presetText, active && styles.presetTextActive]}>
                    {preset} ml
                  </Text>
                </PressableScale>
              );
            })}
          </View>
          <TextInput
            value={capacity}
            onChangeText={setCapacity}
            placeholder="Outro valor (ml)"
            placeholderTextColor={colors.navInactive}
            style={styles.input}
            keyboardType="number-pad"
          />

          {formError ? <Text style={styles.errorText}>{formError}</Text> : null}

          <PressableScale
            onPress={step === 'form' ? submitCreate : submitEdit}
            disabled={busy}
            activeScale={0.98}
            overlayRadius={14}
          >
            <LinearGradient colors={['#8cddff', '#53bcef']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.primaryBtn}>
              {busy ? (
                <ActivityIndicator color={colors.blueDark} />
              ) : (
                <Text style={styles.primaryLabel}>
                  {step === 'form' ? 'Salvar garrafa' : 'Salvar alterações'}
                </Text>
              )}
            </LinearGradient>
          </PressableScale>

          {step === 'edit' ? (
            <PressableScale style={styles.deleteBtn} onPress={handleDelete} disabled={busy} activeScale={0.97}>
              <TrashIcon size={16} color="#f87171" />
              <Text style={styles.deleteText}>Excluir garrafa</Text>
            </PressableScale>
          ) : null}

          <PressableScale style={styles.backBtn} onPress={() => setStep('list')} activeScale={0.96}>
            <Text style={styles.backText}>Voltar</Text>
          </PressableScale>
        </View>
      ) : null}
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
  list: {
    gap: 8,
  },
  bottleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  bottleMainTap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  registerChip: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 11,
    backgroundColor: 'rgba(114, 208, 250, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(114, 208, 250, 0.3)',
  },
  registerChipText: {
    color: colors.blue,
    fontSize: 12.5,
    fontWeight: '800',
  },
  infoBanner: {
    padding: 11,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
  },
  infoBannerText: {
    color: colors.muted,
    fontSize: 12.5,
    lineHeight: 17,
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
  primaryBtn: {
    minHeight: 52,
    borderRadius: 14,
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
  nfcBox: {
    paddingVertical: 24,
    paddingHorizontal: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(114, 208, 250, 0.35)',
    backgroundColor: '#091720',
    alignItems: 'center',
    gap: 10,
  },
  ring: {
    width: 96,
    height: 96,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulse: {
    position: 'absolute',
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.blue,
  },
  nfcCore: {
    width: 82,
    height: 82,
    borderRadius: 41,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: '#0d1e2a',
  },
  nfcText: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  nfcSubtext: {
    color: colors.muted,
    fontSize: 12.5,
    textAlign: 'center',
  },
  fieldLabel: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '700',
  },
  inlineInputRow: {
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
  smallBtn: {
    minHeight: 50,
    paddingHorizontal: 16,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(114, 208, 250, 0.3)',
    backgroundColor: 'rgba(114, 208, 250, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallBtnText: {
    color: colors.blue,
    fontSize: 14,
    fontWeight: '700',
  },
  tagBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 7,
    paddingVertical: 6,
    paddingHorizontal: 11,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: 'rgba(94, 234, 212, 0.3)',
    backgroundColor: 'rgba(94, 234, 212, 0.1)',
  },
  tagBadgeText: {
    color: colors.aqua,
    fontSize: 12.5,
    fontWeight: '800',
  },
  presets: {
    flexDirection: 'row',
    gap: 8,
  },
  presetChip: {
    flex: 1,
    minHeight: 42,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetChipActive: {
    borderColor: colors.blue,
    backgroundColor: 'rgba(114, 208, 250, 0.14)',
  },
  presetText: {
    color: colors.muted,
    fontSize: 13.5,
    fontWeight: '700',
  },
  presetTextActive: {
    color: colors.blue,
  },
  errorText: {
    color: '#fca5a5',
    fontSize: 13,
  },
  deleteBtn: {
    minHeight: 48,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.25)',
    backgroundColor: 'rgba(248, 113, 113, 0.08)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  deleteText: {
    color: '#fca5a5',
    fontSize: 14.5,
    fontWeight: '700',
  },
  backBtn: {
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: '700',
  },
});
