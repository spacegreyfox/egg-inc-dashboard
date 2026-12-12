import type { HistoryPoint, Value } from '../shared/types.ts';

export interface HistoryLine {
  id: string;
  label: string;
  color: string;
  pointStyle?: 'circle' | 'triangle';
  points: HistoryPoint[];
}

export const populationRanges = [
  ['0.25', 'Last 15 minutes'], ['0.5', 'Last 30 minutes'], ['1', 'Last hour'],
  ['3', 'Last 3 hours'], ['6', 'Last 6 hours'], ['24', 'Last 24 hours'],
  ['168', 'Last 7 days'], ['720', 'Last 30 days'],
] as const;

export function populationScale(points: HistoryPoint[]) {
  const values = points.map(p => numeric(p.value)).filter((v): v is number => v != null && v >= 0);
  if (!values.length) return undefined;
  const low = Math.min(...values), high = Math.max(...values);
  const padding = high === low ? Math.max(1, high * .0001) : (high - low) * .08;
  const target = (high - low + padding * 2) / 7;
  const power = 10 ** Math.floor(Math.log10(target)), fraction = target / power;
  const stepSize = Math.max(1, ([1, 2, 2.5, 5, 10].find(n => n >= fraction) ?? 10) * power);
  const min = Math.max(0, Math.floor((low - padding) / stepSize) * stepSize);
  return { min, max: Math.max(min + stepSize, Math.ceil((high + padding) / stepSize) * stepSize), stepSize };
}

export function populationTick(value: number, step: number): string {
  const units = ['', 'K', 'M', 'B', 'T'];
  const index = Math.min(units.length - 1, Math.max(0, Math.floor(Math.log10(Math.abs(value) || 1) / 3)));
  const scale = 1000 ** index;
  const digits = Math.min(12, Math.max(0, Math.ceil(Math.log10(scale / Math.max(step, Number.EPSILON)))));
  return (value / scale).toLocaleString(undefined, { maximumFractionDigits: digits }) + units[index];
}

export function observationWindow(points: HistoryPoint[]) {
  const times = points.filter(p => numeric(p.value) != null && Number.isFinite(p.time)).map(p => p.time);
  if (!times.length) return undefined;
  const first = Math.min(...times), last = Math.max(...times);
  return first === last ? { min: first - 30000, max: last + 30000 } : { min: first, max: last };
}

export function largestObservationGap(points: HistoryPoint[]) {
  // Compare each line independently; a teammate's reading must not fill a gap.
  const times = [...new Set(points.filter(p => numeric(p.value) != null).map(p => p.time))].sort((a,b)=>a-b);
  return times.slice(1).reduce((gap,time,index)=>Math.max(gap,time-times[index]!),0);
}

function numeric(value: Value | undefined): number | null {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function habitatUsage(population: Value | undefined, capacity: Value | undefined) {
  const used = numeric(population), total = numeric(capacity);
  if (used == null || total == null || used < 0 || total <= 0) return null;
  const occupied = Math.min(used, total);
  return { occupied, available: Math.max(0, total - used), percent: occupied / total * 100 };
}

export function habitatStatus(population: Value | undefined, capacity: Value | undefined) {
  const usage = habitatUsage(population, capacity);
  if (!usage) return null;
  const isFull = Number(population) >= Number(capacity);
  // Rounded compact counts or percentages must never imply a farm is full.
  return { ...usage, isFull, label: (isFull ? 100 : Math.min(99.9, usage.percent)).toFixed(1) + '%' };
}

export interface TrendDatum {
  x: number;
  y: number | null;
  original?: HistoryPoint;
  gapBefore: boolean;
}

// These counters can reset within an otherwise unchanged farm/run identifier.
const cumulative = /^(prestiges|drones|eliteDrones|boostsUsed|piggyBreaks|goldEarned|goldSpent|lifetimeCash|contribution|delivered|eggsLaid|eggsShipped|eggTotal)/;

function decreased(value: Value, before: Value): boolean {
  if (typeof value === 'string' && typeof before === 'string' && /^\d+$/.test(value) && /^\d+$/.test(before)) return BigInt(value) < BigInt(before);
  return Number(value) < Number(before);
}

export function trendData(points: HistoryPoint[], metricKey = ''): TrendDatum[] {
  const data: TrendDatum[] = [];
  let previous: HistoryPoint | undefined;
  for (const point of points) {
    const value = numeric(point.value), before = numeric(previous?.value);
    const reset = cumulative.test(metricKey) && value != null && before != null && decreased(point.value, previous!.value);
    const newRun = previous != null && previous.segment !== point.segment;
    if (newRun || reset) data.push({ x: point.time, y: null, gapBefore: false });
    data.push({ x: point.time, y: value, original: point, gapBefore: !!previous && point.gap && !newRun && !reset && before != null && value != null });
    previous = point;
  }
  return data;
}
