// Carga los puestos de votación geocodificados a PostgreSQL y enlaza cada afiliado
// con el suyo.
//
// De dónde sale cada cosa:
//   puestos_barranquilla.xlsx  -> voting_places con llave divipol, lat y lng
//                                 (lo produjo geocode-puestos contra Nominatim)
//   affiliates (ya cruzados)   -> los puestos que NO están en ese Excel se agregan
//                                 sin coordenadas, con llave derivada (place-match.ts)
//   affiliates.votingPlaceKey  -> se rellena empatando municipio + nombre normalizados
//
// Hace falta porque el cruce (CensusService) deja el puesto sobre el afiliado como
// texto, pero el mapa une por llave contra voting_places. Sin esto el mapa ve a
// TODOS los afiliados como "sin censo", aunque hayan cruzado bien.
//
// Uso (desde backend-eve):  npm run import:puestos
// Variables opcionales:     XLSX_PATH=../puestos_barranquilla.xlsx

import 'dotenv/config';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { Client } from 'pg';
import * as XLSX from 'xlsx';
import { campaignSchemas } from './campaign-schemas.js';
import { matchPlaceKey, normalizePlaceText, isDerivedKey, PlaceCatalogEntry } from '../voting-places/place-match.js';
import { databaseSsl } from '../shared/database-ssl.js';

const XLSX_PATH = resolve(process.env.XLSX_PATH ?? '../puestos_barranquilla.xlsx');
const BACKFILL_BATCH = 5000;

interface ExcelRow {
  Llave?: string;
  Nombre?: string;
  Direccion?: string;
  'Direccion normalizada'?: string;
  Localidad?: string;
  Municipio?: string;
  Barrio?: string;
  Latitud?: number;
  Longitud?: number;
  Precision?: string;
  'Encontrado por'?: string;
  'Resultado OSM'?: string;
}

interface PlaceRow {
  key: string;
  source: 'catalog' | 'derived';
  dep: string | null;
  mun: string | null;
  zon: string | null;
  pue: string | null;
  municipality: string | null;
  locality: string | null;
  name: string | null;
  address: string | null;
  addressNormalized: string | null;
  barrio: string | null;
  lat: number | null;
  lng: number | null;
  precision: string | null;
  matchedBy: string | null;
  osmName: string | null;
}

// Los puestos del Excel traen llave divipol, así que se pueden partir en sus códigos.
function fromExcel(row: ExcelRow): PlaceRow | null {
  const key = String(row.Llave ?? '').trim();
  if (!key) return null;
  const [dep = null, mun = null, zon = null, pue = null] = key.split('-');
  return {
    key,
    source: 'catalog',
    dep,
    mun,
    zon,
    pue,
    municipality: row.Municipio ?? null,
    locality: row.Localidad ?? null,
    name: row.Nombre ?? null,
    address: row.Direccion ?? null,
    addressNormalized: row['Direccion normalizada'] ?? null,
    barrio: row.Barrio ?? null,
    lat: row.Latitud ?? null,
    lng: row.Longitud ?? null,
    precision: row.Precision ?? null,
    matchedBy: row['Encontrado por'] ?? null,
    osmName: row['Resultado OSM'] ?? null,
  };
}

// Los que no están en el Excel: se registran para que el mapa pueda nombrarlos y
// contarlos, pero SIN lat/lng — así caen en "sin coordenadas" (falta geocodificarlos)
// en vez de en "sin censo", que sería falso porque sí cruzaron.
function fromAffiliates(key: string, municipality: string | null, name: string | null, address: string | null): PlaceRow {
  return {
    key,
    source: 'derived',
    dep: null,
    mun: null,
    zon: null,
    pue: null,
    municipality,
    locality: null,
    name,
    address,
    addressNormalized: null,
    barrio: null,
    lat: null,
    lng: null,
    precision: null,
    matchedBy: null,
    osmName: null,
  };
}

// No pisa lat/lng/covered de una fila existente si la nueva no trae coordenadas:
// así volver a correr el script nunca borra una geocodificación ya hecha.
async function upsertPlaces(client: Client, places: PlaceRow[]): Promise<void> {
  if (!places.length) return;
  const cols = 17;
  const values: unknown[] = [];
  const placeholders = places.map((p, i) => {
    values.push(
      p.key, p.source, p.dep, p.mun, p.zon, p.pue, p.municipality, p.locality, p.name,
      p.address, p.addressNormalized, p.barrio, p.lat, p.lng, p.precision, p.matchedBy, p.osmName,
    );
    return `(${Array.from({ length: cols }, (_, k) => `$${i * cols + k + 1}`).join(', ')})`;
  });

  await client.query(
    `INSERT INTO voting_places
       (key, source, dep, mun, zon, pue, municipality, locality, name, address, "addressNormalized", barrio, lat, lng, precision, "matchedBy", "osmName")
     VALUES ${placeholders.join(', ')}
     ON CONFLICT (key) DO UPDATE SET
       source = EXCLUDED.source,
       dep = COALESCE(EXCLUDED.dep, voting_places.dep),
       mun = COALESCE(EXCLUDED.mun, voting_places.mun),
       zon = COALESCE(EXCLUDED.zon, voting_places.zon),
       pue = COALESCE(EXCLUDED.pue, voting_places.pue),
       municipality = COALESCE(EXCLUDED.municipality, voting_places.municipality),
       locality = COALESCE(EXCLUDED.locality, voting_places.locality),
       name = COALESCE(EXCLUDED.name, voting_places.name),
       address = COALESCE(EXCLUDED.address, voting_places.address),
       "addressNormalized" = COALESCE(EXCLUDED."addressNormalized", voting_places."addressNormalized"),
       barrio = COALESCE(EXCLUDED.barrio, voting_places.barrio),
       lat = COALESCE(EXCLUDED.lat, voting_places.lat),
       lng = COALESCE(EXCLUDED.lng, voting_places.lng),
       precision = COALESCE(EXCLUDED.precision, voting_places.precision),
       "matchedBy" = COALESCE(EXCLUDED."matchedBy", voting_places."matchedBy"),
       "osmName" = COALESCE(EXCLUDED."osmName", voting_places."osmName")`,
    values,
  );
}

async function backfillKeys(client: Client, pairs: Array<{ cedula: string; key: string }>): Promise<number> {
  let updated = 0;
  for (let i = 0; i < pairs.length; i += BACKFILL_BATCH) {
    const batch = pairs.slice(i, i + BACKFILL_BATCH);
    const values: unknown[] = [];
    const placeholders = batch.map((p, j) => {
      values.push(p.cedula, p.key);
      return `($${j * 2 + 1}, $${j * 2 + 2})`;
    });
    const res = await client.query(
      `UPDATE affiliates a SET "votingPlaceKey" = v.key
       FROM (VALUES ${placeholders.join(', ')}) AS v(cedula, key)
       WHERE a."personCedula" = v.cedula`,
      values,
    );
    updated += res.rowCount ?? 0;
  }
  return updated;
}

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) throw new Error('Falta DATABASE_URL — revisa tu archivo .env');
  if (!existsSync(XLSX_PATH)) throw new Error(`No encuentro el Excel de puestos en ${XLSX_PATH}`);

  // XLSX.readFile no sirve bajo ESM (el paquete no enlaza fs solo): leemos el buffer.
  const book = XLSX.read(readFileSync(XLSX_PATH));
  const sheet = book.Sheets[book.SheetNames[0]];
  const excelRows = XLSX.utils.sheet_to_json<ExcelRow>(sheet);
  const catalogPlaces = excelRows.map(fromExcel).filter((p): p is PlaceRow => p !== null);
  const catalog: PlaceCatalogEntry[] = catalogPlaces.map((p) => ({ key: p.key, municipality: p.municipality, name: p.name }));

  console.log(`Excel: ${catalogPlaces.length} puestos geocodificados (${XLSX_PATH})`);

  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: databaseSsl() });
  await client.connect();

  try {
    await client.query('BEGIN');

    // 1. El catálogo geocodificado entra primero: la FK de affiliates lo exige.
    await upsertPlaces(client, catalogPlaces);

    // 2 y 3, en cada campaña: los afiliados de cada una viven en su schema
    // (search_path apunta a él solo dentro de esta transacción).
    let updated = 0;
    let toCatalog = 0;
    let derivedCount = 0;
    for (const schema of await campaignSchemas(client)) {
      await client.query(`SET LOCAL search_path TO "${schema}", public`);
      // 2. Los puestos que el cruce dejó sobre los afiliados y no están en el catálogo.
      const distinct = await client.query<{ municipality: string | null; name: string | null; address: string | null }>(
        `SELECT DISTINCT "votingMunicipality" AS municipality, "votingPlace" AS name, "votingAddress" AS address
         FROM affiliates WHERE "votingPlace" IS NOT NULL`,
      );

      const inCatalog = new Set(catalog.map((p) => `${normalizePlaceText(p.municipality)}|${normalizePlaceText(p.name)}`));
      const derived = new Map<string, PlaceRow>();
      for (const row of distinct.rows) {
        if (inCatalog.has(`${normalizePlaceText(row.municipality)}|${normalizePlaceText(row.name)}`)) continue;
        const key = matchPlaceKey(catalog, row.municipality, row.name);
        if (key && !derived.has(key)) derived.set(key, fromAffiliates(key, row.municipality, row.name, row.address));
      }
      await upsertPlaces(client, [...derived.values()]);

      // 3. Enlazar cada afiliado. El empate se hace aquí, en JS, porque hay que quitar
      //    tildes: comparando en crudo en SQL se pierden ~609 afiliados.
      const affiliates = await client.query<{ cedula: string; municipality: string | null; name: string | null }>(
        `SELECT "personCedula" AS cedula, "votingMunicipality" AS municipality, "votingPlace" AS name
         FROM affiliates WHERE "votingPlace" IS NOT NULL`,
      );

      const pairs: Array<{ cedula: string; key: string }> = [];
      for (const a of affiliates.rows) {
        const key = matchPlaceKey(catalog, a.municipality, a.name);
        if (!key) continue;
        if (!isDerivedKey(key)) toCatalog++;
        pairs.push({ cedula: a.cedula, key });
      }
      updated += await backfillKeys(client, pairs);
      derivedCount += derived.size;
    }

    await client.query('COMMIT');

    console.log(`voting_places : ${catalogPlaces.length} con coordenadas + ${derivedCount} sin coordenadas`);
    console.log(`affiliates    : ${updated} enlazados (${toCatalog} a un puesto con lat/lng)`);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

await main();
