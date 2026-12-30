import { DatabaseSync } from 'node:sqlite';
import { chmodSync, existsSync, unlinkSync } from 'node:fs';

function verify(db: DatabaseSync) {
  if (db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok')
    throw Error('Database integrity check failed');
  return JSON.stringify([
    db
      .prepare(
        'SELECT COUNT(*) AS n, MIN(observed) AS first, MAX(observed) AS last, SUM(gap) AS gaps FROM samples',
      )
      .get(),
    db.prepare("SELECT value FROM settings WHERE key='account'").get(),
  ]);
}

export function migrate(db: DatabaseSync, path: string) {
  const version = Number(db.prepare('PRAGMA user_version').get()?.user_version);
  if (version > 2) throw Error('This dashboard needs a newer version to read this database.');
  const copy = path + '.recovery';
  const disk = path !== ':memory:';
  if (version === 2) {
    if (disk && existsSync(copy)) {
      verify(db);
      unlinkSync(copy);
    }
    return;
  }
  let before: string | undefined;
  if (version === 1) {
    before = verify(db);
    if (disk) {
      if (!existsSync(copy)) db.prepare('VACUUM INTO ?').run(copy);
      chmodSync(copy, 0o600);
      const old = new DatabaseSync(copy, { readOnly: true });
      try {
        if (verify(old) !== before)
          throw Error('Recovery copy differs from current history. Upgrade stopped.');
      } finally {
        old.close();
      }
    }
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`
 CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS samples (id INTEGER PRIMARY KEY, entity TEXT NOT NULL, segment TEXT NOT NULL, collected INTEGER NOT NULL, observed INTEGER NOT NULL, fingerprint TEXT NOT NULL, payload TEXT NOT NULL, gap INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS samples_lookup ON samples(entity, observed);
 CREATE TABLE IF NOT EXISTS raw (key TEXT PRIMARY KEY, payload TEXT NOT NULL);
 CREATE TABLE records (kind TEXT, id TEXT, payload TEXT NOT NULL, PRIMARY KEY(kind,id));
 PRAGMA user_version=2;`);
    if (before && verify(db) !== before) throw Error('History changed during upgrade');
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  if (disk && existsSync(copy)) unlinkSync(copy);
}
