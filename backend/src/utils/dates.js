/**
 * Utilitários de data, calendário e streak alinhados ao app móvel BEBA+ (src/logic.ts).
 */

const VALID_DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

export function pad2(value) {
  return String(value).padStart(2, '0');
}

/**
 * Formata uma instância Date para YYYY-MM-DD no fuso horário informado.
 */
export function dateKeyInTimezone(date = new Date(), timeZone = 'America/Sao_Paulo') {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);

    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (year && month && day) return `${year}-${month}-${day}`;
  } catch {
    // Fallback para UTC caso um fuso inválido seja fornecido
  }
  return date.toISOString().slice(0, 10);
}

export function isValidDateKey(value) {
  return typeof value === 'string' && VALID_DATE_KEY.test(value);
}

export function shiftDateKey(key, deltaDays) {
  const [year, month, day] = key.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return `${utc.getUTCFullYear()}-${pad2(utc.getUTCMonth() + 1)}-${pad2(utc.getUTCDate())}`;
}

/**
 * Retorna identificador da semana ISO (YYYY-Www) para controle de 1 congelamento/semana.
 */
export function isoWeekKey(dateKey) {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((date - yearStart) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${pad2(weekNo)}`;
}

export function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Converte Date ou string SQL DATE para YYYY-MM-DD.
 */
export function normalizeSqlDate(value) {
  if (value instanceof Date) {
    return `${value.getUTCFullYear()}-${pad2(value.getUTCMonth() + 1)}-${pad2(value.getUTCDate())}`;
  }
  const str = String(value);
  return str.slice(0, 10);
}

/**
 * Converte DATETIME do MySQL (UTC) para string ISO-8601.
 */
export function toIsoTimestamp(value) {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') {
    const parsed = value.includes('T') ? new Date(value) : new Date(`${value.replace(' ', 'T')}Z`);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return new Date().toISOString();
}

/**
 * Calcula a streak atual (RF05): sequência ininterrupta de dias batendo a meta.
 * Se o usuário ainda não bateu a meta hoje, considera a sequência encerrada ontem
 * (comportamento idêntico ao getStreak() de src/logic.ts).
 */
export function computeCurrentStreak(dayTotalsMap, goalMl, todayDateKey) {
  let cursor = todayDateKey;
  if ((dayTotalsMap.get(cursor) ?? 0) < goalMl) {
    cursor = shiftDateKey(cursor, -1);
  }

  let streak = 0;
  while ((dayTotalsMap.get(cursor) ?? 0) >= goalMl) {
    streak += 1;
    cursor = shiftDateKey(cursor, -1);
  }
  return streak;
}

/**
 * Calcula streak atual permitindo 1 dia de congelamento por semana ISO.
 */
export function computeStreakWithFreeze(dayTotalsMap, goalMl, todayDateKey) {
  const currentWeek = isoWeekKey(todayDateKey);
  let cursor = todayDateKey;
  if ((dayTotalsMap.get(cursor) ?? 0) < goalMl) {
    cursor = shiftDateKey(cursor, -1);
  }

  let streak = 0;
  const usedFreezeWeeks = new Set();

  for (let i = 0; i < 3660; i += 1) {
    if ((dayTotalsMap.get(cursor) ?? 0) >= goalMl) {
      streak += 1;
      cursor = shiftDateKey(cursor, -1);
      continue;
    }

    const week = isoWeekKey(cursor);
    const prevDay = shiftDateKey(cursor, -1);
    if (!usedFreezeWeeks.has(week) && (dayTotalsMap.get(prevDay) ?? 0) >= goalMl) {
      usedFreezeWeeks.add(week);
      cursor = prevDay;
      continue;
    }
    break;
  }

  return {
    streak,
    freezeUsedThisWeek: usedFreezeWeeks.has(currentWeek),
    freezeAvailable: !usedFreezeWeeks.has(currentWeek),
  };
}

/**
 * Calcula a maior streak do ano até a data de hoje (idêntico a bestYearStreak() em src/logic.ts).
 */
export function computeBestYearStreak(dayTotalsMap, goalMl, year, todayDateKey) {
  const endKey = todayDateKey.startsWith(`${year}-`) ? todayDateKey : `${year}-12-31`;
  let cursor = `${year}-01-01`;
  let best = 0;
  let current = 0;

  while (cursor <= endKey) {
    if ((dayTotalsMap.get(cursor) ?? 0) >= goalMl) {
      current += 1;
      if (current > best) best = current;
    } else {
      current = 0;
    }
    cursor = shiftDateKey(cursor, 1);
  }
  return best;
}

/**
 * Calcula estatísticas consolidadas do ano (idêntico a yearStats() em src/logic.ts).
 */
export function computeYearStats(dayTotalsMap, goalMl, year, todayDateKey) {
  let totalMl = 0;
  let daysWithRecords = 0;
  let goalDays = 0;

  for (const [key, amount] of dayTotalsMap.entries()) {
    if (key.startsWith(`${year}-`) && key <= todayDateKey && amount > 0) {
      totalMl += amount;
      daysWithRecords += 1;
      if (amount >= goalMl) goalDays += 1;
    }
  }

  return {
    year,
    totalMl,
    daysWithRecords,
    goalDays,
    averageMl: daysWithRecords > 0 ? Math.round(totalMl / daysWithRecords) : 0,
  };
}
