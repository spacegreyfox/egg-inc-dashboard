import type { Snapshot } from '../shared/types.ts';
import type { Store } from './store.ts';
import { proto, type Raw } from './api.ts';
import { collectItems, catalog } from './catalog.ts';
import { eggName, timestamp } from './calculations.ts';
import { createHash, randomUUID } from 'node:crypto';
import type { Flight, Run, Tier, Section, RunChart } from '../shared/library.ts';
import reference from '../vendor/archive-data.json';

const hash = (...fields: unknown[]) =>
  createHash('sha256').update(JSON.stringify(fields)).digest('hex').slice(0, 24);
const ships = [
  'Chicken One',
  'Chicken Nine',
  'Chicken Heavy',
  'BCR',
  'Quintillion Chicken',
  'Cornish-Hen Corvette',
  'Galeggtica',
  'Defihent',
  'Voyegger',
  'Henerprise',
  'Atreggies Henliner',
];
const limits = Object.fromEntries(
  Object.entries(reference.levels).map(([name, deltas]) => {
    let sum = 0;
    return [ships[proto.lookupEnum('ei.MissionInfo.Spaceship').values[name]], deltas.map((n) => (sum += n))];
  }),
);
const phases: Record<number, string> = {
  0: 'Fueling',
  5: 'Ready',
  10: 'Exploring',
  15: 'Returned',
  16: 'Analyzing',
  20: 'Complete',
  25: 'Archived',
  30: 'Aborted',
};
const title = (v?: string) =>
  v
    ?.toLowerCase()
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
function rows<T>(store: Store, kind: string): T[] {
  return store.db
    .prepare('SELECT payload FROM records WHERE kind=?')
    .all(kind)
    .map((r) => JSON.parse(String(r.payload)));
}
type SavedRun = Run & { segment?: string; archived: boolean; farmSegment?: string };
export function ingest(store: Store, backup: Raw, at: number, snapshot=store.get<Snapshot>('latest')) {
  const source = timestamp(backup.approxTime);
  if (!source || source < (store.get<number>('librarySource') ?? 0)) return;
  const db = backup.artifactsDb ?? {};
  const write = store.db.prepare(
    'INSERT INTO records VALUES (?,?,?) ON CONFLICT(kind,id) DO UPDATE SET payload=excluded.payload WHERE payload<>excluded.payload',
  );
  const read = store.db.prepare('SELECT payload FROM records WHERE kind=? AND id=?');
  let changed = false;
  function put(kind: string, id: string, data: unknown) {
    if (write.run(kind, id, JSON.stringify(data)).changes) changed = true;
  }
  function get(kind: string, id: string) {
    return JSON.parse(String(read.get(kind, id)?.payload ?? '{}'));
  }
  for (const [kind, inventory] of [
    ['items', db],
    ['virtue', db.virtueAfxDb],
  ] as const) {
    if (!inventory || (!inventory.inventoryItems && !inventory.artifactStatus)) {
      if (store.get(kind + 'Complete')) {
        store.set(kind + 'Complete', false);
        changed = true;
      }
      continue;
    }
    const { items, complete } = collectItems(inventory, rows<Tier>(store, kind), at);
    for (const item of items) put(kind, item.id, item);
    if (store.get(kind + 'Complete') !== complete) {
      store.set(kind + 'Complete', complete);
      changed = true;
    }
  }
  const flightList: Raw[] = [...(db.missionInfos ?? []), ...(db.missionArchive ?? [])];
  const current = new Set<string>();
  for (const m of flightList) {
    const start = timestamp(m.startTimeDerived) ?? undefined;
    const id = m.identifier
      ? hash(m.identifier)
      : hash(m.ship, start, m.durationType, m.type, m.targetArtifact, m.level);
    const old = get('flight', id);
    if (old.status === 'Archived' && m.status !== 25) continue;
    const active = [0, 5, 10, 15, 16].includes(m.status);
    if (active) current.add(id);
    const flight: Flight = {
      id,
      ship: ships[m.ship] ?? 'Unknown ship',
      mode: ['Short', 'Standard', 'Extended', 'Tutorial'][m.durationType] ?? 'Unknown',
      status: phases[m.status] ?? 'Unknown',
      active,
      aborted: m.status === 30,
      virtue: m.type === 1,
      uncertain: !m.identifier,
      start,
      duration: m.durationSeconds,
      level: m.level,
      capacity: m.capacity,
      end:
        start && m.durationSeconds > 0
          ? start + m.durationSeconds * 1000
          : m.secondsRemaining > 0
            ? source + m.secondsRemaining * 1000
            : undefined,
      target: title(proto.lookupEnum('ei.ArtifactSpec.Name').valuesById[m.targetArtifact]),
      fuel: (m.fuel ?? [])
        .map((f: Raw) => eggName(f.egg) + ' · ' + (f.amount?.toLocaleString() ?? '—'))
        .join(', '),
    };
    put('flight', id, { ...old, ...JSON.parse(JSON.stringify(flight)) });
  }
  if (db.missionInfos || db.missionArchive)
    for (const f of rows<Flight>(store, 'flight'))
      if (f.active && !current.has(f.id))
        put('flight', f.id, { ...f, active: false, status: 'Last seen · ' + f.status });
  const fuel = db.fuelingMission;
  const fuelText = fuel
    ? (ships[fuel.ship] ?? 'Ship') +
      ' · ' +
      (phases[fuel.status] ?? 'Fueling') +
      ' · ' +
      (fuel.fuel ?? [])
        .map((f: Raw) => eggName(f.egg) + ' ' + (f.amount?.toLocaleString() ?? '—'))
        .join(' / ')
    : '';
  if (fuelText !== store.get('fuel')) {
    store.set('fuel', fuelText);
    changed = true;
  }
  for (const archived of [false, true]) {
    const list = archived ? backup.contracts?.archive : backup.contracts?.contracts;
    for (const r of list ?? []) {
      const contract = r.contract?.identifier ?? r.contractIdentifier;
      if (!contract) continue;
      const accepted = timestamp(r.timeAccepted) ?? undefined;
      const id = accepted
        ? hash(contract, accepted)
        : hash(contract, r.coopIdentifier, r.grade, r.pointsReplay, r.numGoalsAchieved);
      const old = get('run', id) as Partial<SavedRun>;
      const evaluation = r.evaluation?.status === 3 ? r.evaluation : undefined;
      const goals = r.contract?.gradeSpecs?.find((s: Raw) => s.grade === r.grade)?.goals ?? r.contract?.goals;
      const sameGrade = r.grade == null || old.grade === ['—', 'C', 'B', 'A', 'AA', 'AAA'][r.grade];
      const live = !archived && accepted ? snapshot?.contracts.find(c=>c.id===contract && c.segment==='contract:'+contract+':'+r.timeAccepted+':'+(r.coopIdentifier||'solo')) : undefined;
      const total = goals?.length || live?.goals.length || (sameGrade ? old.total : undefined);
      const count = r.numGoalsAchieved ?? old.goals;
      const cancelled = r.cancelled ?? old.cancelled;
      const grade = ['—', 'C', 'B', 'A', 'AA', 'AAA'][r.grade] ?? old.grade ?? '—';

      const segment =
        'contract:' + contract + ':' + (r.timeAccepted ?? '?') + ':' + (r.coopIdentifier || 'solo');
      const last = accepted && !old.won
        ? store.db
            .prepare('SELECT payload FROM samples WHERE entity=? AND segment=? ORDER BY id DESC LIMIT 1')
            .get('contract:' + contract, segment)
        : undefined;
      const metrics = last ? JSON.parse(String(last.payload)) : {};
      const met =
        metrics.goal?.value > 0 &&
        metrics.delivered?.value != null &&
        Number(metrics.delivered.value) >= Number(metrics.goal.value);
      const won =
        !accepted || cancelled
          ? undefined
          : met || old.won === true
            ? true
            : total && count != null && count >= total
              ? true
              : archived && total && count != null && r.coopContributionFinalized === true
                ? false
                : undefined;
      const run: SavedRun = {
        ...old,
        id,
        contract,
        accepted,
        name: r.contract?.name ?? live?.name ?? old.name ?? title(contract)!,
        grade,
        archived: archived || !!old.archived || !!cancelled || !!r.coopContributionFinalized,
        goals: count,
        total,
        peak: r.maxFarmSizeReached ?? old.peak,
        eggs: r.coopLastUploadedContribution ?? old.eggs,
        boosts: r.boostsUsed ?? old.boosts,
        replay: r.pointsReplay ?? old.replay,
        cancelled,
        won,
        score: evaluation?.cxp ?? old.score,
        team: evaluation?.teamworkScore ?? old.team,
        change: evaluation?.replay ? evaluation.cxpChange : old.change,
        segment: accepted ? (last ? segment : (old.segment ?? segment)) : undefined,
        farmSegment: accepted ? 'farm:' + contract + ':' + r.timeAccepted : undefined,
      };
      put('run', id, run);
    }
  }
  if (changed || !store.get('libraryRevision')) store.set('libraryRevision', randomUUID());
  store.set('librarySource', source);
}
export function library(store: Store, section: Section) {
  if (section === 'collection') {
    const items = rows<Tier>(store, 'items');
    return {
      items: items.length ? items : catalog,
      virtue: rows<Tier>(store, 'virtue'),
      visited: store.get('visited') ?? 0,
      complete: !!store.get('itemsComplete'),
      virtueComplete: !!store.get('virtueComplete'),
    };
  }
  if (section === 'space')
    return { flights: rows<Flight>(store, 'flight'), fuel: store.get('fuel') ?? '', limits };
  const segments = new Set(
    store.db
      .prepare("SELECT DISTINCT segment FROM samples WHERE entity LIKE 'farm:%' OR entity LIKE 'contract:%'")
      .all()
      .map((r) => r.segment),
  );
  return {
    runs: rows<SavedRun>(store, 'run')
      .filter((r) => r.archived)
      .map(({ segment, farmSegment, archived, ...r }) => ({
        ...r,
        tracked: !!((segment && segments.has(segment)) || (farmSegment && segments.has(farmSegment))),
      }))
      .sort((a, b) => (b.accepted ?? 0) - (a.accepted ?? 0)),
  };
}
export function runChart(store: Store, id: string): RunChart {
  const row = store.db.prepare("SELECT payload FROM records WHERE kind='run' AND id=?").get(id);
  if (!row) return { population: [], delivered: [] };
  const r = JSON.parse(String(row.payload)) as SavedRun;
  function series(prefix: string, key: string, segment?: string) {
    return segment
      ? store.history(prefix + r.contract, key, 0, Date.now()).points.filter((p) => p.segment === segment)
      : [];
  }
  return {
    population: series('farm:', 'population', r.farmSegment),
    delivered: series('contract:', 'delivered', r.segment),
  };
}
