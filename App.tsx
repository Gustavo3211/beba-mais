import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { apiRequest } from './src/api/client';
import { BottomNav, Tab } from './src/components/BottomNav';
import { BrandDrop, NfcIcon } from './src/components/Icons';
import { PressableScale } from './src/components/PressableScale';
import { SettingsModal } from './src/components/SettingsModal';
import { OfflineBanner } from './src/components/StateViews';
import { Toast, ToastState } from './src/components/Toast';
import { useBottles } from './src/hooks/useBottles';
import { useCompetitions } from './src/hooks/useCompetitions';
import { useReminders } from './src/hooks/useReminders';
import { getStreakWithFreeze, numberFormat } from './src/logic';
import {
  configureNotifications,
  registerQuickActionListeners,
  resetIgnoredStreak,
  syncNotifications,
} from './src/notifications';
import { AchievementsScreen } from './src/screens/AchievementsScreen';
import { AuthScreen } from './src/screens/AuthScreen';
import { BottlesModal } from './src/screens/BottlesModal';
import { CalendarScreen } from './src/screens/CalendarScreen';
import { CompetitionModal } from './src/screens/CompetitionModal';
import { DispenserSimulatorModal } from './src/screens/DispenserSimulatorModal';
import { HomeScreen, SocialHighlight } from './src/screens/HomeScreen';
import { PhoneTapModal } from './src/screens/PhoneTapModal';
import { PrivacyScreen } from './src/screens/PrivacyScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { RemindersScreen } from './src/screens/RemindersScreen';
import { SocialScreen } from './src/screens/SocialScreen';
import { useWaterStore } from './src/store';
import { colors } from './src/theme';
import { Bottle, Settings, WaterRecord } from './src/types';

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <AppShell />
    </SafeAreaProvider>
  );
}

function AppShell() {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>('home');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tapModalOpen, setTapModalOpen] = useState(false);
  const [bottlesOpen, setBottlesOpen] = useState(false);
  const [pendingTagForBottle, setPendingTagForBottle] = useState<string | null>(null);
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [achievementsOpen, setAchievementsOpen] = useState(false);
  const [compModalOpen, setCompModalOpen] = useState(false);
  const [compId, setCompId] = useState<number | null>(null);
  const [compCreateMode, setCompCreateMode] = useState(false);
  const [compPresetGroupId, setCompPresetGroupId] = useState<number | null>(null);
  const [socialHighlight, setSocialHighlight] = useState<SocialHighlight | null>(null);
  const [toast, setToast] = useState<ToastState>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const slideX = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;

  const showToast = useCallback((message: string) => setToast({ message, id: Date.now() }), []);
  const hideToast = useCallback(() => setToast(null), []);

  const handleExternalRecorded = useCallback(
    (record: WaterRecord) => {
      const label = record.bottleName ? `${record.bottleName}: ` : '';
      showToast(`${label}+${numberFormat(record.amount)} ml`);
    },
    [showToast]
  );

  const {
    state,
    authMode,
    token,
    user,
    isOffline,
    pendingSyncCount,
    addWater,
    editWater,
    deleteWater,
    undoLast,
    updateSettings,
    touch,
    login,
    register,
    continueOffline,
    openAuth,
    logout,
    updateProfile,
    changePassword,
    forgotPassword,
    resetPassword,
    deleteAccount,
  } = useWaterStore({ onExternalWaterRecorded: handleExternalRecorded });

  const {
    bottles,
    loading: bottlesLoading,
    error: bottlesError,
    refresh: refreshBottles,
    createBottle,
    updateBottle,
    deleteBottle,
  } = useBottles(token);

  const {
    reminders,
    loading: remindersLoading,
    updateReminders,
  } = useReminders(token, state);

  const {
    competitions,
    loading: competitionsLoading,
    refresh: refreshCompetitions,
  } = useCompetitions(token);

  const simulatorEnabled =
    __DEV__ || process.env.EXPO_PUBLIC_ENABLE_SIMULATOR === 'true';

  const configured = useRef(false);
  useEffect(() => {
    if (!state) return;
    if (!configured.current) {
      configured.current = true;
      configureNotifications().catch(() => {});
    }
    touch();
  }, [state, touch]);

  useEffect(() => {
    const unsub = registerQuickActionListeners((ml) => {
      addWater(ml);
      showToast(`+${numberFormat(ml)} ml`);
    });
    return unsub;
  }, [addWater, showToast]);

  useEffect(() => {
    if (state) syncNotifications(state, reminders);
  }, [state, reminders]);

  useEffect(() => {
    if (!token) {
      setSocialHighlight(null);
      return;
    }
    let active = true;
    apiRequest<{ highlight: SocialHighlight | null }>('/api/v1/social/home-highlight', { token })
      .then((res) => {
        if (active) setSocialHighlight(res.highlight ?? null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [token, state?.records.length, state?.settings.goal]);

  const changeTab = useCallback(
    (next: Tab) => {
      if (next === tab) {
        scrollRef.current?.scrollTo({ y: 0, animated: true });
        return;
      }
      const order: Record<Tab, number> = { home: 0, calendar: 1, social: 2, profile: 3 };
      const direction = order[next] > order[tab] ? 1 : -1;
      slideX.setValue(direction * 34);
      fade.setValue(0.35);
      setTab(next);
      scrollRef.current?.scrollTo({ y: 0, animated: false });
      Animated.parallel([
        Animated.timing(slideX, {
          toValue: 0,
          duration: 280,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(fade, {
          toValue: 1,
          duration: 240,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
      ]).start();
    },
    [tab, slideX, fade]
  );

  if (!state || authMode === 'loading') {
    return (
      <View style={[styles.root, styles.loading]}>
        <Text style={styles.loadingBrand}>
          BEBA<Text style={styles.brandPlus}>+</Text>
        </Text>
        <Text style={styles.loadingText}>Carregando…</Text>
      </View>
    );
  }

  if (authMode === 'prompt') {
    return (
      <View style={styles.root}>
        <AuthScreen
          onLogin={login}
          onRegister={register}
          onForgotPassword={forgotPassword}
          onResetPassword={resetPassword}
          onContinueOffline={continueOffline}
          onToast={showToast}
        />
        <Toast toast={toast} bottomInset={insets.bottom} onHide={hideToast} />
      </View>
    );
  }

  const handleAdd = (amount: number) => {
    resetIgnoredStreak().catch(() => {});
    addWater(amount);
    showToast(`+${numberFormat(amount)} ml`);
  };

  const handlePhoneTapLog = (amountMl: number, bottle: Bottle) => {
    resetIgnoredStreak().catch(() => {});
    addWater(amountMl, {
      source: 'phone_tap',
      bottleId: bottle.id,
      bottleName: bottle.name,
    });
  };

  const handleSaveSettings = (next: Settings) => {
    updateSettings(next);
    setSettingsOpen(false);
    showToast('Meta atualizada.');
  };

  return (
    <View style={styles.root}>
      <View style={[styles.app, { paddingTop: insets.top + 16 }]}>
        <View style={styles.topbar}>
          <PressableScale
            style={styles.brand}
            onPress={() => changeTab('home')}
            activeScale={0.96}
            pressedOverlay={null}
            accessibilityRole="link"
            accessibilityLabel="BEBA+"
          >
            <BrandDrop size={29} />
            <Text style={styles.brandText}>
              BEBA<Text style={styles.brandPlus}>+</Text>
            </Text>
          </PressableScale>
          <PressableScale
            style={styles.iconButton}
            onPress={() => setTapModalOpen(true)}
            activeScale={0.92}
            overlayRadius={16}
            accessibilityRole="button"
            accessibilityLabel="Registrar gole com tag NFC da garrafa"
          >
            <NfcIcon size={21} />
          </PressableScale>
        </View>

        {isOffline ? <OfflineBanner pendingCount={pendingSyncCount} /> : null}

        <ScrollView
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={{ paddingBottom: 96 + insets.bottom }}
          showsVerticalScrollIndicator={false}
        >
          <Animated.View style={{ opacity: fade, transform: [{ translateX: slideX }] }}>
            {tab === 'home' ? (
              <HomeScreen
                state={state}
                socialHighlight={token ? socialHighlight : null}
                onAdd={handleAdd}
                onUndo={undoLast}
                onEditRecord={editWater}
                onDeleteRecord={deleteWater}
                onOpenSettings={() => setSettingsOpen(true)}
                onOpenSocial={() => changeTab('social')}
                onOpenReminders={() => setRemindersOpen(true)}
              />
            ) : null}
            {tab === 'calendar' ? <CalendarScreen state={state} /> : null}
            {tab === 'social' ? (
              <SocialScreen
                state={state}
                token={token}
                user={user}
                competitions={competitions}
                competitionsLoading={competitionsLoading}
                onOpenAuth={openAuth}
                onOpenCompetition={(id) => {
                  setCompId(id);
                  setCompCreateMode(false);
                  setCompModalOpen(true);
                }}
                onOpenCreateCompetition={(presetGroupId) => {
                  setCompId(null);
                  setCompCreateMode(true);
                  setCompPresetGroupId(presetGroupId ?? null);
                  setCompModalOpen(true);
                }}
                onToast={showToast}
              />
            ) : null}
            {tab === 'profile' ? (
              <ProfileScreen
                state={state}
                user={user}
                bottleCount={bottles.length}
                freezeAvailable={getStreakWithFreeze(state.records, state.settings.goal).freezeAvailable}
                onToast={showToast}
                onOpenAuth={openAuth}
                onLogout={logout}
                onUpdateName={(name) => updateProfile({ name })}
                onChangePassword={changePassword}
                onDeleteAccount={deleteAccount}
                onOpenPrivacy={() => setPrivacyOpen(true)}
                onOpenBottles={() => {
                  setPendingTagForBottle(null);
                  setBottlesOpen(true);
                }}
                onOpenReminders={() => setRemindersOpen(true)}
                onOpenAchievements={() => setAchievementsOpen(true)}
                onOpenSimulator={simulatorEnabled ? () => setSimulatorOpen(true) : undefined}
              />
            ) : null}
          </Animated.View>
        </ScrollView>
      </View>

      <BottomNav active={tab} bottomInset={insets.bottom} onChange={changeTab} />
      <Toast toast={toast} bottomInset={insets.bottom} onHide={hideToast} />
      <SettingsModal
        visible={settingsOpen}
        settings={state.settings}
        onClose={() => setSettingsOpen(false)}
        onSave={handleSaveSettings}
      />
      <PhoneTapModal
        visible={tapModalOpen}
        bottles={bottles}
        onClose={() => setTapModalOpen(false)}
        onLogTap={handlePhoneTapLog}
        onRegisterTag={(uid) => {
          setPendingTagForBottle(uid ?? null);
          setBottlesOpen(true);
        }}
        onToast={showToast}
      />
      <BottlesModal
        visible={bottlesOpen}
        initialTagUid={pendingTagForBottle}
        bottles={bottles}
        loading={bottlesLoading}
        error={bottlesError}
        onRefresh={refreshBottles}
        onCreate={createBottle}
        onUpdate={updateBottle}
        onDelete={deleteBottle}
        onClose={() => {
          setBottlesOpen(false);
          setPendingTagForBottle(null);
        }}
        onToast={showToast}
      />
      {simulatorEnabled ? (
        <DispenserSimulatorModal
          visible={simulatorOpen}
          bottles={bottles}
          onClose={() => setSimulatorOpen(false)}
          onOpenBottles={() => {
            setPendingTagForBottle(null);
            setBottlesOpen(true);
          }}
        />
      ) : null}
      <PrivacyScreen
        visible={privacyOpen}
        token={token}
        user={user}
        onClose={() => setPrivacyOpen(false)}
        onUpdatePrivacy={(privacy) => updateProfile({ privacy })}
        onToast={showToast}
      />
      <RemindersScreen
        visible={remindersOpen}
        loading={remindersLoading}
        reminders={reminders}
        onUpdate={updateReminders}
        onClose={() => setRemindersOpen(false)}
        onToast={showToast}
      />
      <AchievementsScreen
        visible={achievementsOpen}
        token={token}
        onClose={() => setAchievementsOpen(false)}
      />
      <CompetitionModal
        visible={compModalOpen}
        token={token}
        myUserId={user?.id ?? null}
        competitionId={compId}
        createMode={compCreateMode}
        presetGroupId={compPresetGroupId}
        onClose={() => setCompModalOpen(false)}
        onSaved={refreshCompetitions}
        onToast={showToast}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  app: {
    flex: 1,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    paddingHorizontal: 18,
  },
  topbar: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 25,
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  brandText: {
    color: colors.text,
    fontSize: 23,
    fontWeight: '900',
    letterSpacing: -1.3,
  },
  brandPlus: {
    color: colors.blue,
  },
  iconButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  scroll: {
    flex: 1,
  },
  loading: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingBrand: {
    color: colors.text,
    fontSize: 34,
    fontWeight: '900',
    letterSpacing: -1.8,
  },
  loadingText: {
    color: colors.muted,
    fontSize: 14,
  },
});
