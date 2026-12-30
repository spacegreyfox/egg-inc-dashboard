import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, existsSync, copyFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Store } from '../server/store.ts';
import { ingest, library } from '../server/library.ts';
import { catalog, collectItems } from '../server/catalog.ts';
import { rates, type Library } from '../shared/library.ts';
import { makeDemoBackup } from '../server/demo.ts';
const at = 1800000000000;
test('upgrade rollback, recovery copy and replay preserve prior samples, settings and baseline', () => {
  const dir = mkdtempSync(join(tmpdir(), 'farm-upgrade-')),
    path = join(dir, 'v1.sqlite');
  try {
    const old = new Store(path);
    old.raw('backup', makeDemoBackup(at));
    old.set('account', { interval: 120 });
    old.db.exec("PRAGMA user_version=1; INSERT INTO samples VALUES(1,'farm','run',100,90,'a','{}',1)");
    old.close();
    // A conflicting table forces the upgrade to roll back before commit.
    assert.throws(() => new Store(path), /already exists/);
    const restore = join(dir, 'restore.sqlite');
    copyFileSync(path + '.recovery', restore);
    const disk = new DatabaseSync(restore);
    assert.equal(disk.prepare('pragma user_version').get()?.user_version, 1);
    disk.exec('DROP TABLE records');
    disk.close();
    for (let n = 0; n < 2; n++) {
      const db = new Store(restore);
      assert.equal(db.config()?.interval, 120);
      assert.equal(db.db.prepare('SELECT gap FROM samples WHERE observed=90').get()?.gap, 1);
      assert.equal(db.db.prepare("SELECT count(*) n FROM records WHERE kind='flight'").get()?.n, 17);
      assert.equal(existsSync(restore + '.recovery'), false);
      db.close();
    }
    const future = new DatabaseSync(restore);
    future.exec('pragma user_version=8');
    future.close();
    assert.throws(() => new Store(restore), /newer version/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test('catalog supports only valid rarities, all recipes resolve and all images exist', () => {
  assert.equal(catalog.length, 133);
  assert.equal(catalog.filter((t) => t.group === 'Artifacts').flatMap((t) => t.variants).length, 171);
  assert.equal(catalog.filter((t) => t.materials).length, 99);
  for (const t of catalog) {
    assert.ok(existsSync(join('public', t.image)));
    for (const mat of t.materials ?? []) assert.ok(catalog.find((x) => x.id === mat.id));
  }
});
test('inventory baseline, identical equipped sets, socketed stones, consumption and reacquisition', () => {
  const db = makeDemoBackup(at).artifactsDb;
  db.activeArtifactSets.push(db.activeArtifactSets[0]);
  const one = collectItems(db, [], at);
  assert.ok(one.complete);
  assert.equal(one.items.flatMap((t) => t.variants).filter((v) => v.equipped).length, 2);
  assert.equal(one.items.flatMap((t) => t.variants).filter((v) => v.socketed).length, 1);
  const held = one.items.find((t) => t.variants.some((v) => v.loose === 4))!;
  assert.equal(held.baseline, true);
  const partial = collectItems({}, one.items, at + 1);
  assert.equal(partial.complete, false);
  assert.equal(partial.items.find((t) => t.id === held.id)?.variants[0].loose, 4);
  const gone = collectItems({ inventoryItems: [] }, one.items, at + 2);
  const missing = gone.items.find((t) => t.id === held.id)!.variants[0];
  assert.equal(missing.loose, 0);
  assert.equal(missing.first, at);
  const again = collectItems(db, gone.items, at + 3);
  assert.equal(again.items.find((t) => t.id === held.id)?.variants[0].first, at);
});
test('same ship flights stay distinct, archive transition deduplicates and older backup is ignored', () => {
  const s = new Store(':memory:'),
    b = makeDemoBackup(at);
  const data = () => library(s, 'space') as Library['space'];
  const flight = b.artifactsDb.missionInfos[0];
  b.artifactsDb.missionArchive = [];
  b.artifactsDb.missionInfos.push({ ...flight, identifier: 'second' });
  ingest(s, b, at);
  const revision = s.get('libraryRevision');
  ingest(s, b, at + 1);
  assert.equal(s.get('libraryRevision'), revision);
  assert.equal(data().flights.length, 2);
  const stale = structuredClone(b);
  b.approxTime += 30;
  b.artifactsDb.missionInfos.shift();
  b.artifactsDb.missionArchive.push({ ...flight, status: 25 });
  ingest(s, b, at + 30000);
  ingest(s, stale, at + 35000);
  assert.equal(data().flights.length, 2);
  assert.equal(data().flights.filter((f) => f.active).length, 1);
  s.clear();
  assert.equal(data().flights.length, 0);
  assert.equal(s.get('libraryRevision'), null);
  s.close();
});
test('career keeps original goal counts, isolates replays and excludes unconfirmed and cancelled outcomes', () => {
  const s = new Store(':memory:'),
    b = makeDemoBackup(at);
  const run = {
    contractIdentifier: 'A',
    timeAccepted: 10,
    grade: 3,
    contract: { identifier: 'A', gradeSpecs: [{ grade: 3, goals: [{}, {}] }] },
  };
  b.contracts.contracts = [run];
  b.contracts.archive = [];
  ingest(s, b, at);
  b.contracts.contracts = [];
  b.contracts.archive = [
    {
      contractIdentifier: 'A',
      timeAccepted: 10,
      grade: 3,
      numGoalsAchieved: 1,
      coopContributionFinalized: true,
    },
    { ...run, timeAccepted: 20, numGoalsAchieved: 2, pointsReplay: true },
    { ...run, contract: { identifier: 'B', goals: [{}] }, numGoalsAchieved: 1 },
    { ...run, timeAccepted: 30, cancelled: true },
    { contractIdentifier: 'C', timeAccepted: 40, numGoalsAchieved: 3, coopContributionFinalized: true },
  ];
  b.approxTime += 1;
  ingest(s, b, at + 1000);
  ingest(s, b, at + 2000);
  const r = library(s, 'career') as Library['career'];
  assert.deepEqual(rates(r.runs), {
    contracts: 2,
    completed: 2,
    attempts: 3,
    wins: 2,
    unknown: 1,
    cancelled: 1,
    replays: 1,
  });
  assert.equal(rates([]).attempts, 0);
  s.close();
});
test('archived demo contract ids remain stable and upgrades never count missing grades', () => {
  const s = new Store(':memory:');
  for (const t of [at, at + 60000, at + 120000]) ingest(s, makeDemoBackup(t), t);
  const c = library(s, 'career') as Library['career'];
  assert.equal(c.runs.length, 10);
  assert.equal(new Set(c.runs.map((r) => r.id)).size, 10);
  s.close();
});
test('collector transaction rolls back archive changes with any failed snapshot', () => {
  const s = new Store(':memory:');
  const b = makeDemoBackup(at);
  const snapshot = {
    at,
    backupAt: at,
    name: 'Sample',
    home: null,
    stats: {},
    contracts: [],
    farms: [],
    notes: [],
  };
  assert.throws(() =>
    s.save(snapshot, 60, () => {
      ingest(s, b, at);
      throw Error('injected failure');
    }),
  );
  assert.equal(s.get('latest'), null);
  assert.equal(s.get('libraryRevision'), null);
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM records').get()?.n, 0);
  s.close();
});
