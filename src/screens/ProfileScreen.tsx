import * as Clipboard from 'expo-clipboard';
import { LinearGradient } from 'expo-linear-gradient';
import * as Sharing from 'expo-sharing';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Share, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { captureRef } from 'react-native-view-shot';

import { ApiError } from '../api/client';
import {
  BellIcon,
  BottleIcon,
  ChevronRightIcon,
  CopyIcon,
  LockIcon,
  LogOutIcon,
  PencilIcon,
  ShieldIcon,
  TrashIcon,
  TrophyIcon,
} from '../components/Icons';
import { ModalSheet } from '../components/ModalSheet';
import { PressableScale } from '../components/PressableScale';
import {
  bestYearStreak,
  getStreak,
  litresFormat,
  numberFormat,
  yearStats,
} from '../logic';
import { colors } from '../theme';
import { AppState, UserProfile } from '../types';

type Props = {
  state: AppState;
  user: UserProfile | null;
  bottleCount?: number;
  freezeAvailable?: boolean;
  onToast: (message: string) => void;
  onOpenAuth: () => void;
  onLogout: (goToOffline?: boolean) => Promise<void>;
  onUpdateName: (name: string) => Promise<unknown>;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  onDeleteAccount: (password: string) => Promise<void>;
  onOpenPrivacy: () => void;
  onOpenBottles: () => void;
  onOpenReminders: () => void;
  onOpenAchievements: () => void;
  onOpenSimulator?: () => void;
};

function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'B+';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function ProfileScreen({
  state,
  user,
  bottleCount = 0,
  freezeAvailable = true,
  onToast,
  onOpenAuth,
  onLogout,
  onUpdateName,
  onChangePassword,
  onDeleteAccount,
  onOpenPrivacy,
  onOpenBottles,
  onOpenReminders,
  onOpenAchievements,
  onOpenSimulator,
}: Props) {
  const stats = yearStats(state.records, state.settings.goal);
  const streak = bestYearStreak(state.records, state.settings.goal);
  const currentStreak = getStreak(state.records, state.settings.goal);
  const litres = litresFormat(stats.total);
  const year = new Date().getFullYear();
  const cardRef = useRef<React.ComponentRef<typeof View>>(null);
  const [sharing, setSharing] = useState(false);
  const { width } = useWindowDimensions();
  const headlineSize = Math.min(36, Math.max(28, Math.min(width, 480) * 0.08));
  const headlineLineHeight = Math.round(headlineSize * 1.04);
  const headlineLetterSpacing = headlineSize * -0.05;

  // Modais de conta
  const [editNameOpen, setEditNameOpen] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [nameError, setNameError] = useState('');
  const [nameBusy, setNameBusy] = useState(false);

  const [passwordOpen, setPasswordOpen] = useState(false);
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [pwdError, setPwdError] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePwd, setDeletePwd] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);

  const numbers = [
    { label: 'Total no ano', value: `${litres} L` },
    { label: 'Média por dia', value: `${numberFormat(stats.average)} ml` },
    { label: 'Melhor streak', value: `${streak} dias` },
    { label: 'Dias na meta', value: String(stats.goalDays) },
  ];

  const handleShare = async () => {
    if (sharing) return;
    setSharing(true);
    const plain = stats.total
      ? `VOCÊ BEBEU ${litres} LITROS. O AQUÁRIO PEDIU AUTÓGRAFO.`
      : 'SEU ANO AQUÁTICO COMEÇA COM O PRIMEIRO GOLE.';
    try {
      const uri = await captureRef(cardRef, { format: 'png', quality: 1, result: 'tmpfile' });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'BEBA+' });
      } else {
        await Share.share({ message: plain, title: 'BEBA+' });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (!/cancel/i.test(message)) onToast('Não foi possível compartilhar.');
    } finally {
      setSharing(false);
    }
  };

  const handleCopyFriendCode = async () => {
    if (!user?.friendCode) return;
    await Clipboard.setStringAsync(user.friendCode);
    onToast(`Código ${user.friendCode} copiado!`);
  };

  const openEditName = () => {
    setNameInput(user?.name ?? '');
    setNameError('');
    setEditNameOpen(true);
  };

  const submitName = async () => {
    if (nameBusy) return;
    if (nameInput.trim().length < 2) {
      setNameError('Nome deve ter pelo menos 2 caracteres.');
      return;
    }
    setNameBusy(true);
    setNameError('');
    try {
      await onUpdateName(nameInput.trim());
      setEditNameOpen(false);
      onToast('Nome atualizado.');
    } catch (err) {
      setNameError(err instanceof ApiError ? err.message : 'Não foi possível atualizar.');
    } finally {
      setNameBusy(false);
    }
  };

  const submitPassword = async () => {
    if (pwdBusy) return;
    if (!currentPwd) {
      setPwdError('Informe sua senha atual.');
      return;
    }
    if (newPwd.length < 6) {
      setPwdError('A nova senha deve ter pelo menos 6 caracteres.');
      return;
    }
    setPwdBusy(true);
    setPwdError('');
    try {
      await onChangePassword(currentPwd, newPwd);
      setPasswordOpen(false);
      setCurrentPwd('');
      setNewPwd('');
      onToast('Senha alterada com sucesso.');
    } catch (err) {
      setPwdError(err instanceof ApiError ? err.message : 'Não foi possível alterar a senha.');
    } finally {
      setPwdBusy(false);
    }
  };

  const submitDelete = async () => {
    if (deleteBusy) return;
    if (!deletePwd) {
      setDeleteError('Confirme com sua senha para excluir a conta.');
      return;
    }
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await onDeleteAccount(deletePwd);
      setDeleteOpen(false);
      setDeletePwd('');
      onToast('Conta excluída.');
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : 'Não foi possível excluir a conta.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const navRows = [
    {
      label: 'Minhas garrafas',
      hint: bottleCount > 0 ? `${bottleCount} cadastrada(s)` : 'Tags NFC e capacidades',
      Icon: BottleIcon,
      onPress: onOpenBottles,
      requiresAuth: false,
    },
    {
      label: 'Lembretes',
      hint: 'Automáticos, personalizados e silêncio',
      Icon: BellIcon,
      onPress: onOpenReminders,
      requiresAuth: false,
    },
    {
      label: 'Conquistas',
      hint: 'Medalhas e metas atingidas',
      Icon: TrophyIcon,
      onPress: onOpenAchievements,
      requiresAuth: true,
    },
    {
      label: 'Privacidade',
      hint: user?.privacy.hideFromRankings ? 'Modo discreto ativo' : 'Rankings e bloqueios',
      Icon: ShieldIcon,
      onPress: onOpenPrivacy,
      requiresAuth: true,
    },
    {
      label: 'Alterar senha',
      hint: 'Atualizar sua senha de acesso',
      Icon: LockIcon,
      onPress: () => {
        setCurrentPwd('');
        setNewPwd('');
        setPwdError('');
        setPasswordOpen(true);
      },
      requiresAuth: true,
    },
  ].filter((row) => !row.requiresAuth || Boolean(user));

  return (
    <View>
      <View style={styles.head}>
        <Text style={styles.title}>Meu perfil</Text>
      </View>

      {user ? (
        <View style={styles.accountCard}>
          <View style={styles.accountTop}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{initialsFromName(user.name)}</Text>
            </View>
            <View style={styles.accountInfo}>
              <View style={styles.nameRow}>
                <Text style={styles.accountName} numberOfLines={1}>
                  {user.name}
                </Text>
                <PressableScale onPress={openEditName} activeScale={0.9} pressedOverlay={null}>
                  <PencilIcon size={15} color={colors.blue} />
                </PressableScale>
              </View>
              <Text style={styles.accountEmail} numberOfLines={1}>
                {user.email}
              </Text>
            </View>
          </View>

          <View style={styles.accountMetaRow}>
            {user.friendCode ? (
              <PressableScale
                style={styles.metaChip}
                onPress={handleCopyFriendCode}
                activeScale={0.96}
                overlayRadius={12}
              >
                <Text style={styles.metaChipLabel}>CÓDIGO</Text>
                <View style={styles.metaChipValueRow}>
                  <Text style={styles.metaChipValue}>{user.friendCode}</Text>
                  <CopyIcon size={14} color={colors.blue} />
                </View>
              </PressableScale>
            ) : null}

            <View style={styles.metaChip}>
              <Text style={styles.metaChipLabel}>STREAK ATUAL</Text>
              <Text style={styles.metaChipValue}>
                {currentStreak} {currentStreak === 1 ? 'dia' : 'dias'}
              </Text>
              <Text style={styles.freezeHint}>
                {freezeAvailable ? '1 congelamento/sem disponível' : 'Congelamento usado na semana'}
              </Text>
            </View>
          </View>
        </View>
      ) : (
        <View style={styles.guestCard}>
          <Text style={styles.guestTitle}>Modo offline</Text>
          <Text style={styles.guestBody}>
            Entre ou crie uma conta para sincronizar seus registros, competir com amigos e salvar suas garrafas.
          </Text>
          <PressableScale onPress={onOpenAuth} activeScale={0.98} overlayRadius={14}>
            <LinearGradient
              colors={['#8cddff', '#53bcef']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.guestBtn}
            >
              <Text style={styles.guestBtnText}>Entrar ou criar conta</Text>
            </LinearGradient>
          </PressableScale>
        </View>
      )}

      <View style={styles.navList}>
        {navRows.map(({ label, hint, Icon, onPress }) => (
          <PressableScale
            key={label}
            style={styles.navRow}
            onPress={onPress}
            activeScale={0.98}
            overlayRadius={15}
          >
            <View style={styles.navIconWrap}>
              <Icon size={20} color={colors.blue} />
            </View>
            <View style={styles.navTextWrap}>
              <Text style={styles.navLabel}>{label}</Text>
              <Text style={styles.navHint}>{hint}</Text>
            </View>
            <ChevronRightIcon size={17} color={colors.muted} />
          </PressableScale>
        ))}

        {onOpenSimulator ? (
          <PressableScale
            style={styles.navRow}
            onPress={onOpenSimulator}
            activeScale={0.98}
            overlayRadius={15}
          >
            <View style={[styles.navIconWrap, { backgroundColor: 'rgba(94, 234, 212, 0.12)' }]}>
              <BottleIcon size={20} color={colors.aqua} />
            </View>
            <View style={styles.navTextWrap}>
              <Text style={styles.navLabel}>Simulador de bebedouro (dev)</Text>
              <Text style={styles.navHint}>Testar /api/v1/dispensers/fill e SSE</Text>
            </View>
            <ChevronRightIcon size={17} color={colors.muted} />
          </PressableScale>
        ) : null}
      </View>

      <View ref={cardRef} collapsable={false} style={styles.shareCardWrap}>
        <LinearGradient
          colors={['#17445d', '#0c2637', '#091b29']}
          locations={[0, 0.68, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.57, y: 0.82 }}
          style={styles.shareCard}
        >
          <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
            <Defs>
              <RadialGradient id="shareGlow" cx="95%" cy="0%" r="62%">
                <Stop offset="0" stopColor="#69d2ff" stopOpacity={0.29} />
                <Stop offset="0.38" stopColor="#69d2ff" stopOpacity={0.12} />
                <Stop offset="0.7" stopColor="#69d2ff" stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#shareGlow)" />
          </Svg>

          <View style={styles.shareOrb} />
          <View style={styles.shareOrbRing24} />
          <View style={styles.shareOrbRing52} />

          <View style={styles.shareBrand}>
            <Text style={styles.shareBrandText}>BEBA+</Text>
            <Text style={styles.shareBrandYear}>{year}</Text>
          </View>

          <Text
            style={[
              styles.shareHeadline,
              {
                fontSize: headlineSize,
                lineHeight: headlineLineHeight,
                letterSpacing: headlineLetterSpacing,
              },
            ]}
          >
            {stats.total > 0 ? (
              <>
                VOCÊ BEBEU <Text style={styles.shareHighlight}>{litres} LITROS.</Text> O AQUÁRIO
                PEDIU AUTÓGRAFO.
              </>
            ) : (
              'SEU ANO AQUÁTICO COMEÇA COM O PRIMEIRO GOLE.'
            )}
          </Text>

          <View style={styles.shareStats}>
            <View style={styles.shareStat}>
              <Text style={styles.shareStatValue}>{litres} L</Text>
              <Text style={styles.shareStatLabel}>Água bebida</Text>
            </View>
            <View style={styles.shareStat}>
              <Text style={styles.shareStatValue}>{streak}</Text>
              <Text style={styles.shareStatLabel}>Maior streak</Text>
            </View>
            <View style={styles.shareStat}>
              <Text style={styles.shareStatValue}>{stats.goalDays}</Text>
              <Text style={styles.shareStatLabel}>Dias na meta</Text>
            </View>
          </View>
        </LinearGradient>
      </View>

      {[numbers.slice(0, 2), numbers.slice(2)].map((row, rowIndex) => (
        <View
          key={`row-${rowIndex}`}
          style={[styles.profileRow, { marginTop: rowIndex === 0 ? 13 : 10 }]}
        >
          {row.map((item) => (
            <View key={item.label} style={styles.profileNumber}>
              <Text style={styles.profileNumberLabel}>{item.label}</Text>
              <Text style={styles.profileNumberValue}>{item.value}</Text>
            </View>
          ))}
        </View>
      ))}

      <PressableScale
        onPress={handleShare}
        disabled={sharing}
        activeScale={0.98}
        overlayRadius={16}
        accessibilityRole="button"
        accessibilityLabel="Compartilhar"
      >
        <LinearGradient
          colors={['#8cddff', '#53bcef']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={[styles.shareButton, sharing && styles.shareButtonBusy]}
        >
          <Text style={styles.shareButtonLabel}>
            {sharing ? 'Preparando imagem…' : 'Compartilhar'}
          </Text>
        </LinearGradient>
      </PressableScale>

      {user ? (
        <View style={styles.dangerZone}>
          <PressableScale
            style={styles.logoutBtn}
            onPress={() => onLogout(false)}
            activeScale={0.98}
            overlayRadius={14}
          >
            <LogOutIcon size={18} color={colors.text} />
            <Text style={styles.logoutLabel}>Sair da conta</Text>
          </PressableScale>

          <PressableScale
            style={styles.deleteBtn}
            onPress={() => {
              setDeletePwd('');
              setDeleteError('');
              setDeleteOpen(true);
            }}
            activeScale={0.98}
            overlayRadius={14}
          >
            <TrashIcon size={17} color="#f87171" />
            <Text style={styles.deleteLabel}>Excluir conta</Text>
          </PressableScale>
        </View>
      ) : null}

      {/* Modal: Editar nome */}
      <ModalSheet visible={editNameOpen} onClose={() => setEditNameOpen(false)}>
        <Text style={styles.modalTitle}>Editar nome</Text>
        <TextInput
          value={nameInput}
          onChangeText={setNameInput}
          placeholder="Seu nome"
          placeholderTextColor={colors.navInactive}
          style={styles.modalInput}
          autoCapitalize="words"
        />
        {nameError ? <Text style={styles.modalError}>{nameError}</Text> : null}
        <PressableScale onPress={submitName} disabled={nameBusy} activeScale={0.98} overlayRadius={14}>
          <LinearGradient colors={['#8cddff', '#53bcef']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.modalBtn}>
            {nameBusy ? <ActivityIndicator color={colors.blueDark} /> : <Text style={styles.modalBtnText}>Salvar</Text>}
          </LinearGradient>
        </PressableScale>
      </ModalSheet>

      {/* Modal: Alterar senha */}
      <ModalSheet visible={passwordOpen} onClose={() => setPasswordOpen(false)}>
        <Text style={styles.modalTitle}>Alterar senha</Text>
        <TextInput
          value={currentPwd}
          onChangeText={setCurrentPwd}
          placeholder="Senha atual"
          placeholderTextColor={colors.navInactive}
          style={styles.modalInput}
          secureTextEntry
        />
        <TextInput
          value={newPwd}
          onChangeText={setNewPwd}
          placeholder="Nova senha (mín. 6 caracteres)"
          placeholderTextColor={colors.navInactive}
          style={[styles.modalInput, { marginTop: 10 }]}
          secureTextEntry
        />
        {pwdError ? <Text style={styles.modalError}>{pwdError}</Text> : null}
        <PressableScale onPress={submitPassword} disabled={pwdBusy} activeScale={0.98} overlayRadius={14}>
          <LinearGradient colors={['#8cddff', '#53bcef']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.modalBtn}>
            {pwdBusy ? <ActivityIndicator color={colors.blueDark} /> : <Text style={styles.modalBtnText}>Atualizar senha</Text>}
          </LinearGradient>
        </PressableScale>
      </ModalSheet>

      {/* Modal: Excluir conta */}
      <ModalSheet visible={deleteOpen} onClose={() => setDeleteOpen(false)}>
        <Text style={styles.modalTitle}>Excluir conta</Text>
        <Text style={styles.modalWarning}>
          Esta ação apaga permanentemente todos os seus registros, garrafas, grupos e lembretes.
        </Text>
        <TextInput
          value={deletePwd}
          onChangeText={setDeletePwd}
          placeholder="Confirme com sua senha"
          placeholderTextColor={colors.navInactive}
          style={styles.modalInput}
          secureTextEntry
        />
        {deleteError ? <Text style={styles.modalError}>{deleteError}</Text> : null}
        <PressableScale
          style={styles.modalDeleteBtn}
          onPress={submitDelete}
          disabled={deleteBusy}
          activeScale={0.98}
          overlayRadius={14}
        >
          {deleteBusy ? (
            <ActivityIndicator color="#fecaca" />
          ) : (
            <Text style={styles.modalDeleteBtnText}>Confirmar exclusão</Text>
          )}
        </PressableScale>
      </ModalSheet>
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
  accountCard: {
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    marginBottom: 14,
    gap: 14,
  },
  accountTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(114, 208, 250, 0.35)',
    backgroundColor: 'rgba(114, 208, 250, 0.14)',
  },
  avatarText: {
    color: colors.blue,
    fontSize: 18,
    fontWeight: '800',
  },
  accountInfo: {
    flex: 1,
    gap: 3,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  accountName: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '800',
    flexShrink: 1,
  },
  accountEmail: {
    color: colors.muted,
    fontSize: 13,
  },
  accountMetaRow: {
    flexDirection: 'row',
    gap: 10,
  },
  metaChip: {
    flex: 1,
    padding: 11,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
    gap: 3,
  },
  metaChipLabel: {
    color: colors.muted,
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  metaChipValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metaChipValue: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  freezeHint: {
    color: colors.aqua,
    fontSize: 11,
    fontWeight: '600',
  },
  guestCard: {
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    marginBottom: 14,
    gap: 8,
  },
  guestTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
  },
  guestBody: {
    color: colors.muted,
    fontSize: 13.5,
    lineHeight: 19,
  },
  guestBtn: {
    minHeight: 48,
    marginTop: 6,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guestBtnText: {
    color: colors.blueDark,
    fontSize: 15,
    fontWeight: '800',
  },
  navList: {
    gap: 8,
    marginBottom: 18,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 13,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  navIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(114, 208, 250, 0.1)',
  },
  navTextWrap: {
    flex: 1,
    gap: 2,
  },
  navLabel: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  navHint: {
    color: colors.muted,
    fontSize: 12,
  },
  shareCardWrap: {
    borderRadius: 27,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(132, 214, 250, 0.25)',
    backgroundColor: '#0c2637',
  },
  shareCard: {
    minHeight: 390,
    paddingVertical: 23,
    paddingHorizontal: 20,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  shareOrb: {
    position: 'absolute',
    width: 280,
    height: 280,
    top: 45,
    right: -165,
    borderRadius: 140,
    borderWidth: 1,
    borderColor: 'rgba(185, 232, 255, 0.15)',
  },
  shareOrbRing24: {
    position: 'absolute',
    width: 328,
    height: 328,
    top: 21,
    right: -189,
    borderRadius: 164,
    borderWidth: 1,
    borderColor: 'rgba(185, 232, 255, 0.025)',
  },
  shareOrbRing52: {
    position: 'absolute',
    width: 384,
    height: 384,
    top: -7,
    right: -217,
    borderRadius: 192,
    borderWidth: 1,
    borderColor: 'rgba(185, 232, 255, 0.02)',
  },
  shareBrand: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
  },
  shareBrandText: {
    color: '#b9eaff',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 1.9,
  },
  shareBrandYear: {
    color: '#b9eaff',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 1.9,
  },
  shareHeadline: {
    marginTop: 42,
    marginBottom: 28,
    color: '#f4fbff',
    fontWeight: '900',
  },
  shareHighlight: {
    color: '#7bd5ff',
  },
  shareStats: {
    flexDirection: 'row',
    gap: 7,
  },
  shareStat: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(189, 231, 250, 0.2)',
    backgroundColor: 'rgba(3, 22, 34, 0.37)',
  },
  shareStatValue: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.8,
  },
  shareStatLabel: {
    marginTop: 5,
    color: '#b0cddd',
    fontSize: 10,
    lineHeight: 13,
  },
  profileRow: {
    flexDirection: 'row',
    gap: 10,
  },
  profileNumber: {
    flex: 1,
    padding: 15,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  profileNumberLabel: {
    color: colors.muted,
    fontSize: 12,
  },
  profileNumberValue: {
    marginTop: 8,
    color: colors.text,
    fontSize: 22,
    fontWeight: '800',
  },
  shareButton: {
    minHeight: 56,
    marginTop: 14,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shareButtonBusy: {
    opacity: 0.7,
  },
  shareButtonLabel: {
    color: colors.blueDark,
    fontSize: 16,
    fontWeight: '800',
  },
  dangerZone: {
    marginTop: 22,
    gap: 10,
  },
  logoutBtn: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  logoutLabel: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  deleteBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.25)',
    backgroundColor: 'rgba(248, 113, 113, 0.07)',
  },
  deleteLabel: {
    color: '#fca5a5',
    fontSize: 14,
    fontWeight: '700',
  },
  modalTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 12,
  },
  modalWarning: {
    color: colors.muted,
    fontSize: 13.5,
    lineHeight: 19,
    marginBottom: 14,
  },
  modalInput: {
    minHeight: 52,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
    color: colors.text,
    fontSize: 15.5,
  },
  modalError: {
    color: '#fca5a5',
    fontSize: 13,
    marginTop: 8,
  },
  modalBtn: {
    minHeight: 52,
    marginTop: 14,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnText: {
    color: colors.blueDark,
    fontSize: 15.5,
    fontWeight: '800',
  },
  modalDeleteBtn: {
    minHeight: 52,
    marginTop: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.4)',
    backgroundColor: 'rgba(220, 38, 38, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalDeleteBtnText: {
    color: '#fecaca',
    fontSize: 15.5,
    fontWeight: '800',
  },
});
