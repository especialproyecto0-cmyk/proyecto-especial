// Importa Censo.DBF (el padrón electoral oficial, ~2 millones de filas) a la
// tabla census_records en Postgres — pensado para correr DESDE TU PC, sin
// pasar por Railway: así el archivo pesado nunca tiene que subir por internet
// ni procesarse en un servidor con poca RAM. El mismo resultado se puede
// lograr subiendo Censo.DBF desde el panel de Censo Electoral (el backend
// hace esta misma importación solo, por lotes, en segundo plano) — pero
// correrlo aquí es más rápido para el cargue inicial del archivo completo.
//
// Uso (desde backend-eve, después de `npx tsc -p tsconfig.build.json`):
//   node dist/scripts/import-censo.js
// o directamente:
//   npm run import:censo
//
// Variables opcionales:
//   CENSO_PATH=../Censo.DBF   ruta al archivo (por defecto la raíz del repo)
//
// Requiere DATABASE_URL en tu .env, apuntando a la MISMA base de datos que
// usa el backend desplegado — la tabla census_records ya debe existir (la
// crea sola el backend, con synchronize, la primera vez que arranca con este
// código desplegado).

import 'dotenv/config';
import { existsSync } from 'fs';
import { resolve } from 'path';
import { Client } from 'pg';
import { readDbfRecords } from './dbf.js';

const CENSO_PATH = resolve(process.env.CENSO_PATH ?? '../Censo.DBF');
const BATCH_SIZE = 5000;

function normalizeCode(value: unknown, width: number): string {
  const num = parseInt(String(value ?? '0'), 10);
  return String(isNaN(num) ? 0 : num).padStart(width, '0');
}

interface Row {
  cedula: string;
  depCode: string;
  munCode: string;
  zonCode: string;
  pueCode: string;
  mesa: string | null;
  importRunId: string;
}

async function upsertBatch(client: Client, rows: Row[]): Promise<void> {
  if (rows.length === 0) return;
  const cols = 7;
  const values: unknown[] = [];
  const placeholders = rows.map((r, i) => {
    values.push(r.cedula, r.depCode, r.munCode, r.zonCode, r.pueCode, r.mesa, r.importRunId);
    return `(${Array.from({ length: cols }, (_, k) => `$${i * cols + k + 1}`).join(', ')})`;
  });

  await client.query(
    `INSERT INTO census_records (cedula, "depCode", "munCode", "zonCode", "pueCode", mesa, "importRunId")
     VALUES ${placeholders.join(', ')}
     ON CONFLICT (cedula) DO UPDATE SET
       "depCode" = EXCLUDED."depCode",
       "munCode" = EXCLUDED."munCode",
       "zonCode" = EXCLUDED."zonCode",
       "pueCode" = EXCLUDED."pueCode",
       mesa = EXCLUDED.mesa,
       "importRunId" = EXCLUDED."importRunId"`,
    values,
  );
}

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) throw new Error('Falta DATABASE_URL — revisa tu archivo .env');
  if (!existsSync(CENSO_PATH)) throw new Error(`No encuentro ${CENSO_PATH}. Ajusta CENSO_PATH.`);

  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();

  // Marca esta corrida: al final se borra todo lo que haya quedado de una
  // corrida ANTERIOR (otro importRunId) — así una cédula que salió del censo
  // nuevo desaparece también de la tabla, sin necesitar un TRUNCATE que la
  // deje vacía mientras se está importando (por si alguien cruza al mismo tiempo).
  const runId = `${Date.now()}`;
  let imported = 0;
  let batch: Row[] = [];

  try {
    console.log(`Leyendo ${CENSO_PATH}...`);
    for (const record of readDbfRecords(CENSO_PATH)) {
      const cedula = String(record.CENCED ?? '').trim();
      if (!cedula) continue;

      batch.push({
        cedula,
        depCode: normalizeCode(record.CENDEP, 2),
        munCode: normalizeCode(record.CENMUN, 3),
        zonCode: normalizeCode(record.CENZON, 2),
        pueCode: normalizeCode(record.CENPUE, 2),
        mesa: record.CENMESA != null ? String(record.CENMESA) : null,
        importRunId: runId,
      });

      if (batch.length >= BATCH_SIZE) {
        await upsertBatch(client, batch);
        imported += batch.length;
        process.stdout.write(`\r${imported} registros importados...`);
        batch = [];
      }
    }
    if (batch.length > 0) {
      await upsertBatch(client, batch);
      imported += batch.length;
    }

    const { rowCount } = await client.query('DELETE FROM census_records WHERE "importRunId" != $1', [runId]);
    console.log(`\nListo. ${imported} registros importados, ${rowCount ?? 0} de una importación anterior eliminados.`);
  } finally {
    await client.end();
  }
}

await main();
