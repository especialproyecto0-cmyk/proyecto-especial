import { Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { schemaFor } from '../tenancy/entities.js';
import { findInParts } from '../shared/in-parts.js';
import { copyPhoto, deletePhoto, personPhotoKey, S3_KEY_SQL } from '../storage/photo-storage.js';
import { safeErrorText } from '../shared/safe-error.js';

// Al integrar una campaña en otra, la foto de la persona pasa con ella: a
// quien en el destino no tiene foto, se le copia la del origen (la puso el
// admin, el coordinador, el digitador o en bloque). Si en el destino ya tiene,
// se deja la suya (de la otra campaña solo se rellena lo vacío, como los demás
// datos). La foto se COPIA en Amazon con un camino del destino: si después se
// borra la campaña de origen o cambian su foto, la del destino no se pierde.
//
// Copiar miles de fotos toma minutos, así que va después de integrar, en
// segundo plano. Si algo falla a mitad, integrar de nuevo completa las que
// falten (solo toma las de quien sigue sin foto en el destino).

const logger = new Logger('Integrar');
const PARALLEL = 10;

export interface PhotoToCopy {
  cedula: string;
  photoPath: string;
  photoAt: Date | null;
  photoByName: string | null;
  photoByRole: string | null;
  photoByCedula: string | null;
}

// Las de esas cédulas que tienen foto en el origen y no en el destino
// main: la base, o la transacción de integrar (así la foto es la que se aprobó, hallazgo n.º 86)
export function photosToCopy(main: Pick<DataSource, 'query'>, sourceId: number, destinationId: number, cedulas: readonly string[]): Promise<PhotoToCopy[]> {
  const src = `"${schemaFor(sourceId)}"`;
  const dst = `"${schemaFor(destinationId)}"`;
  return findInParts(cedulas, (part) =>
    main.query(
      `SELECT s.cedula, s."photoPath", s."photoAt", s."photoByName", s."photoByRole", s."photoByCedula"
         FROM ${src}.persons s JOIN ${dst}.persons d ON d.cedula = s.cedula
        WHERE s.cedula = ANY($1) AND s."photoPath" ~ '${S3_KEY_SQL}' AND d."photoPath" IS NULL`,
      [part],
    ) as Promise<PhotoToCopy[]>,
  );
}

// Copia cada una y la anota en el destino (si mientras tanto alguien le puso
// foto allá, se deja esa y se borra la copia). Devuelve cuántas quedaron.
export async function copyIntegrationPhotos(main: DataSource, destinationId: number, photos: PhotoToCopy[]): Promise<{ copied: number; missing: number; failed: number }> {
  const dst = `"${schemaFor(destinationId)}"`;
  const out = { copied: 0, missing: 0, failed: 0 };
  for (let i = 0; i < photos.length; i += PARALLEL) {
    await Promise.all(
      photos.slice(i, i + PARALLEL).map(async (p) => {
        const key = personPhotoKey(p.cedula, undefined, destinationId);
        try {
          if (!(await copyPhoto(p.photoPath, key))) {
            out.missing += 1;
            return;
          }
          const [, affected] = (await main.query(
            `UPDATE ${dst}.persons SET "photoPath" = $2, "photoAt" = $3, "photoByName" = $4, "photoByRole" = $5, "photoByCedula" = $6
              WHERE cedula = $1 AND "photoPath" IS NULL`,
            [p.cedula, key, p.photoAt ?? new Date(), p.photoByName, p.photoByRole, p.photoByCedula],
          )) as [unknown, number];
          if (affected) out.copied += 1;
          else await deletePhoto(key).catch(() => undefined);
        } catch (err) {
          out.failed += 1;
          // Sin la cédula ni el camino de la foto (que la lleva): el error, limpio (por validar n.º 9 de la fase 4; como el
          // hallazgo n.º 14, ningún registro del servidor lleva datos de personas)
          logger.warn(`No se pudo copiar una foto a la campaña ${destinationId}: ${safeErrorText(err)}`);
        }
      }),
    );
  }
  return out;
}

// Lo de arriba sin hacer esperar a quien integró
export function copyIntegrationPhotosLater(main: DataSource, sourceId: number, destinationId: number, photos: PhotoToCopy[]): void {
  if (photos.length === 0) return;
  setImmediate(() => {
    const started = Date.now();
    copyIntegrationPhotos(main, destinationId, photos)
      .then((r) =>
        logger.log(
          `Fotos de la campaña ${sourceId} a la ${destinationId}: ${r.copied} copiadas` +
            `${r.missing ? `, ${r.missing} ya no estaban en Amazon` : ''}${r.failed ? `, ${r.failed} fallaron` : ''} (${((Date.now() - started) / 1000).toFixed(1)} s)`,
        ),
      )
      .catch((err) => logger.warn(`Fotos de la campaña ${sourceId} a la ${destinationId}: ${safeErrorText(err)}`));
  });
}
