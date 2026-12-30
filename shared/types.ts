export type Source = 'reported' | 'calculated' | 'estimated';
export type Value = number | string | null;
export interface Metric {
  label: string;
  value: Value;
  unit: string;
  source: Source;
  at: number | null;
  note?: string;
}
export type Metrics = Record<string, Metric>;
export interface Equipment {
  name: string;
  image: string;
  stones: string[];
}
export interface Farm {
  hatchery?: Hatchery;
  id: string;
  segment: string;
  name: string;
  egg: string;
  at: number | null;
  metrics: Metrics;
  artifacts: Equipment[];
  boosts: { name: string; until: number | null }[];
  forecast: { population: number; capacity: number; rate: number; until: number; at: number } | null;
  notes: string[];
}
export interface Member {
  estimatedAt?: number;
  trend?: TrendPoint[];
  growthSeconds?: number;
  id: string;
  name: string;
  me: boolean;
  metrics: Metrics;
  artifacts: Equipment[];
}
export interface GoalReward {
  type: number | null;
  subtype: string | null;
  amount: Value;
}
export interface Contract {
  planner?: Planner;
  mirror?: { name: string; multiplier: number };
  id: string;
  segment: string;
  name: string;
  coop: string | null;
  grade: string;
  at: number | null;
  checkedAt: number | null;
  endsAt: number | null;
  metrics: Metrics;
  goals: number[];
  goalRewards?: GoalReward[];
  members: Member[];
  error: string | null;
}
export interface Snapshot {
  archive?: Archive;
  at: number;
  backupAt: number | null;
  name: string;
  stats: Metrics;
  home: Farm | null;
  farms: Farm[];
  contracts: Contract[];
  notes: string[];
}
export interface Status {
  configured: boolean;
  maskedEid: string | null;
  interval: number;
  paused: boolean;
  collecting: boolean;
  lastAttempt: number | null;
  lastSuccess: number | null;
  nextPoll: number | null;
  error: string | null;
  demo: boolean;
}
export interface Dashboard {
  revision?:string;
  status: Status;
  snapshot: Snapshot | null;
}
export interface HistoryPoint {
  time: number;
  collectedAt: number;
  value: Value;
  segment: string;
  source: Source;
  gap: boolean;
  timeBasis?: 'source' | 'checked';
  origin?: 'backup' | 'coop';
}
export interface HistorySeries {
  entity: string;
  key: string;
  label: string;
  unit: string;
}
export interface HistoryResult {
  series: HistorySeries[];
  points: HistoryPoint[];
}

export interface Hatchery {
  base: number;
  effect: number;
  duration: number;
  siloSeconds: number;
}
export interface Planner {
  slots: number | null;
  next: number | null;
  interval: number;
  inventory: Record<string, number>;
}
export interface Archive {
  runs: {
    name: string;
    accepted: number | null;
    grade: string;
    goals: number | null;
    peak: Value;
    score: number | null;
    change: number | null;
    teamwork: number | null;
  }[];
  season?: { name: string; points: number; target: number | null; reward?: GoalReward };
}
export interface TrendPoint {
  time: number;
  population: number | null;
  delivered: number | null;
  gap: boolean;
  boosted: boolean | null;
}
