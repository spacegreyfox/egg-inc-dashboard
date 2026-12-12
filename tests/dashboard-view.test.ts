import assert from 'node:assert/strict';
import test from 'node:test';
import type { HistoryPoint, Metric } from '../shared/types.ts';
import { changeAcross, deliveredLabel, statGroups } from '../src/dashboard-view.ts';

const reading = (value: HistoryPoint['value'], time = 1): HistoryPoint => ({
  time,
  collectedAt: time,
  segment: 'home:1',
  source: 'reported',
  value,
  gap: false,
});
test('growth uses observed endpoints and preserves precise whole counters', () => {
  assert.equal(changeAcross([{ ...reading(1), gap: true }, reading(4, 2)]), 3);
  assert.equal(changeAcross([reading('9999999999999999'), reading('10000000000000001', 2)]), '2');
  assert.equal(changeAcross([reading(0), reading(0, 2)]), 0);
});
test('no implied growth over missing data, prestiges, and collection gaps', () => {
  for (const points of [
    [],
    [reading(1)],
    [reading(1), reading(null, 2), reading(5, 3)],
    [reading(1), { ...reading(8, 2), gap: true }],
    [reading(1), { ...reading(4, 2), segment: 'other' }],
  ])
    assert.equal(changeAcross(points), null);
});
test('progress keeps rounding separate from goal completion', () => {
  assert.equal(deliveredLabel(99.999), '>99.9%');
  assert.equal(deliveredLabel(100), '100%');
  assert.equal(deliveredLabel(0), '0%');
  assert.equal(deliveredLabel(null), 'Unavailable');
});
test('all saved stats stay visible including unfamiliar keys', () => {
  const metric: Metric = { label: 'Example', unit: 'eggs', value: null, at: null, source: 'reported' };
  const groups = statGroups({
    soulEggs: metric,
    goldSpent: metric,
    drones: metric,
    eggTotal15: metric,
    newKey: metric,
  });
  assert.deepEqual(
    groups.map((g) => g.title),
    ['Progression', 'Currencies', 'Egg production', 'Activity', 'Other'],
  );
  assert.deepEqual(
    groups.flatMap((g) => g.keys),
    ['soulEggs', 'goldSpent', 'eggTotal15', 'drones', 'newKey'],
  );
});
