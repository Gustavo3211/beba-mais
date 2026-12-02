import assert from 'node:assert/strict';
import test from 'node:test';

import { hashDeviceKey, verifyDeviceKey } from '../src/utils/crypto.js';
import {
  computeBestYearStreak,
  computeCurrentStreak,
  computeYearStats,
  dateKeyInTimezone,
  shiftDateKey,
} from '../src/utils/dates.js';

test('computeCurrentStreak conta sequência atual até hoje ou ontem', () => {
  const totals = new Map([
    ['2026-11-28', 2000],
    ['2026-11-29', 2200],
    ['2026-11-30', 2000],
    ['2026-12-01', 500], // Ainda não bateu hoje, streak de ontem deve ser preservada
  ]);
  assert.equal(computeCurrentStreak(totals, 2000, '2026-12-01'), 3);

  // Ao bater a meta hoje, streak sobe para 4
  totals.set('2026-12-01', 2000);
  assert.equal(computeCurrentStreak(totals, 2000, '2026-12-01'), 4);
});

test('computeCurrentStreak zera quando ontem e hoje estão abaixo da meta', () => {
  const totals = new Map([
    ['2026-11-29', 2500],
    ['2026-11-30', 1200],
    ['2026-12-01', 800],
  ]);
  assert.equal(computeCurrentStreak(totals, 2000, '2026-12-01'), 0);
});

test('computeBestYearStreak e computeYearStats calculam recorde e média anual', () => {
  const totals = new Map([
    ['2026-01-01', 2000],
    ['2026-01-02', 2100],
    ['2026-01-03', 1000],
    ['2026-01-05', 2500],
    ['2026-01-06', 2500],
    ['2026-01-07', 2500],
  ]);

  assert.equal(computeBestYearStreak(totals, 2000, 2026, '2026-01-10'), 3);

  const stats = computeYearStats(totals, 2000, 2026, '2026-01-10');
  assert.equal(stats.totalMl, 12600);
  assert.equal(stats.daysWithRecords, 6);
  assert.equal(stats.goalDays, 5);
  assert.equal(stats.averageMl, 2100);
});

test('shiftDateKey e dateKeyInTimezone lidam com virada de mês e fuso horário', () => {
  assert.equal(shiftDateKey('2026-11-30', 1), '2026-12-01');
  assert.equal(shiftDateKey('2026-01-01', -1), '2025-12-31');

  // 2026-12-02T01:30:00Z corresponde a 2026-12-01 22:30 em America/Sao_Paulo (-03:00)
  const date = new Date('2026-12-02T01:30:00.000Z');
  assert.equal(dateKeyInTimezone(date, 'America/Sao_Paulo'), '2026-12-01');
});

test('verifyDeviceKey valida chave SHA-256 em tempo constante', () => {
  const hash = hashDeviceKey('dev-fountain-secret-b700');
  assert.equal(verifyDeviceKey('dev-fountain-secret-b700', hash), true);
  assert.equal(verifyDeviceKey('wrong-secret', hash), false);
  assert.equal(verifyDeviceKey('dev-fountain-secret-b700', 'invalid-hex'), false);
});
