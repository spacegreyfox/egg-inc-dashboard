import type { Raw } from './api.ts';
import type { Archive, Planner } from '../shared/types.ts';
import { num, timestamp } from './calculations.ts';

export function archiveOf(contracts: Raw = {}, season?: Raw): Archive {
  const runs = (contracts.archive ?? [])
    .map((run: Raw) => {
      const result = run.evaluation?.status === 3 ? run.evaluation : undefined;
      return {
        name: run.contract?.name || run.contractIdentifier || 'Contract',
        accepted: timestamp(run.timeAccepted),
        grade: ['—', 'C', 'B', 'A', 'AA', 'AAA'][run.grade] ?? '—',
        goals: num(run.numGoalsAchieved),
        peak: run.maxFarmSizeReached ?? null,
        score: num(result?.cxp),
        change: result?.replay ? num(result.cxpChange) : null,
        teamwork: num(result?.teamworkScore),
      };
    })
    .sort((a: Raw, b: Raw) => (b.accepted ?? 0) - (a.accepted ?? 0));
  const output: Archive = { runs };
  const cpi = contracts.lastCpi;
  const progress = season?.id && cpi?.seasonProgress?.find((s: Raw) => s.seasonId === season.id);
  const goals =
    progress?.startingGrade &&
    season?.gradeGoals?.find((g: Raw) => g.grade === progress.startingGrade)?.goals;
  const points = num(progress?.totalCxp);
  if (
    points != null &&
    points >= 0 &&
    goals?.length &&
    goals.every((g: Raw) => num(g.cxp) != null) &&
    (cpi.status == null || cpi.status === 3)
  ) {
    const next = goals.filter((g: Raw) => g.cxp > points).sort((a: Raw, b: Raw) => a.cxp - b.cxp)[0];
    output.season = {
      name: season?.name || 'Season',
      points,
      target: num(next?.cxp),
      reward: next
        ? {
            type: num(next.rewardType),
            subtype: next.rewardSubType ?? null,
            amount: next.rewardAmount ?? null,
          }
        : undefined,
    };
  }
  return output;
}

export function plannerOf(game: Raw, farm: Raw | undefined, definition: Raw): Planner {
  const slots =
    game.permitLevel == null
      ? null
      : Math.min(
          game.permitLevel === 1 ? 5 : 2,
          definition.maxBoosts === 0 && definition.minutesPerToken > 0 ? 5 : (num(definition.maxBoosts) ?? 5),
        );
  const inventory: Record<string, number> = {};
  for (const b of game.boosts ?? [])
    if (/^(tachyon_prism|boost_beacon)_/.test(b.boostId) && Number.isSafeInteger(b.count) && b.count >= 0)
      inventory[b.boostId] = b.count;
  const next = num(farm?.gametimeUntilNextBoostToken);
  return {
    inventory,
    slots,
    next: next != null && next >= 0 ? next : null,
    interval: (num(definition.minutesPerToken) ?? 60) * 60,
  };
}
