import type { QueryRunner } from 'typeorm';
import { campaignPhotoPrefix, S3_KEY_SQL } from '../storage/photo-storage.js';

// Solo fotos de la misma campaña al restaurar (hallazgo n.º 4 de docs/seguridad/hallazgos.md).
//
// Las fotos de cada campaña van en Amazon bajo c<número>/ (ver storage/photo-storage.ts) y la base guarda ese
// camino. Al usar EVE nunca se guarda el de otra campaña: cada pantalla que sube una foto revisa que sea de la suya,
// e integrar copia las fotos a la carpeta de la campaña que recibe. Pero un respaldo subido es un archivo: si viene
// alterado, podría traer caminos de otra campaña (c<otra>/…) y, al restaurarlo, la campaña vería las fotos de la
// otra. Por eso, al restaurar, esos caminos se quitan: la persona o el afiliado vuelve sin esa foto y las filas que
// son solo una foto (la de una reunión, una ronda de Pedagogía de Afiliados, una entrega de una actividad) se borran.

// Lo que se limpia junto con el camino, para que no quede a medias (como en storage/legacy-photo-paths.ts)
const RESET_WITH: Record<string, Record<string, string>> = {
  affiliates: { photoStatus: `'pending'`, uploadedAt: 'NULL', reviewedAt: 'NULL', reviewedByCedula: 'NULL' },
  persons: { photoAt: 'NULL', photoByName: 'NULL', photoByRole: 'NULL', photoByCedula: 'NULL' },
  digitizer_drafts: { photoAt: 'NULL' },
};

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

// Columnas de fotos: las que terminan en «photoPath» (photoPath, leaderPhotoPath, housePhotoPath…)
export const PHOTO_COLUMN_SQL = `column_name ~* 'photopath$'`;

// El camino es de una campaña (c<número>/…) pero no de esta
export const foreignPhotoWhere = (column: string) =>
  `(${quote(column)} ~ '${S3_KEY_SQL}' AND left(${quote(column)}, length($1)) <> $1)`;

// Cuántas filas cambió o borró, en total
export async function dropForeignPhotos(qr: Pick<QueryRunner, 'query'>, schema: string, campaignId: number): Promise<number> {
  const columns = (await qr.query(
    `SELECT table_name AS t, column_name AS c, is_nullable = 'YES' AS nullable,
            array(SELECT x.column_name::text FROM information_schema.columns x
                   WHERE x.table_schema = c.table_schema AND x.table_name = c.table_name) AS siblings
       FROM information_schema.columns c
      WHERE table_schema = $1 AND ${PHOTO_COLUMN_SQL} AND data_type IN ('text', 'character varying')
      ORDER BY 1, 2`,
    [schema],
  )) as Array<{ t: string; c: string; nullable: boolean; siblings: string[] }>;
  const prefix = campaignPhotoPrefix(campaignId);
  let changed = 0;
  for (const { t, c, nullable, siblings } of columns) {
    const table = `${quote(schema)}.${quote(t)}`;
    const sql = nullable
      ? `UPDATE ${table} SET ${[
          `${quote(c)} = NULL`,
          ...Object.entries(c === 'photoPath' ? (RESET_WITH[t] ?? {}) : {})
            .filter(([col]) => siblings.includes(col))
            .map(([col, value]) => `${quote(col)} = ${value}`),
        ].join(', ')} WHERE ${foreignPhotoWhere(c)}`
      : `DELETE FROM ${table} WHERE ${foreignPhotoWhere(c)}`;
    const result = (await qr.query(`WITH x AS (${sql} RETURNING 1) SELECT count(*)::int AS n FROM x`, [prefix])) as Array<{
      n: number;
    }>;
    changed += result[0]?.n ?? 0;
  }
  return changed;
}
