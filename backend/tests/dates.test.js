import assert from 'node:assert/strict';
import test from 'node:test';

import { hashDeviceKey, verifyDeviceKey } from '../src/utils/crypto.js';
import {
  computeBestYearStreak,
  computeCurrentStreak,
  computeStreakWithFreeze,
  computeYearStats,
  dateKeyInTimezone,
  shiftDateKey,
} from '../src/utils/dates.js';
import {
  computeCompetitionLeaderboard,
  computeUncappedPercentage,
  deriveCompetitionStatus,
  rankEntriesByPercentage,
} from '../src/utils/rankings.js';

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

test('computeStreakWithFreeze permite 1 dia perdido por semana sem quebrar a sequência', () => {
  // Semana ISO 2026-W49 (seg 2026-11-30 .. dom 2026-12-06)
  const totals = new Map([
    ['2026-11-30', 2000], // seg
    ['2026-12-01', 200],  // ter (falhou -> congelamento usado!)
    ['2026-12-02', 2100], // qua
  ]);
  const res = computeStreakWithFreeze(totals, 2000, '2026-12-02');
  assert.equal(res.streak, 2);
  assert.equal(res.freezeUsedThisWeek, true);
  assert.equal(res.freezeAvailable, false);

  // Segundo dia perdido na mesma semana quebra a sequência anterior
  totals.set('2026-11-29', 2000);
  totals.set('2026-11-30', 100);
  const res2 = computeStreakWithFreeze(totals, 2000, '2026-12-02');
  assert.equal(res2.streak, 1);
});

test('computeUncappedPercentage e rankEntriesByPercentage calculam ranking sem teto de 100%', () => {
  assert.equal(computeUncappedPercentage(2500, 2000), 125);
  const ranked = rankEntriesByPercentage([
    { userId: 1, name: 'João', consumedMl: 2000, percentage: 100 },
    { userId: 2, name: 'Maria', consumedMl: 2400, percentage: 120 },
  ]);
  assert.equal(ranked[0].userId, 2);
  assert.equal(ranked[0].position, 1);
  assert.equal(ranked[1].position, 2);
});

test('computeCompetitionLeaderboard calcula média do período (0% sem registro) e desempate por dias na meta', () => {
  assert.equal(deriveCompetitionStatus('2026-12-10', '2026-12-16', '2026-12-02'), 'scheduled');
  assert.equal(deriveCompetitionStatus('2026-12-01', '2026-12-07', '2026-12-02'), 'active');
  assert.equal(deriveCompetitionStatus('2026-11-20', '2026-11-26', '2026-12-02'), 'finished');

  // Período de 2 dias: 2026-12-01 e 2026-12-02
  // Alice: dia 1 = 200% (4000/2000, bateu meta), dia 2 = 0% (sem registro) -> média = 100%, goalDays = 1
  // Bob:   dia 1 = 100% (2000/2000, bateu meta), dia 2 = 100% (2000/2000, bateu meta) -> média = 100%, goalDays = 2
  // Empatados em 100%, Bob vence no desempate por ter 2 dias na meta!
  const board = computeCompetitionLeaderboard({
    startDate: '2026-12-01',
    endDate: '2026-12-05',
    todayDateKey: '2026-12-02',
    participants: [
      {
        userId: 1,
        name: 'Alice',
        goalMl: 2000,
        totalsByDate: new Map([['2026-12-01', 4000]]),
      },
      {
        userId: 2,
        name: 'Bob',
        goalMl: 2000,
        totalsByDate: new Map([
          ['2026-12-01', 2000],
          ['2026-12-02', 2000],
        ]),
      },
    ],
  });

  assert.equal(board[0].userId, 2);
  assert.equal(board[0].position, 1);
  assert.equal(board[0].avgPercentage, 100);
  assert.equal(board[0].goalDays, 2);
  assert.equal(board[1].userId, 1);
  assert.equal(board[1].position, 2);
  assert.equal(board[1].goalDays, 1);
});
