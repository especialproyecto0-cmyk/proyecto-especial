import type { EntityManager } from 'typeorm';
import { S3_KEY_SQL } from './photo-storage.js';

// Paso de Cloudinary a Amazon (empezando de cero): toda ruta de foto que no
// sea de Amazon (c<campaña>/…) se borra de la base. Las fotos de afiliado
// vuelven a "sin foto", las visitas de Pedagogía de Líderes quedan sin sus
// fotos y las rondas de Pedagogía de Afiliados sin fotos. También se borran
// las decisiones de Revisión de Fotos que eran de esas fotos. Sin Nest a
// propósito: lo usan la limpieza al arrancar (legacy-photo-cleanup.ts) y la
// restauración de respaldos.

export interface LegacyPhotoCounts {
  affiliates: number;
  visits: number;
  rounds: number;
}

export const legacyTotal = (c: LegacyPhotoCounts) =>
  c.affiliates + c.visits + c.rounds;

const notS3 = (column: string) =>
  `(${column} IS NOT NULL AND ${column} !~ '${S3_KEY_SQL}')`;

// Cuántas rutas viejas quedan en la campaña de este manager
export async function countLegacyPhotoPaths(
  manager: EntityManager,
): Promise<LegacyPhotoCounts> {
  const [row] = (await manager.query(
    `SELECT (SELECT count(*) FROM affiliates WHERE ${notS3('"photoPath"')}) AS affiliates,
            (SELECT count(*) FROM pedagogy_notes WHERE ${notS3('"leaderPhotoPath"')} OR ${notS3('"housePhotoPath"')}) AS visits,
            (SELECT count(*) FROM affiliate_pedagogy_photos WHERE ${notS3('"photoPath"')}) AS rounds`,
  )) as Array<Record<keyof LegacyPhotoCounts, string>>;
  return {
    affiliates: Number(row.affiliates),
    visits: Number(row.visits),
    rounds: Number(row.rounds),
  };
}

// Las borra (todo o nada). Si no hay ninguna, no toca nada — tampoco las
// decisiones de Revisión de Fotos, que sobreviven a "Borrar TODO" a propósito.
export async function clearLegacyPhotoPaths(
  manager: EntityManager,
): Promise<LegacyPhotoCounts> {
  const counts = await countLegacyPhotoPaths(manager);
  if (legacyTotal(counts) === 0) return counts;
  await manager.transaction(async (t) => {
    await t.query(
      `UPDATE affiliates SET "photoPath" = NULL, "photoStatus" = 'pending', "uploadedAt" = NULL, "reviewedAt" = NULL, "reviewedByCedula" = NULL
        WHERE ${notS3('"photoPath"')}`,
    );
    await t.query(
      `DELETE FROM affiliate_photo_reviews
        WHERE "affiliateCedula" NOT IN (SELECT "personCedula" FROM affiliates WHERE "photoPath" ~ '${S3_KEY_SQL}')`,
    );
    await t.query(
      `UPDATE pedagogy_notes SET "leaderPhotoPath" = NULL WHERE ${notS3('"leaderPhotoPath"')}`,
    );
    await t.query(
      `UPDATE pedagogy_notes SET "housePhotoPath" = NULL WHERE ${notS3('"housePhotoPath"')}`,
    );
    await t.query(
      `DELETE FROM affiliate_pedagogy_photos WHERE ${notS3('"photoPath"')}`,
    );
  });
  return counts;
}
