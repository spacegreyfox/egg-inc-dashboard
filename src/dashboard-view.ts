import type { HistoryPoint, Metrics } from '../shared/types.ts';

export function changeAcross(points: HistoryPoint[]) {
  if (
    points.length < 2 ||
    points.some(
      (p, i) =>
        p.segment !== points[0].segment ||
        (i > 0 && p.gap) ||
        p.value == null ||
        p.value === '' ||
        !Number.isFinite(Number(p.value)),
    )
  )
    return null;
  const a = points[0].value,
    b = points.at(-1)!.value;
  if (typeof a === 'string' && typeof b === 'string' && /^\d+$/.test(a) && /^\d+$/.test(b))
    return (BigInt(b) - BigInt(a)).toString();
  const diff = Number(b) - Number(a);
  return Number.isFinite(diff) ? diff : null;
}

export function statGroups(stats: Metrics) {
  const groups: Record<string, string[]> = {
    Progression: ['soulEggs', 'prophecyEggs', 'truthEggs', 'prestiges'],
    Currencies: ['lifetimeCash', 'goldEarned', 'goldSpent', 'piggyBank'],
    'Egg production': Object.keys(stats).filter((key) => key.startsWith('eggTotal')),
    Activity: ['drones', 'eliteDrones', 'boostsUsed', 'piggyBreaks'],
  };
  const known = new Set(Object.values(groups).flat());
  groups.Other = Object.keys(stats).filter((key) => !known.has(key));
  return Object.entries(groups)
    .map(([title, keys]) => ({ title, keys: keys.filter((key) => stats[key]) }))
    .filter((g) => g.keys.length);
}

// Decorative markers identify rows only. They don't claim a particular in-game egg type.
export function contractArt(id: string) {
  const hash = Array.from(id).reduce((n, c) => (n * 64 + c.charCodeAt(0)) >>> 0, 0);
  return '/icons/' + ['speckled', 'ribbon', 'crystal'][hash % 3] + '.png';
}

export function deliveredLabel(percent: number | null) {
  if (percent == null) return 'Unavailable';
  if (percent > 99.9 && percent < 100) return '>99.9%';
  if (percent > 0 && percent < 0.1) return '<0.1%';
  return Number(percent.toFixed(1)) + '%';
}
