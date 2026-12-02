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
