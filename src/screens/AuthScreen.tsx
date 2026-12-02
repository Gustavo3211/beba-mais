import { LinearGradient } from 'expo-linear-gradient';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError } from '../api/client';
import { BrandDrop } from '../components/Icons';
import { PressableScale } from '../components/PressableScale';
import { colors } from '../theme';

type Mode = 'login' | 'register' | 'forgot' | 'reset';

type Props = {
  initialMode?: 'login' | 'register';
  onLogin: (email: string, password: string) => Promise<unknown>;
  onRegister: (name: string, email: string, password: string) => Promise<unknown>;
  onForgotPassword: (email: string) => Promise<{ ok: boolean; message: string }>;
  onResetPassword: (token: string, newPassword: string) => Promise<{ reset: boolean }>;
  onContinueOffline: () => void;
  onToast: (message: string) => void;
};

type FieldErrors = {
  name?: string;
  email?: string;
  password?: string;
  token?: string;
  form?: string;
};

export function AuthScreen({
  initialMode = 'login',
  onLogin,
  onRegister,
  onForgotPassword,
  onResetPassword,
  onContinueOffline,
  onToast,
}: Props) {
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);

  const switchMode = (next: Mode) => {
    setMode(next);
    setErrors({});
  };

  const validate = (): boolean => {
    const next: FieldErrors = {};
    if (mode === 'register' && name.trim().length < 2) {
      next.name = 'Digite seu nome (mínimo 2 caracteres).';
    }
    if ((mode === 'login' || mode === 'register' || mode === 'forgot') && !/^\S+@\S+\.\S+$/.test(email.trim())) {
      next.email = 'Informe um e-mail válido.';
    }
    if ((mode === 'login' || mode === 'register' || mode === 'reset') && password.length < 6) {
      next.password = 'A senha precisa ter pelo menos 6 caracteres.';
    }
    if (mode === 'reset' && resetToken.trim().length < 10) {
      next.token = 'Informe o token de redefinição.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async () => {
    if (busy || !validate()) return;
    setBusy(true);
    setErrors({});
    try {
      if (mode === 'login') {
        await onLogin(email.trim(), password);
        onToast('Bem-vindo de volta!');
      } else if (mode === 'register') {
        await onRegister(name.trim(), email.trim(), password);
        onToast('Conta criada com sucesso!');
      } else if (mode === 'forgot') {
        const res = await onForgotPassword(email.trim());
        onToast(res.message);
        setPassword('');
        setMode('reset');
      } else if (mode === 'reset') {
        await onResetPassword(resetToken.trim(), password);
        onToast('Senha redefinida. Agora você pode entrar.');
        setPassword('');
        setResetToken('');
        setMode('login');
      }
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.details && error.details.length > 0) {
          const fieldErrs: FieldErrors = {};
          for (const d of error.details) {
            if (d.path === 'name') fieldErrs.name = d.message;
            else if (d.path === 'email') fieldErrs.email = d.message;
            else if (d.path === 'password' || d.path === 'newPassword') fieldErrs.password = d.message;
            else if (d.path === 'token') fieldErrs.token = d.message;
            else fieldErrs.form = d.message;
          }
          setErrors(fieldErrs);
        } else {
          setErrors({ form: error.message });
        }
      } else {
        setErrors({ form: 'Não foi possível concluir agora. Tente novamente.' });
      }
    } finally {
      setBusy(false);
    }
  };

  const primaryLabel =
    mode === 'login'
      ? 'Entrar'
      : mode === 'register'
        ? 'Criar conta'
        : mode === 'forgot'
          ? 'Enviar instruções'
          : 'Redefinir senha';

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.container,
          { paddingTop: insets.top + 28, paddingBottom: insets.bottom + 28 },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.brandRow}>
          <BrandDrop size={34} />
          <Text style={styles.brandText}>
            BEBA<Text style={styles.brandPlus}>+</Text>
          </Text>
        </View>

        <Text style={styles.subtitle}>
          Sincronize suas garrafas, lembretes e desafios com amigos.
        </Text>

        {mode === 'login' || mode === 'register' ? (
          <View style={styles.tabs}>
            <PressableScale
              style={[styles.tab, mode === 'login' && styles.tabActive]}
              onPress={() => switchMode('login')}
              activeScale={0.96}
              overlayRadius={12}
            >
              <Text style={[styles.tabText, mode === 'login' && styles.tabTextActive]}>Entrar</Text>
            </PressableScale>
            <PressableScale
              style={[styles.tab, mode === 'register' && styles.tabActive]}
              onPress={() => switchMode('register')}
              activeScale={0.96}
              overlayRadius={12}
            >
              <Text style={[styles.tabText, mode === 'register' && styles.tabTextActive]}>
                Criar conta
              </Text>
            </PressableScale>
          </View>
        ) : (
          <View style={styles.recoveryHeader}>
            <Text style={styles.recoveryTitle}>
              {mode === 'forgot' ? 'Recuperar senha' : 'Inserir nova senha'}
            </Text>
            <PressableScale onPress={() => switchMode('login')} activeScale={0.95} pressedOverlay={null}>
              <Text style={styles.linkText}>Voltar ao login</Text>
            </PressableScale>
          </View>
        )}

        <View style={styles.formCard}>
          {mode === 'register' ? (
            <View style={styles.field}>
              <Text style={styles.label}>Nome</Text>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Como quer ser chamado"
                placeholderTextColor={colors.navInactive}
                style={[styles.input, errors.name && styles.inputError]}
                autoCapitalize="words"
                returnKeyType="next"
              />
              {errors.name ? <Text style={styles.errorText}>{errors.name}</Text> : null}
            </View>
          ) : null}

          {mode !== 'reset' ? (
            <View style={styles.field}>
              <Text style={styles.label}>E-mail</Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="voce@exemplo.com"
                placeholderTextColor={colors.navInactive}
                style={[styles.input, errors.email && styles.inputError]}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
              />
              {errors.email ? <Text style={styles.errorText}>{errors.email}</Text> : null}
            </View>
          ) : (
            <View style={styles.field}>
              <Text style={styles.label}>Token de redefinição</Text>
              <TextInput
                value={resetToken}
                onChangeText={setResetToken}
                placeholder="Cole o token gerado"
                placeholderTextColor={colors.navInactive}
                style={[styles.input, errors.token && styles.inputError]}
                autoCapitalize="none"
                autoCorrect={false}
              />
              {errors.token ? <Text style={styles.errorText}>{errors.token}</Text> : null}
            </View>
          )}

          {mode !== 'forgot' ? (
            <View style={styles.field}>
              <Text style={styles.label}>{mode === 'reset' ? 'Nova senha' : 'Senha'}</Text>
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="Mínimo 6 caracteres"
                placeholderTextColor={colors.navInactive}
                style={[styles.input, errors.password && styles.inputError]}
                secureTextEntry
                autoCapitalize="none"
              />
              {errors.password ? <Text style={styles.errorText}>{errors.password}</Text> : null}
            </View>
          ) : null}

          {errors.form ? <Text style={styles.formError}>{errors.form}</Text> : null}

          {mode === 'login' ? (
            <View style={styles.forgotRow}>
              <PressableScale onPress={() => switchMode('forgot')} activeScale={0.95} pressedOverlay={null}>
                <Text style={styles.linkText}>Esqueci minha senha</Text>
              </PressableScale>
            </View>
          ) : null}

          {mode === 'forgot' ? (
            <View style={styles.forgotRow}>
              <PressableScale onPress={() => switchMode('reset')} activeScale={0.95} pressedOverlay={null}>
                <Text style={styles.linkText}>Já tenho um token</Text>
              </PressableScale>
            </View>
          ) : null}

          <PressableScale
            onPress={handleSubmit}
            disabled={busy}
            activeScale={0.98}
            overlayRadius={16}
          >
            <LinearGradient
              colors={['#8cddff', '#53bcef']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={[styles.submitBtn, busy && { opacity: 0.7 }]}
            >
              {busy ? (
                <ActivityIndicator color={colors.blueDark} />
              ) : (
                <Text style={styles.submitLabel}>{primaryLabel}</Text>
              )}
            </LinearGradient>
          </PressableScale>
        </View>

        <PressableScale
          style={styles.offlineButton}
          onPress={onContinueOffline}
          activeScale={0.97}
          overlayRadius={14}
        >
          <Text style={styles.offlineButtonText}>Continuar sem conta</Text>
          <Text style={styles.offlineSubtext}>Usar apenas no aparelho (modo offline)</Text>
        </PressableScale>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  container: {
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
    paddingHorizontal: 20,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  brandText: {
    color: colors.text,
    fontSize: 30,
    fontWeight: '900',
    letterSpacing: -1.5,
  },
  brandPlus: {
    color: colors.blue,
  },
  subtitle: {
    color: colors.muted,
    fontSize: 14.5,
    lineHeight: 20,
    marginBottom: 22,
  },
  tabs: {
    flexDirection: 'row',
    gap: 8,
    padding: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    marginBottom: 16,
  },
  tab: {
    flex: 1,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
  tabActive: {
    backgroundColor: 'rgba(114, 208, 250, 0.14)',
  },
  tabText: {
    color: colors.muted,
    fontSize: 15,
    fontWeight: '700',
  },
  tabTextActive: {
    color: colors.blue,
  },
  recoveryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  recoveryTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '800',
  },
  formCard: {
    padding: 18,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    gap: 14,
  },
  field: {
    gap: 6,
  },
  label: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '700',
  },
  input: {
    minHeight: 54,
    paddingHorizontal: 15,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
    color: colors.text,
    fontSize: 16,
  },
  inputError: {
    borderColor: '#f87171',
  },
  errorText: {
    color: '#fca5a5',
    fontSize: 12.5,
  },
  formError: {
    color: '#fca5a5',
    fontSize: 13.5,
    padding: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(248, 113, 113, 0.1)',
  },
  forgotRow: {
    alignItems: 'flex-end',
  },
  linkText: {
    color: colors.blue,
    fontSize: 13.5,
    fontWeight: '700',
  },
  submitBtn: {
    minHeight: 56,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  submitLabel: {
    color: colors.blueDark,
    fontSize: 16.5,
    fontWeight: '800',
  },
  offlineButton: {
    marginTop: 18,
    paddingVertical: 15,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: 'center',
    gap: 3,
  },
  offlineButtonText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  offlineSubtext: {
    color: colors.muted,
    fontSize: 12,
  },
});
