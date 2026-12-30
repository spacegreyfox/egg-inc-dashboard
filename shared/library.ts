import type { Value, HistoryPoint } from './types.ts';
export type Section = 'collection' | 'space' | 'career';
export interface Variant {
  rarity: number;
  slots: number;
  effects: string[];
  loose: number;
  socketed: number;
  equipped: boolean;
  stones: string[];
  first?: number;
  baseline?: boolean;
}
export interface Tier {
  id: string;
  family: string;
  group: string;
  tier: number;
  image: string;
  name: string;
  variants: Variant[];
  discovered?: boolean;
  recipe?: boolean;
  craftable?: boolean;
  first?: number;
  baseline?: boolean;
  materials?: { id: string; count: number }[];
}
export interface Flight {
  id: string;
  ship: string;
  mode: string;
  status: string;
  duration?: number;
  start?: number;
  end?: number;
  capacity?: number;
  level?: number;
  target?: string;
  fuel: string;
  active: boolean;
  aborted: boolean;
  virtue: boolean;
  uncertain: boolean;
}
export interface Run {
  id: string;
  contract: string;
  name: string;
  accepted?: number;
  grade: string;
  goals?: number;
  total?: number;
  peak?: Value;
  eggs?: number;
  boosts?: number;
  replay?: boolean;
  cancelled?: boolean;
  won?: boolean;
  score?: number;
  team?: number;
  change?: number;
  tracked?: boolean;
}
export interface Library {
  collection: { items: Tier[]; virtue: Tier[]; visited: number; complete: boolean; virtueComplete: boolean };
  space: { flights: Flight[]; fuel: string; limits: Record<string, number[]> };
  career: { runs: Run[] };
}
export type RunChart = { population: HistoryPoint[]; delivered: HistoryPoint[] };
export function rates(runs: Run[]) {
  const attempts = runs.filter((r) => !r.cancelled && r.won != null);
  const unique = new Set(attempts.map((r) => r.contract)),
    wins = attempts.filter((r) => r.won);
  return {
    contracts: unique.size,
    completed: new Set(wins.map((r) => r.contract)).size,
    attempts: attempts.length,
    wins: wins.length,
    unknown: runs.filter((r) => !r.cancelled && r.won == null).length,
    cancelled: runs.filter((r) => r.cancelled).length,
    replays: runs.filter((r) => r.replay).length,
  };
}
