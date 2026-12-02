import { shiftDateKey } from './dates.js';

/**
 * Cálculos puros de ranking social, grupo e competições.
 */

export function computeUncappedPercentage(consumedMl, goalMl) {
  if (!Number.isFinite(goalMl) || goalMl <= 0) return 0;
  return Math.round((Math.max(0, consumedMl) / goalMl) * 100);
}

export function rankEntriesByPercentage(entries) {
  const sorted = entries.slice().sort((a, b) => {
    if (b.percentage !== a.percentage) return b.percentage - a.percentage;
    if ((b.consumedMl ?? 0) !== (a.consumedMl ?? 0)) return (b.consumedMl ?? 0) - (a.consumedMl ?? 0);
    return String(a.name ?? '').localeCompare(String(b.name ?? ''));
  });

  return sorted.map((entry, idx) => ({
    ...entry,
    position: idx + 1,
  }));
}

export function deriveCompetitionStatus(startDate, endDate, todayDateKey) {
  if (todayDateKey < startDate) return 'scheduled';
  if (todayDateKey > endDate) return 'finished';
  return 'active';
}

/**
 * Calcula placar de competição:
 * - Média da % da meta diária nos dias decorridos do período (dia sem registro = 0%).
 * - Desempate por quantidade de dias em que bateu a meta.
 */
export function computeCompetitionLeaderboard({ startDate, endDate, todayDateKey, participants }) {
  const effectiveEnd = todayDateKey < endDate ? todayDateKey : endDate;
  const elapsedDays = [];
  if (effectiveEnd >= startDate) {
    let cursor = startDate;
    while (cursor <= effectiveEnd && elapsedDays.length < 366) {
      elapsedDays.push(cursor);
      cursor = shiftDateKey(cursor, 1);
    }
  }

  const scored = participants.map((p) => {
    const goalMl = Math.max(1, Number(p.goalMl));
    let sumPct = 0;
    let goalDays = 0;

    for (const dayKey of elapsedDays) {
      const dayMl = Number(p.totalsByDate.get(dayKey) ?? 0);
      sumPct += (dayMl / goalMl) * 100;
      if (dayMl >= goalMl) goalDays += 1;
    }

    const avgPercentage =
      elapsedDays.length > 0 ? Math.round((sumPct / elapsedDays.length) * 10) / 10 : 0;

    return {
      userId: Number(p.userId),
      name: p.name,
      avgPercentage,
      goalDays,
    };
  });

  scored.sort((a, b) => {
    if (b.avgPercentage !== a.avgPercentage) return b.avgPercentage - a.avgPercentage;
    if (b.goalDays !== a.goalDays) return b.goalDays - a.goalDays;
    return a.name.localeCompare(b.name);
  });

  return scored.map((entry, index) => ({
    ...entry,
    position: index + 1,
  }));
}
