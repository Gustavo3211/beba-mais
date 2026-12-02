import { LinearGradient } from 'expo-linear-gradient';
import React, { useState } from 'react';
import { StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { PlusIcon, TrashIcon } from '../components/Icons';
import { ModalSheet } from '../components/ModalSheet';
import { PressableScale } from '../components/PressableScale';
import { EmptyState, SkeletonList } from '../components/StateViews';
import { pad2 } from '../logic';
import { DEFAULT_AUTOMATIC_RULES } from '../notifications';
import { colors } from '../theme';
import { AutomaticRuleId, CustomReminder, ReminderSettings } from '../types';

type Props = {
  visible: boolean;
  loading: boolean;
  reminders: ReminderSettings;
  onUpdate: (updater: (prev: ReminderSettings) => ReminderSettings) => Promise<void>;
  onClose: () => void;
  onToast: (message: string) => void;
};

const AUTO_META: Array<{ id: AutomaticRuleId; label: string; unit: string; min: number; max: number; summary: (v: number) => string }> = [
  { id: 'idle', label: 'Inatividade', unit: 'horas', min: 1, max: 12, summary: (v) => `após ${v}h sem beber` },
  { id: 'critical', label: 'Alerta longo', unit: 'horas', min: 2, max: 16, summary: (v) => `após ${v}h sem beber` },
  { id: 'habit', label: 'Horário de hábito', unit: 'registros mínimos', min: 1, max: 10, summary: (v) => `horário com ≥ ${v} registros` },
  { id: 'muted', label: 'Pausa automática', unit: 'dias', min: 2, max: 30, summary: (v) => `após ${v} dias sem abrir` },
];

const WEEKDAY_LABELS = [
  { day: 0, label: 'D' },
  { day: 1, label: 'S' },
  { day: 2, label: 'T' },
  { day: 3, label: 'Q' },
  { day: 4, label: 'Q' },
  { day: 5, label: 'S' },
  { day: 6, label: 'S' },
];

function shiftHHMM(hhmm: string, deltaMinutes: number): string {
  const [h, m] = hhmm.split(':').map(Number);
  const total = (((h || 0) * 60 + (m || 0) + deltaMinutes) % 1440 + 1440) % 1440;
  return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
}

function formatDaysSummary(days: number[]): string {
  if (days.length === 7) return 'Todos os dias';
  if (days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d))) return 'Seg a Sex';
  const names = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  return days
    .slice()
    .sort((a, b) => a - b)
    .map((d) => names[d])
    .join(', ');
}

export function RemindersScreen({
  visible,
  loading,
  reminders,
  onUpdate,
  onClose,
  onToast,
}: Props) {
  const [editingAutoId, setEditingAutoId] = useState<AutomaticRuleId | null>(null);
  const [autoValue, setAutoValue] = useState('2');
  const [autoTitle, setAutoTitle] = useState('');
  const [autoBody, setAutoBody] = useState('');

  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [editingCustomId, setEditingCustomId] = useState<string | null>(null);
  const [customHour, setCustomHour] = useState(9);
  const [customMinute, setCustomMinute] = useState(0);
  const [customDays, setCustomDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [customTitle, setCustomTitle] = useState('');
  const [customMsg, setCustomMsg] = useState('');
  const [formError, setFormError] = useState('');

  const openEditAuto = (id: AutomaticRuleId) => {
    const rule = reminders.automatic[id];
    setEditingAutoId(id);
    setAutoValue(String(rule.value));
    setAutoTitle(rule.title);
    setAutoBody(rule.body);
    setFormError('');
  };

  const saveEditAuto = async () => {
    if (!editingAutoId) return;
    const meta = AUTO_META.find((m) => m.id === editingAutoId)!;
    const num = Math.round(Number(autoValue));
    if (!Number.isFinite(num) || num < meta.min || num > meta.max) {
      setFormError(`Informe um valor entre ${meta.min} e ${meta.max}.`);
      return;
    }
    if (!autoTitle.trim() || !autoBody.trim()) {
      setFormError('Título e mensagem são obrigatórios.');
      return;
    }
    await onUpdate((prev) => ({
      ...prev,
      automatic: {
        ...prev.automatic,
        [editingAutoId]: {
          ...prev.automatic[editingAutoId],
          value: num,
          title: autoTitle.trim(),
          body: autoBody.trim(),
        },
      },
    }));
    setEditingAutoId(null);
    onToast('Lembrete atualizado.');
  };

  const restoreAutoDefault = async () => {
    if (!editingAutoId) return;
    const def = DEFAULT_AUTOMATIC_RULES[editingAutoId];
    setAutoValue(String(def.value));
    setAutoTitle(def.title);
    setAutoBody(def.body);
    await onUpdate((prev) => ({
      ...prev,
      automatic: { ...prev.automatic, [editingAutoId]: { ...def } },
    }));
    onToast('Padrão restaurado.');
  };

  const openNewCustom = () => {
    setEditingCustomId(null);
    setCustomHour(10);
    setCustomMinute(0);
    setCustomDays([1, 2, 3, 4, 5]);
    setCustomTitle('Hora da água 💧');
    setCustomMsg('Faça uma pausa rápida para um copo.');
    setFormError('');
    setCustomModalOpen(true);
  };

  const openEditCustom = (item: CustomReminder) => {
    setEditingCustomId(item.id);
    setCustomHour(item.hour);
    setCustomMinute(item.minute);
    setCustomDays(item.days);
    setCustomTitle(item.title);
    setCustomMsg(item.message);
    setFormError('');
    setCustomModalOpen(true);
  };

  const toggleDay = (day: number) => {
    setCustomDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const saveCustom = async () => {
    if (!customTitle.trim() || !customMsg.trim()) {
      setFormError('Preencha título e mensagem.');
      return;
    }
    if (customDays.length === 0) {
      setFormError('Escolha pelo menos um dia da semana.');
      return;
    }

    const nextItem: CustomReminder = {
      id: editingCustomId ?? `c-${Date.now()}`,
      title: customTitle.trim(),
      message: customMsg.trim(),
      hour: customHour,
      minute: customMinute,
      days: customDays.slice().sort((a, b) => a - b),
      enabled: true,
    };

    await onUpdate((prev) => ({
      ...prev,
      custom: editingCustomId
        ? prev.custom.map((c) => (c.id === editingCustomId ? { ...nextItem, enabled: c.enabled } : c))
        : [...prev.custom, nextItem],
    }));

    setCustomModalOpen(false);
    onToast(editingCustomId ? 'Lembrete atualizado.' : 'Lembrete criado!');
  };

  const deleteCustom = async () => {
    if (!editingCustomId) return;
    await onUpdate((prev) => ({
      ...prev,
      custom: prev.custom.filter((c) => c.id !== editingCustomId),
    }));
    setCustomModalOpen(false);
    onToast('Lembrete excluído.');
  };

  return (
    <ModalSheet visible={visible} onClose={onClose}>
      <View style={styles.head}>
        <Text style={styles.title}>Lembretes</Text>
        <PressableScale style={styles.closeBtn} onPress={onClose} activeScale={0.9} overlayRadius={13}>
          <Text style={styles.closeLabel}>×</Text>
        </PressableScale>
      </View>

      {loading ? (
        <SkeletonList count={4} height={58} />
      ) : editingAutoId ? (
        <View style={styles.section}>
          <Text style={styles.subTitle}>
            Editar · {AUTO_META.find((m) => m.id === editingAutoId)?.label}
          </Text>
          <Text style={styles.fieldLabel}>
            Tempo ({AUTO_META.find((m) => m.id === editingAutoId)?.unit})
          </Text>
          <TextInput
            value={autoValue}
            onChangeText={setAutoValue}
            keyboardType="number-pad"
            style={styles.input}
          />
          <Text style={styles.fieldLabel}>Título</Text>
          <TextInput value={autoTitle} onChangeText={setAutoTitle} style={styles.input} />
          <Text style={styles.fieldLabel}>Mensagem</Text>
          <TextInput value={autoBody} onChangeText={setAutoBody} style={styles.input} multiline />
          {formError ? <Text style={styles.errorText}>{formError}</Text> : null}

          <PressableScale onPress={saveEditAuto} activeScale={0.98} overlayRadius={14}>
            <LinearGradient colors={['#8cddff', '#53bcef']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.primaryBtn}>
              <Text style={styles.primaryLabel}>Salvar alterações</Text>
            </LinearGradient>
          </PressableScale>

          <PressableScale style={styles.secondaryBtn} onPress={restoreAutoDefault} activeScale={0.97}>
            <Text style={styles.secondaryText}>Restaurar padrão</Text>
          </PressableScale>
          <PressableScale style={styles.backBtn} onPress={() => setEditingAutoId(null)} activeScale={0.96}>
            <Text style={styles.backText}>Voltar</Text>
          </PressableScale>
        </View>
      ) : customModalOpen ? (
        <View style={styles.section}>
          <Text style={styles.subTitle}>
            {editingCustomId ? 'Editar lembrete' : 'Novo lembrete'}
          </Text>

          <Text style={styles.fieldLabel}>Horário</Text>
          <View style={styles.timePickerRow}>
            <View style={styles.timeStepper}>
              <PressableScale
                style={styles.stepBtn}
                onPress={() => setCustomHour((h) => (h + 23) % 24)}
                activeScale={0.9}
              >
                <Text style={styles.stepSymbol}>−</Text>
              </PressableScale>
              <Text style={styles.timeDigits}>{pad2(customHour)}h</Text>
              <PressableScale
                style={styles.stepBtn}
                onPress={() => setCustomHour((h) => (h + 1) % 24)}
                activeScale={0.9}
              >
                <Text style={styles.stepSymbol}>+</Text>
              </PressableScale>
            </View>

            <View style={styles.timeStepper}>
              <PressableScale
                style={styles.stepBtn}
                onPress={() => setCustomMinute((m) => (m + 45) % 60)}
                activeScale={0.9}
              >
                <Text style={styles.stepSymbol}>−</Text>
              </PressableScale>
              <Text style={styles.timeDigits}>{pad2(customMinute)}m</Text>
              <PressableScale
                style={styles.stepBtn}
                onPress={() => setCustomMinute((m) => (m + 15) % 60)}
                activeScale={0.9}
              >
                <Text style={styles.stepSymbol}>+</Text>
              </PressableScale>
            </View>
          </View>

          <Text style={styles.fieldLabel}>Dias da semana</Text>
          <View style={styles.daysChips}>
            {WEEKDAY_LABELS.map(({ day, label }) => {
              const active = customDays.includes(day);
              return (
                <PressableScale
                  key={day}
                  style={[styles.dayChip, active && styles.dayChipActive]}
                  onPress={() => toggleDay(day)}
                  activeScale={0.94}
                  overlayRadius={10}
                >
                  <Text style={[styles.dayChipText, active && styles.dayChipTextActive]}>
                    {label}
                  </Text>
                </PressableScale>
              );
            })}
          </View>

          <Text style={styles.fieldLabel}>Título</Text>
          <TextInput value={customTitle} onChangeText={setCustomTitle} style={styles.input} />
          <Text style={styles.fieldLabel}>Mensagem</Text>
          <TextInput value={customMsg} onChangeText={setCustomMsg} style={styles.input} />
          {formError ? <Text style={styles.errorText}>{formError}</Text> : null}

          <PressableScale onPress={saveCustom} activeScale={0.98} overlayRadius={14}>
            <LinearGradient colors={['#8cddff', '#53bcef']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.primaryBtn}>
              <Text style={styles.primaryLabel}>Salvar lembrete</Text>
            </LinearGradient>
          </PressableScale>

          {editingCustomId ? (
            <PressableScale style={styles.deleteBtn} onPress={deleteCustom} activeScale={0.97}>
              <TrashIcon size={16} color="#f87171" />
              <Text style={styles.deleteText}>Excluir lembrete</Text>
            </PressableScale>
          ) : null}

          <PressableScale style={styles.backBtn} onPress={() => setCustomModalOpen(false)} activeScale={0.96}>
            <Text style={styles.backText}>Voltar</Text>
          </PressableScale>
        </View>
      ) : (
        <View style={styles.section}>
          {/* Topo: Horário de silêncio e teto diário */}
          <View style={styles.card}>
            <Text style={styles.cardEyebrow}>HORÁRIO DE SILÊNCIO</Text>
            <View style={styles.quietGrid}>
              <View style={styles.quietBox}>
                <Text style={styles.quietLabel}>Início</Text>
                <View style={styles.quietControls}>
                  <PressableScale
                    style={styles.miniBtn}
                    onPress={() =>
                      onUpdate((prev) => ({ ...prev, quietStart: shiftHHMM(prev.quietStart, -30) }))
                    }
                    activeScale={0.9}
                  >
                    <Text style={styles.miniSymbol}>−</Text>
                  </PressableScale>
                  <Text style={styles.quietTime}>{reminders.quietStart}</Text>
                  <PressableScale
                    style={styles.miniBtn}
                    onPress={() =>
                      onUpdate((prev) => ({ ...prev, quietStart: shiftHHMM(prev.quietStart, 30) }))
                    }
                    activeScale={0.9}
                  >
                    <Text style={styles.miniSymbol}>+</Text>
                  </PressableScale>
                </View>
              </View>

              <View style={styles.quietBox}>
                <Text style={styles.quietLabel}>Fim</Text>
                <View style={styles.quietControls}>
                  <PressableScale
                    style={styles.miniBtn}
                    onPress={() =>
                      onUpdate((prev) => ({ ...prev, quietEnd: shiftHHMM(prev.quietEnd, -30) }))
                    }
                    activeScale={0.9}
                  >
                    <Text style={styles.miniSymbol}>−</Text>
                  </PressableScale>
                  <Text style={styles.quietTime}>{reminders.quietEnd}</Text>
                  <PressableScale
                    style={styles.miniBtn}
                    onPress={() =>
                      onUpdate((prev) => ({ ...prev, quietEnd: shiftHHMM(prev.quietEnd, 30) }))
                    }
                    activeScale={0.9}
                  >
                    <Text style={styles.miniSymbol}>+</Text>
                  </PressableScale>
                </View>
              </View>
            </View>

            <View style={styles.capRow}>
              <Text style={styles.rowHint}>Máximo por dia</Text>
              <View style={styles.quietControls}>
                <PressableScale
                  style={styles.miniBtn}
                  onPress={() =>
                    onUpdate((prev) => ({ ...prev, dailyCap: Math.max(1, prev.dailyCap - 1) }))
                  }
                  activeScale={0.9}
                >
                  <Text style={styles.miniSymbol}>−</Text>
                </PressableScale>
                <Text style={styles.quietTime}>{reminders.dailyCap}/dia</Text>
                <PressableScale
                  style={styles.miniBtn}
                  onPress={() =>
                    onUpdate((prev) => ({ ...prev, dailyCap: Math.min(24, prev.dailyCap + 1) }))
                  }
                  activeScale={0.9}
                >
                  <Text style={styles.miniSymbol}>+</Text>
                </PressableScale>
              </View>
            </View>
          </View>

          {/* Automáticos */}
          <Text style={styles.groupHeading}>Automáticos</Text>
          <View style={styles.card}>
            {AUTO_META.map((meta, idx) => {
              const rule = reminders.automatic[meta.id];
              return (
                <View key={meta.id}>
                  {idx > 0 ? <View style={styles.divider} /> : null}
                  <View style={styles.ruleRow}>
                    <PressableScale
                      style={styles.ruleTextWrap}
                      onPress={() => openEditAuto(meta.id)}
                      activeScale={0.98}
                      pressedOverlay={null}
                    >
                      <Text style={styles.rowTitle}>{meta.label}</Text>
                      <Text style={styles.rowHint}>{meta.summary(rule.value)} · toque para editar</Text>
                    </PressableScale>
                    <Switch
                      value={rule.enabled}
                      onValueChange={(val) =>
                        onUpdate((prev) => ({
                          ...prev,
                          automatic: {
                            ...prev.automatic,
                            [meta.id]: { ...prev.automatic[meta.id], enabled: val },
                          },
                        }))
                      }
                      trackColor={{ false: colors.surface3, true: colors.blue2 }}
                      thumbColor={colors.text}
                    />
                  </View>
                </View>
              );
            })}
          </View>

          {/* Personalizados */}
          <View style={styles.headingRow}>
            <Text style={styles.groupHeading}>Personalizados</Text>
            <PressableScale style={styles.addChip} onPress={openNewCustom} activeScale={0.95}>
              <PlusIcon size={14} color={colors.blue} />
              <Text style={styles.addChipText}>Novo lembrete</Text>
            </PressableScale>
          </View>
          {reminders.custom.length === 0 ? (
            <EmptyState
              message="Nenhum lembrete personalizado criado."
              actionLabel="+ Novo lembrete"
              onAction={openNewCustom}
            />
          ) : (
            <View style={styles.card}>
              {reminders.custom.map((item, idx) => (
                <View key={item.id}>
                  {idx > 0 ? <View style={styles.divider} /> : null}
                  <View style={styles.ruleRow}>
                    <PressableScale
                      style={styles.ruleTextWrap}
                      onPress={() => openEditCustom(item)}
                      activeScale={0.98}
                      pressedOverlay={null}
                    >
                      <Text style={styles.rowTitle}>
                        {pad2(item.hour)}:{pad2(item.minute)} · {item.title}
                      </Text>
                      <Text style={styles.rowHint}>{formatDaysSummary(item.days)}</Text>
                    </PressableScale>
                    <Switch
                      value={item.enabled}
                      onValueChange={(val) =>
                        onUpdate((prev) => ({
                          ...prev,
                          custom: prev.custom.map((c) =>
                            c.id === item.id ? { ...c, enabled: val } : c
                          ),
                        }))
                      }
                      trackColor={{ false: colors.surface3, true: colors.blue2 }}
                      thumbColor={colors.text}
                    />
                  </View>
                </View>
              ))}
            </View>
          )}

          {/* Notificações sociais */}
          <Text style={styles.groupHeading}>Notificações sociais</Text>
          <View style={styles.card}>
            {(
              [
                { key: 'tap', label: 'Tapinhas 💧', hint: 'Quando alguém mandar um tapinha' },
                { key: 'groupInvite', label: 'Grupos e convites', hint: 'Entrada e convites em grupos' },
                { key: 'competition', label: 'Competições', hint: 'Início e encerramento de desafios' },
                { key: 'weeklySummary', label: 'Resumo semanal', hint: '1 resumo por semana aos domingos' },
              ] as const
            ).map((item, idx) => (
              <View key={item.key}>
                {idx > 0 ? <View style={styles.divider} /> : null}
                <View style={styles.ruleRow}>
                  <View style={styles.ruleTextWrap}>
                    <Text style={styles.rowTitle}>{item.label}</Text>
                    <Text style={styles.rowHint}>{item.hint}</Text>
                  </View>
                  <Switch
                    value={reminders.socialPush[item.key]}
                    onValueChange={(val) =>
                      onUpdate((prev) => ({
                        ...prev,
                        socialPush: { ...prev.socialPush, [item.key]: val },
                      }))
                    }
                    trackColor={{ false: colors.surface3, true: colors.blue2 }}
                    thumbColor={colors.text}
                  />
                </View>
              </View>
            ))}
          </View>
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
    marginBottom: 14,
  },
  title: {
    color: colors.text,
    fontSize: 21,
    fontWeight: '800',
  },
  subTitle: {
    color: colors.text,
    fontSize: 17,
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
  card: {
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  cardEyebrow: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.1,
    marginBottom: 10,
  },
  quietGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  quietBox: {
    flex: 1,
    padding: 10,
    borderRadius: 13,
    backgroundColor: colors.surface2,
    alignItems: 'center',
    gap: 6,
  },
  quietLabel: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '700',
  },
  quietControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  quietTime: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  miniBtn: {
    width: 32,
    height: 32,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniSymbol: {
    color: colors.blue,
    fontSize: 16,
    fontWeight: '800',
  },
  capRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  headingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  groupHeading: {
    color: colors.text,
    fontSize: 15.5,
    fontWeight: '800',
    marginTop: 4,
  },
  addChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: 'rgba(114, 208, 250, 0.3)',
    backgroundColor: 'rgba(114, 208, 250, 0.1)',
  },
  addChipText: {
    color: colors.blue,
    fontSize: 12.5,
    fontWeight: '700',
  },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  ruleTextWrap: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    color: colors.text,
    fontSize: 14.5,
    fontWeight: '700',
  },
  rowHint: {
    color: colors.muted,
    fontSize: 12,
  },
  divider: {
    height: 1,
    backgroundColor: colors.line,
    marginVertical: 11,
  },
  fieldLabel: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '700',
  },
  input: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
    color: colors.text,
    fontSize: 15,
  },
  timePickerRow: {
    flexDirection: 'row',
    gap: 10,
  },
  timeStepper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 8,
    borderRadius: 13,
    backgroundColor: colors.surface2,
  },
  stepBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepSymbol: {
    color: colors.blue,
    fontSize: 18,
    fontWeight: '800',
  },
  timeDigits: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
  },
  daysChips: {
    flexDirection: 'row',
    gap: 6,
  },
  dayChip: {
    flex: 1,
    minHeight: 40,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayChipActive: {
    borderColor: colors.blue,
    backgroundColor: 'rgba(114, 208, 250, 0.18)',
  },
  dayChipText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '800',
  },
  dayChipTextActive: {
    color: colors.blue,
  },
  primaryBtn: {
    minHeight: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryLabel: {
    color: colors.blueDark,
    fontSize: 15.5,
    fontWeight: '800',
  },
  secondaryBtn: {
    minHeight: 46,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: {
    color: colors.blue,
    fontSize: 14,
    fontWeight: '700',
  },
  deleteBtn: {
    minHeight: 46,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.28)',
    backgroundColor: 'rgba(248, 113, 113, 0.08)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  deleteText: {
    color: '#fca5a5',
    fontSize: 14,
    fontWeight: '700',
  },
  backBtn: {
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: '700',
  },
  errorText: {
    color: '#fca5a5',
    fontSize: 13,
  },
});
