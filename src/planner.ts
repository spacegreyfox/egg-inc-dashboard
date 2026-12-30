import type { Contract, Farm, Member, Metrics, TrendPoint } from '../shared/types.ts';
import { freshnessReason, type EstimateContext } from './contract-progress.ts';

// Standard single-item prices and tokens from Revealed Gaming's Hatchery.
// Durations cross-checked with wasmegg-carpet/lib/farm/boosts.ts.
export const catalog = [
  ['tachyon_prism_blue', 'Tachyon', 10, 30, 0, 50],
  ['tachyon_prism_blue_big', 'Large Tachyon', 10, 240, 0, 500],
  ['tachyon_prism_purple_big', 'Epic Tachyon', 100, 120, 2, 5000],
  ['tachyon_prism_orange', 'Legendary Tachyon', 1000, 10, 4, 12000],
  ['tachyon_prism_orange_big', 'Supreme Tachyon', 1000, 60, 4, 25000],
  ['boost_beacon_blue', 'Boost Beacon', 2, 30, 1, 1000],
  ['boost_beacon_blue_big', 'Large Beacon', 5, 60, 3, 15000],
  ['boost_beacon_purple', 'Epic Beacon', 10, 10, 4, 8000],
  ['boost_beacon_orange', 'Legendary Beacon', 50, 10, 8, 50000],
] as const;
export type Boost = (typeof catalog)[number];
const value = (m: Metrics, key: string) => {
  const n = m[key]?.value;
  return n == null || n === '' || !Number.isFinite(+n) || +n < 0 ? null : +n;
};

export function observedGrowth(history: TrendPoint[], at: number) {
  const recent = history.slice(-4);
  if (
    recent.length < 4 ||
    at - recent.at(-1)!.time > 300000 ||
    recent.at(-1)!.time > at ||
    recent.some((p) => p.population == null || p.boosted !== false)
  )
    return 0;
  const slopes: number[] = [];
  for (let i = 1; i < recent.length; i++) {
    const a = recent[i - 1],
      b = recent[i],
      seconds = (b.time - a.time) / 1000;
    if (
      b.gap ||
      seconds <= 0 ||
      seconds > 600 ||
      (a.delivered != null && b.delivered != null && b.delivered < a.delivered)
    )
      return 0;
    slopes.push((b.population! - a.population!) / seconds);
  }
  const low = Math.min(...slopes);
  return low > 0 && Math.max(...slopes) <= low * 1.25 ? low : 0;
}
function headroom(m: Member) {
  const pop = value(m.metrics, 'population'),
    cap = value(m.metrics, 'capacity'),
    ship = value(m.metrics, 'shipping'),
    rate = value(m.metrics, 'rate'),
    lay = value(m.metrics, 'layingPerChicken');
  if (pop == null || cap == null || ship == null || rate == null || lay == null) return;
  return {
    limit: Math.max(0, Math.min(ship - rate, (cap - pop) * lay)),
    lay,
    rate,
    full: pop >= cap,
    shipping: ship <= rate,
  };
}

export function inputs(c: Contract, farm: Farm | undefined, ctx: EstimateContext) {
  const at = c.metrics.delivered?.at,
    goal = value(c.metrics, 'goal'),
    delivered = value(c.metrics, 'delivered'),
    rate = value(c.metrics, 'rate');
  const reason = freshnessReason(at, ctx, c.error);
  if (reason) return { error: reason };
  if (goal == null || delivered == null || !at || !c.endsAt)
    return { error: 'Waiting for a goal, delivery reading and deadline.' };
  if (delivered >= goal) return { error: 'All goals reached.' };
  if (ctx.now >= c.endsAt) return { error: 'Deadline passed.' };
  if (rate == null || c.members.some((m) => value(m.metrics, 'rate') == null))
    return { error: 'Waiting for reported co-op rates.' };
  if (rate > 0 && at + ((goal - delivered) / rate) * 1000 <= ctx.now)
    return { error: 'Awaiting updated progress.' };
  const me = c.members.find((m) => m.me),
    own = me && headroom(me);
  const partners = c.members
    .filter((m) => !m.me)
    .map((m) => {
      const room = headroom(m),
        growth = observedGrowth(m.trend ?? [], at);
      const slope = room && room.limit && m.growthSeconds ? growth * room.lay : 0;
      return {
        name: m.name,
        slope,
        limit: slope ? Math.min(room!.limit, slope * m.growthSeconds!) : 0,
        until: m.growthSeconds,
      };
    });
  const base = { at, goal, delivered, rate, seconds: (c.endsAt - at) / 1000, partners };
  const h = farm?.hatchery;
  if (!own || !h || !farm?.at || !me || !c.planner)
    return {
      base,
      issue: 'Growth planning needs a fresh farm backup, verified hatchery, capacity and shipping data.',
    };
  const active = farm.boosts
    .map((b) => ({
      boost: catalog.find((item) => item[0] === b.name),
      end: ((b.until ?? at) - at) / 1000,
      name: b.name,
    }))
    .filter((b) => b.end > 0);
  if (
    active.some(
      (b) =>
        !b.boost &&
        !/^(jimbos_|earning_|soul_|mirror_|bulb_|subsidy_|blank_check|money_printer)/.test(b.name),
    )
  )
    return { base, issue: 'An active boost has an unsupported effect or duration.' };
  const silo = h.siloSeconds + (farm.at - at) / 1000;
  if (silo <= 0) return { base, issue: 'Waiting for a fresh silo reading.' };
  const stale =
    farm.at > ctx.now + 60000 ||
    !!freshnessReason(farm.at, ctx) ||
    Math.abs(farm.at - at) > Math.max(300000, ctx.interval * 2000);
  return {
    base,
    stale,
    player: {
      ...own,
      ...h,
      ...c.planner,
      silo,
      active,
      tokens: value(me.metrics, 'tokens'),
      next: c.planner.next == null ? null : c.planner.next + (farm.at - at) / 1000,
    },
  };
}
type Input = ReturnType<typeof inputs>;
export type Model = NonNullable<Input['base']> & { player?: Input['player'] };

// Integrate each piece of the delivery curve exactly. Rates are eggs per second.
// Only the added production is layered onto the reported team rate.
export function simulate(model: Model, expected = false, items: Boost[] = [], start = 0) {
  const { player: p, seconds, goal, rate, delivered } = model;
  const events = new Map<number, number>();
  const drops = new Map<number, number>();
  const slopeChange = (time: number, change: number) => events.set(time, (events.get(time) ?? 0) + change);
  if (expected)
    for (const partner of model.partners)
      if (partner.slope > 0) {
        slopeChange(0, partner.slope);
        slopeChange(partner.limit / partner.slope, -partner.slope);
        if (partner.until) {
          slopeChange(partner.until, 0);
          drops.set(partner.until, (drops.get(partner.until) ?? 0) + partner.limit);
        }
      }
  let stop = Infinity,
    lost = 0;
  if (p) {
    stop = p.silo;
    const active = [
      ...p.active.map((b) => ({ ...b, begin: 0 })),
      ...items.map((boost) => ({ boost, begin: start, end: start + boost[3] * 60 * p.duration })),
    ];
    const cuts = [...new Set([0, start, ...active.map((i) => i.end), stop])]
      .filter((t) => t >= 0 && t <= stop)
      .sort((a, b) => a - b);
    let remaining = p.limit;
    for (let i = 1; i < cuts.length && remaining > 0; i++) {
      const t = cuts[i - 1];
      let prisms = 0,
        beacons = 0;
      for (const { boost, begin, end } of active)
        if (boost && begin <= t && t < end) {
          if (boost[0].startsWith('tachyon')) prisms += boost[2];
          else beacons += boost[2];
        }
      const slope = p.base * p.lay * (prisms ? prisms * (beacons || 1) * p.effect : 1);
      if (slope <= 0) continue;
      const dt = Math.min(cuts[i] - t, remaining / slope);
      slopeChange(t, slope);
      slopeChange(t + dt, -slope);
      remaining = Math.max(0, remaining - dt * slope);
    }
    lost = p.rate + p.limit - remaining;
    slopeChange(stop, 0);
  }
  slopeChange(seconds, 0);
  let total = delivered,
    finish: number | null = delivered >= goal ? 0 : null,
    last = 0,
    current = rate,
    slope = 0;
  for (const t of [...events.keys()].sort((a, b) => a - b)) {
    if (t > seconds) break;
    const dt = t - last,
      delta = dt * (current + (slope * dt) / 2);
    if (finish == null && total + delta >= goal && delta > 0) {
      const needed = goal - total;
      finish = last + (2 * needed) / (current + Math.sqrt(Math.max(0, current ** 2 + 2 * slope * needed)));
    }
    total += delta;
    current = Math.max(0, current + slope * dt - (t === stop ? lost : 0) - (drops.get(t) ?? 0));
    slope = Math.max(0, slope + events.get(t)!);
    last = t;
  }
  return { total, margin: total - goal, finish };
}

export function availability(m: Model, items: Boost[], delay = 0) {
  const p = m.player!,
    tokens = items.reduce((s, b) => s + b[4], 0),
    cost = items.reduce((s, b) => s + b[5], 0);
  const missing = items.some((b) => items.filter((x) => x === b).length > (p.inventory[b[0]] ?? 0));
  const shortage = Math.max(0, tokens - (p.tokens ?? 0));
  const wait =
    shortage === 0
      ? 0
      : p.tokens == null || p.next == null || p.next < 0 || p.interval <= 0
        ? Infinity
        : p.next + (shortage - 1) * p.interval;
  const free = (p.slots ?? 0) - items.length;
  const ends = p.active.map((b) => b.end).sort((a, b) => b - a);
  const start = Math.max(delay, wait, free < 0 ? Infinity : (ends[free] ?? 0));
  return { items, cost, tokens, missing, start, shortage, ready: start < Math.min(m.seconds, p.silo) };
}
export function recommend(m: Model, delay = 0) {
  const p = m.player,
    standard = simulate(m),
    expected = simulate(m, true);
  const choices: ReturnType<typeof evaluate>[] = [];
  function evaluate(a: ReturnType<typeof availability>) {
    return { ...a, result: simulate(m, false, a.items, a.start), labels: [] as string[] };
  }
  if (p && p.limit > 0 && p.base > 0 && p.slots && standard.finish == null) {
    const visit = (items: Boost[], index: number) => {
      if (items.length >= Math.min(5, p.slots!)) return;
      for (let i = index; i < catalog.length; i++) {
        const b = catalog[i];
        if ((p.inventory[b[0]] ?? 0) <= items.filter((v) => v === b).length) continue;
        const next = [...items, b],
          a = availability(m, next, delay);
        if (!a.ready) continue;
        const tested = evaluate(a);
        if (tested.result.finish != null && tested.result.finish > a.start) choices.push(tested);
        visit(next, i);
      }
    };
    visit([], 0);
  }
  const winners = new Set<(typeof choices)[number]>();
  for (const label of ['Lowest GE', 'Fewest tokens', 'Fastest finish']) {
    const score = (a: (typeof choices)[number]) =>
      label === 'Lowest GE' ? a.cost : label === 'Fewest tokens' ? a.tokens : a.result.finish!;
    const best = choices.sort(
      (a, b) => score(a) - score(b) || a.cost - b.cost || a.result.finish! - b.result.finish!,
    )[0];
    if (best) {
      best.labels.push(label);
      winners.add(best);
    }
  }
  const backup = [...winners][0];
  let latest: number | null = null;
  if (backup && expected.finish != null) {
    latest = backup.start;
    for (let t = Math.floor(Math.min(m.seconds, p!.silo) / 60) * 60; t > backup.start; t -= 60) {
      if (simulate(m, false, backup.items, t).finish != null) {
        latest = t;
        break;
      }
    }
  }
  return { standard, expected, winners: [...winners], latest };
}
