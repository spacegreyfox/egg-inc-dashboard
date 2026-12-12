import type { Contract, Value } from '../shared/types.ts';

export interface EstimateContext { now: number; interval: number; paused: boolean; connected: boolean; collectionError?: boolean; lastSuccess?: number | null }
export function freshnessReason(at: number | null, context: EstimateContext, contractError?: string | null): string | null {
  const threshold = Math.max(300000, (Number.isFinite(context.interval) && context.interval > 0 ? context.interval : 60) * 2000);
  return !context.connected ? 'Disconnected' : context.paused ? 'Collection paused' : contractError ? 'Co-op request failed' : context.collectionError ? 'Collection request failed' : at != null && context.now - at > threshold ? 'Reading is stale' : null;
}
export interface MilestoneEstimate {
  goalNumber: number | null; target: number | null; remaining: number | null;
  observedAt: number | null; estimatedAt: number | null;
  state: 'estimate' | 'complete' | 'unavailable' | 'no-rate' | 'awaiting' | 'expired';
  message: string; staleReason: string | null; live: boolean; afterDeadline: boolean;
}
function number(value: Value | undefined): number | null {
  if (value == null || value === '') return null;
  const result = Number(value);
  return Number.isFinite(result) && result >= 0 ? result : null;
}
function time(value: number | null | undefined): number | null {
  return value != null && Number.isFinite(value) && value > 0 && value <= 8.64e15 ? value : null;
}
export function orderedContracts(contracts: Contract[]): Contract[] {
  return [...contracts].sort((a, b) => (time(a.endsAt) ?? Infinity) - (time(b.endsAt) ?? Infinity) || a.name.localeCompare(b.name) || a.segment.localeCompare(b.segment));
}
export function selectedContractRun(contracts: Contract[], selected: string): string {
  return contracts.some(contract => contract.segment === selected) ? selected : orderedContracts(contracts)[0]?.segment ?? '';
}
export function lastContractCheck(contract: Contract, context?: EstimateContext): number | null {
  return time(contract.checkedAt) ?? (!contract.coop ? time(context?.lastSuccess) : null);
}
export function milestoneEstimate(contract: Contract, context: EstimateContext, mode: 'next' | 'final' = 'next'): MilestoneEstimate {
  const goals = contract.goals.map((target, index) => ({ target, number: index + 1 })).filter(goal => Number.isFinite(goal.target) && goal.target > 0);
  const delivered = number(contract.metrics.delivered?.value);
  const goal = mode === 'final' ? goals.at(-1) : delivered == null ? goals[0] : goals.find(goal => goal.target > delivered);
  const fallbackTarget = mode === 'final' ? number(contract.metrics.goal?.value) : null;
  const target = mode === 'final' && fallbackTarget != null && fallbackTarget > 0 ? fallbackTarget : goal?.target ?? null;
  const deliveredAt = time(contract.metrics.delivered?.at), rateAt = time(contract.metrics.rate?.at);
  const observedAt = deliveredAt != null && rateAt != null ? Math.min(deliveredAt, rateAt) : deliveredAt;
  const staleReason = freshnessReason(observedAt, context, contract.error);
  const result: MilestoneEstimate = {
    goalNumber: goal?.number ?? null, target, remaining: delivered != null && target != null ? Math.max(0, target - delivered) : null,
    observedAt, estimatedAt: null, state: 'unavailable', message: 'Milestone goals unavailable', staleReason, live: false, afterDeadline: false,
  };
  if ((mode === 'next' && goals.length && delivered != null && !goal) || (mode === 'final' && target != null && delivered != null && delivered >= target)) {
    return { ...result, remaining: 0, state: 'complete', staleReason: null, message: mode === 'final' ? 'Final goal reached' : 'All goals reached' };
  }
  const deadline = time(contract.endsAt);
  const unavailable = (message: string, state: 'unavailable' | 'no-rate' = 'unavailable'): MilestoneEstimate => ({ ...result, state: deadline != null && deadline <= context.now ? 'expired' : state, message: deadline != null && deadline <= context.now ? 'Contract deadline passed' : message });
  if (target == null) return unavailable(result.message);
  if (delivered == null) return unavailable('Awaiting reported delivered eggs');
  const rate = number(contract.metrics.rate?.value);
  if (rate == null) return unavailable('Awaiting reported delivery rate');
  if (rate === 0) return unavailable('No progress at the reported rate', 'no-rate');
  if (deliveredAt == null || rateAt == null) return unavailable('Observation timestamp unavailable');
  result.observedAt = Math.min(deliveredAt, rateAt);
  // Absolute time is anchored to the delivered reading, never to the render clock.
  result.estimatedAt = deliveredAt + result.remaining! / rate * 1000;
  if (time(result.estimatedAt) == null) return { ...result, estimatedAt: null, message: 'Completion time unavailable' };
  result.afterDeadline = deadline != null && result.estimatedAt > deadline;
  if (deadline != null && deadline <= context.now) return { ...result, state: 'expired', message: 'Contract deadline passed' };
  if (result.estimatedAt <= context.now) return { ...result, state: 'awaiting', message: 'Awaiting updated progress' };
  return { ...result, state: 'estimate', message: result.afterDeadline ? 'After deadline at current rate' : 'At the last reported rate', live: result.staleReason == null };
}

export interface ContractPace {
  state: 'on-track' | 'little-margin' | 'behind' | 'complete' | 'unknown' | 'awaiting' | 'expired';
  label: string; reason: string | null; lastAssessment: string | null;
  observedAt: number | null; currentRate: number | null; requiredRate: number | null;
  marginSeconds: number | null; timeUseRatio: number | null;
}
export function contractPace(contract: Contract, context: EstimateContext): ContractPace {
  const estimate = milestoneEstimate(contract, context, 'final');
  const currentRate = number(contract.metrics.rate?.value), reading = time(contract.metrics.delivered?.at);
  const deadline = time(contract.endsAt);
  const available = deadline != null && reading != null ? (deadline - reading) / 1000 : null;
  const result: ContractPace = { state: 'unknown', label: 'Pace unknown', reason: null, lastAssessment: null,
    observedAt: estimate.observedAt, currentRate, requiredRate: null, marginSeconds: null, timeUseRatio: null };
  if (estimate.state === 'complete') return { ...result, state: 'complete', label: 'All goals reached' };
  if (available != null && available > 0 && estimate.remaining != null) result.requiredRate = estimate.remaining / available;
  if (deadline != null && estimate.estimatedAt != null) result.marginSeconds = (deadline - estimate.estimatedAt) / 1000;
  if (available != null && available > 0 && reading != null && time(contract.metrics.rate?.at) != null && estimate.remaining != null && currentRate != null) {
    result.timeUseRatio = currentRate > 0 ? (estimate.remaining / currentRate) / available : null;
    if (currentRate === 0 && estimate.remaining > 0 || result.timeUseRatio != null && result.timeUseRatio > 1) {
      result.state = 'behind'; result.label = 'Behind pace';
    } else if (result.timeUseRatio != null && result.timeUseRatio >= .9) {
      result.state = 'little-margin'; result.label = 'Little margin';
    } else if (result.timeUseRatio != null) { result.state = 'on-track'; result.label = 'On track to finish'; }
  }
  if (deadline != null && deadline <= context.now) return { ...result, state: 'expired', label: 'Deadline passed' };
  const lastAssessment = result.state !== 'unknown' ? result.label : null;
  if (estimate.state === 'awaiting') return { ...result, state: 'awaiting', label: 'Awaiting updated progress', reason: estimate.staleReason, lastAssessment };
  if (estimate.staleReason) return { ...result, state: 'unknown', label: 'Pace unknown', reason: estimate.staleReason, lastAssessment };
  if (result.state === 'unknown') result.reason = deadline == null ? 'Contract deadline unavailable' : available == null ? 'Observation timestamp unavailable' : estimate.message;
  return result;
}
