// Importa los DBF de la Registraduría a eve.db:
//   divipol.DBF -> voting_places (13.174 puestos; no toca lat/lng/precision/covered si ya existen)
//   Censo.DBF   -> censo (2 millones de cédulas -> puesto + mesa; se recarga completa)
//
// Uso (desde backend-eve):  npm run import:censo
// Variables opcionales:     DBF_DIR=..   DB_PATH=eve.db

import { existsSync } from 'fs';
import { join, resolve } from 'path';
import sqlite3 from 'sqlite3';
import { readDbfRecords } from './dbf.js';
import { buildVotingPlaceKey } from '../censo/voting-place-key.js';

const DBF_DIR = resolve(process.env.DBF_DIR ?? '..');
const DB_PATH = resolve(process.env.DB_PATH ?? 'eve.db');
const BATCH = 10000;

function run(db: sqlite3.Database, sql: string, params: unknown[] = []): Promise<void> {
  return new Promise((res, rej) => db.run(sql, params, (err) => (err ? rej(err) : res())));
}

function get<T>(db: sqlite3.Database, sql: string): Promise<T> {
  return new Promise((res, rej) => db.get(sql, (err, row) => (err ? rej(err) : res(row as T))));
}

function all<T>(db: sqlite3.Database, sql: string): Promise<T[]> {
  return new Promise((res, rej) => db.all(sql, (err, rows) => (err ? rej(err) : res(rows as T[]))));
}

function requireFile(name: string): string {
  const file = join(DBF_DIR, name);
  if (!existsSync(file)) throw new Error(`No encuentro ${file}. Ajusta DBF_DIR.`);
  return file;
}

async function ensureTables(db: sqlite3.Database) {
  await run(db, `CREATE TABLE IF NOT EXISTS voting_places (
    key TEXT PRIMARY KEY,
    dep TEXT NOT NULL, mun TEXT NOT NULL, zon TEXT NOT NULL, pue TEXT NOT NULL,
    department TEXT, municipality TEXT, locality TEXT, name TEXT, address TEXT, addressNormalized TEXT,
    barrio TEXT, lat REAL, lng REAL, precision TEXT, matchedBy TEXT, osmName TEXT,
    covered INTEGER NOT NULL DEFAULT 0, geocodedAt TEXT
  )`);
  // La tabla pudo crearse antes sin "covered" (versiones previas de geocode-puestos)
  const columns = await all<{ name: string }>(db, 'PRAGMA table_info(voting_places)');
  if (!columns.some((c) => c.name === 'covered')) {
    await run(db, 'ALTER TABLE voting_places ADD COLUMN covered INTEGER NOT NULL DEFAULT 0');
  }
  if (!columns.some((c) => c.name === 'department')) {
    await run(db, 'ALTER TABLE voting_places ADD COLUMN department TEXT');
  }
  await run(db, `CREATE TABLE IF NOT EXISTS censo (
    cedula TEXT PRIMARY KEY,
    votingPlaceKey TEXT NOT NULL,
    mesa INTEGER NOT NULL
  )`);
  await run(db, `CREATE INDEX IF NOT EXISTS idx_censo_key ON censo(votingPlaceKey)`);
}

async function importDivipol(db: sqlite3.Database) {
  const file = requireFile('divipol.DBF');
  const stmt = db.prepare(`INSERT INTO voting_places (key, dep, mun, zon, pue, department, municipality, locality, name, address)
    VALUES (?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET
      dep=excluded.dep, mun=excluded.mun, zon=excluded.zon, pue=excluded.pue, department=excluded.department,
      municipality=excluded.municipality, locality=excluded.locality, name=excluded.name, address=excluded.address`);

  await run(db, 'BEGIN');
  let count = 0;
  for (const row of readDbfRecords(file)) {
    const key = buildVotingPlaceKey(row.DIVDEP, row.DIVMUN, row.DIVZON, String(row.DIVPUE));
    stmt.run(key, row.DIVDEP, row.DIVMUN, row.DIVZON, row.DIVPUE, row.DIVNOMDEP, row.DIVNOMMUN, row.DIVNOMLOC, row.DIVNOMPUE, row.DIVDIRPUE);
    count++;
  }
  await new Promise<void>((res, rej) => stmt.finalize((err) => (err ? rej(err) : res())));
  await run(db, 'COMMIT');
  console.log(`divipol: ${count} puestos`);
}

async function importCenso(db: sqlite3.Database) {
  const file = requireFile('Censo.DBF');
  await run(db, 'DELETE FROM censo');

  const stmt = db.prepare('INSERT OR REPLACE INTO censo (cedula, votingPlaceKey, mesa) VALUES (?,?,?)');
  let count = 0;
  await run(db, 'BEGIN');
  for (const row of readDbfRecords(file)) {
    const cedula = String(row.CENCED);
    if (!cedula || cedula === 'NaN') continue;
    const key = buildVotingPlaceKey(row.CENDEP, row.CENMUN, row.CENZON, String(row.CENPUE));
    stmt.run(cedula, key, row.CENMESA);
    count++;
    if (count % BATCH === 0) {
      await run(db, 'COMMIT');
      await run(db, 'BEGIN');
      if (count % 200000 === 0) console.log(`censo: ${count} cédulas...`);
    }
  }
  await new Promise<void>((res, rej) => stmt.finalize((err) => (err ? rej(err) : res())));
  await run(db, 'COMMIT');
  console.log(`censo: ${count} cédulas`);
}

async function main() {
  const db = new sqlite3.Database(DB_PATH);
  const started = Date.now();
  try {
    await run(db, 'PRAGMA journal_mode = WAL');
    await run(db, 'PRAGMA synchronous = OFF');
    await ensureTables(db);
    await importDivipol(db);
    await importCenso(db);
    await run(db, 'PRAGMA synchronous = FULL');

    const places = await get<{ n: number }>(db, 'SELECT count(*) n FROM voting_places');
    const censo = await get<{ n: number }>(db, 'SELECT count(*) n FROM censo');
    console.log(`\nListo en ${Math.round((Date.now() - started) / 1000)} s. voting_places: ${places.n}, censo: ${censo.n} (${DB_PATH})`);
  } finally {
    db.close();
  }
}

await main();
