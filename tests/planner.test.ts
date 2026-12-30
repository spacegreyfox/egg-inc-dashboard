import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  availability,
  catalog,
  inputs,
  observedGrowth,
  recommend,
  simulate,
  type Model,
} from '../src/planner.ts';
import { archiveOf, plannerOf } from '../server/insights.ts';
import { makeDemoBackup, makeDemoCoop } from '../server/demo.ts';
import { normalize, contractIdentity } from '../server/normalize.ts';
import { Store } from '../server/store.ts';

const at = 1800000000000,
  ctx = { now: at, interval: 60, connected: true, paused: false };
function model(): Model {
  return {
    at,
    goal: 50000,
    seconds: 120,
    rate: 100,
    delivered: 0,
    partners: [],
    player: {
      slots: 2,
      next: 30,
      interval: 60,
      inventory: { tachyon_prism_blue: 1, tachyon_prism_orange: 1 },
      tokens: 6,
      limit: 1000,
      rate: 50,
      base: 1,
      lay: 1,
      silo: 500,
      duration: 1,
      effect: 1,
      siloSeconds: 500,
      active: [],
      shipping: false,
      full: false,
    },
  };
}
function fixture() {
  const b = makeDemoBackup(at),
    local = b.contracts.contracts[0],
    { segment, id } = contractIdentity(local);
  const raw = makeDemoCoop(id, at);
  const read = () =>
    normalize(b, new Map([[segment, { raw, checkedAt: at }]]), new Map(), {}, local.coopUserId, at);
  return { b, raw, read };
}
test('fixed rate example and exact deadline', () => {
  const m = { ...model(), player: undefined, seconds: 18000, rate: 5 / 3600, delivered: 70, goal: 100 };
  assert.deepEqual(simulate(m), { total: 95, margin: -5, finish: null });
  m.goal = 95;
  assert.equal(simulate(m).finish, m.seconds);
});
test('delivery curve stops growth at shipping or habitat capacity and drops personal rate at silo expiry', () => {
  const m = model(),
    p = m.player!;
  p.limit = 10;
  assert.equal(simulate(m).total, 12000 + 50 + 1100);
  p.silo = 10;
  assert.equal(simulate(m).total, 1000 + 50 + 5500);
  p.limit = 0;
  assert.equal(simulate(m, false, [catalog[3]]).total, 6500);
});
test('existing boost expires and a beacon amplifies an active prism only', () => {
  const m = model();
  m.player!.active = [{ name: catalog[0][0], boost: catalog[0], end: 10 }];
  m.seconds = 20;
  assert.equal(simulate(m).total, 2000 + 500 + 1050);
  assert.equal(simulate(m, false, [catalog[5]]).total, 2000 + 1000 + 2050);
});
test('growth rejects collection gaps, stale samples, resets, jumps and active boosts', () => {
  const points = [0, 1, 2, 3].map((i) => ({
    time: at - (3 - i) * 60000,
    population: 60 * i,
    delivered: i,
    gap: false,
    boosted: false,
  }));
  assert.equal(observedGrowth(points, at), 1);
  assert.equal(observedGrowth(points, at + 400000), 0);
  for (const override of [
    { gap: true },
    { boosted: true },
    { population: 400 },
    { population: 0 },
    { delivered: 0 },
  ]) {
    assert.equal(observedGrowth([...points.slice(0, 3), { ...points[3], ...override }], at), 0);
  }
});
test('recommendations compare all strategies and merge ties without mutating inventory', () => {
  const m = model(),
    before = structuredClone(m);
  const r = recommend(m);
  assert.equal(r.winners[0].cost, 50);
  assert.equal(r.winners[0].tokens, 0);
  assert.equal(r.winners.flatMap((w) => w.labels).length, 3);
  assert.deepEqual(m, before);
  m.goal = 1000000;
  assert.equal(recommend(m).winners.length, 0);
  m.goal = 1;
  assert.equal(recommend(m).winners.length, 0);
});
test('conservative backup gives an achievable latest start when only expected wins', () => {
  const m = model();
  m.partners.push({ name: 'Farmer', slope: 8, limit: 1000, until: 500 });
  const r = recommend(m);
  assert.equal(r.standard.finish, null);
  assert.ok(r.expected.finish);
  assert.ok(r.latest != null);
  assert.ok(simulate(m, false, r.winners[0].items, r.latest).finish);
  assert.equal(simulate(m, false, r.winners[0].items, r.latest + 60).finish, null);
});
test('cannot recommend missing boosts, insufficient slots or tokens arriving after deadline', () => {
  const m = model();
  m.player!.tokens = 0;
  assert.equal(availability(m, [catalog[3]]).start, 210);
  assert.equal(availability(m, [catalog[3]]).ready, false);
  assert.equal(availability(m, [catalog[0], catalog[0]]).missing, true);
  m.player!.slots = 0;
  assert.equal(recommend(m).winners.length, 0);
  assert.equal(plannerOf({ permitLevel: 1 }, undefined, { maxBoosts: 0, minutesPerToken: 30 }).slots, 5);
});
test('archive separates replays, incomplete evaluations and unmatched seasons', () => {
  const contracts = {
    archive: [
      { contractIdentifier: 'A', evaluation: { status: 2, cxp: 4 } },
      { contractIdentifier: 'A', evaluation: { status: 3, cxp: 6, cxpChange: 2, replay: true } },
    ],
    lastCpi: { seasonProgress: [{ seasonId: 'A', startingGrade: 4, totalCxp: 10 }] },
  };
  const season = { id: 'A', gradeGoals: [{ grade: 4, goals: [{ cxp: 10 }, { cxp: 20 }] }] };
  const a = archiveOf(contracts, season);
  assert.equal(a.runs[0].score, null);
  assert.equal(a.runs[1].change, 2);
  assert.equal(a.season?.target, 20);
  assert.equal(archiveOf(contracts, { ...season, id: 'B' }).season, undefined);
  contracts.lastCpi.seasonProgress[0].startingGrade = 3;
  assert.equal(archiveOf(contracts, season).season, undefined);
});
test('mirror is independent of delivery, offsets remain estimates and buff percentages use latest report', () => {
  const { raw, read } = fixture();
  const c = read().contracts[0];
  assert.ok(c.mirror!.multiplier > 1);
  raw.contributors[0].farmInfo.timestamp = -30;
  for (const m of raw.contributors) m.soulPower = 10;
  const next = read().contracts[0];
  assert.equal(next.mirror?.multiplier, 1);
  assert.equal(next.metrics.rate.value, c.metrics.rate.value);
  assert.equal(next.members[0].estimatedAt, at - 30000);
  assert.equal(next.members[0].metrics.population.at, null);
  assert.equal(Math.round(Number(next.members[0].metrics.teamLaying.value)), 8);
  delete raw.contributors[1].soulPower;
  assert.equal(read().contracts[0].mirror, undefined);
});
test('paused, disconnected, failed, stale and expired runs withhold advice', () => {
  const snap = fixture().read(),
    c = snap.contracts[0],
    f = snap.farms[1];
  assert.ok(inputs(c, f, ctx).player);
  for (const state of [
    { paused: true },
    { connected: false },
    { collectionError: true },
    { now: at + 360000 },
  ])
    assert.ok(inputs(c, f, { ...ctx, ...state }).error);
  assert.ok(inputs({ ...c, error: 'failed' }, f, ctx).error);
  assert.ok(inputs({ ...c, endsAt: at }, f, ctx).error);
  assert.ok(inputs(c, { ...f, at: at - 600000 }, ctx).stale);
});
test('recent readings never cross run boundaries', () => {
  const snap = fixture().read(),
    c = snap.contracts[0],
    store = new Store(':memory:');
  try {
    store.save(snap, 60);
    assert.equal(c.members[0].trend?.length, 1);
    c.segment += ':replay';
    store.trends(snap);
    assert.equal(c.members[0].trend?.length, 0);
  } finally {
    store.close();
  }
});
test('expected incremental production ends at the verified growth horizon', () => {
  const m = {
    ...model(),
    player: undefined,
    partners: [{ name: 'Teammate', slope: 1, limit: 5, until: 10 }],
  };
  assert.equal(simulate(m, true).total, 12037.5);
  assert.equal(simulate(m, false).total, 12000);
});
