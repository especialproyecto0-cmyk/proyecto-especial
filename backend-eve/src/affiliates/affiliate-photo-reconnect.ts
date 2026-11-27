import { affiliatePhotoKey, approvedAffiliatePhotoKey, existingPhotoKeys } from '../storage/photo-storage.js';
import { safeError } from '../shared/safe-error.js';

// Reconectar la foto del volante por cédula (ver docs/contexto.md, punto 66).
//
// Cuando un afiliado se crea y NO tenía fila antes, puede ser uno de verdad nuevo o
// uno que se borró (ej. «Borrar TODO») y se vuelve a subir con la misma cédula: la
// foto queda en Amazon con el mismo camino de siempre (c<campaña>/afiliados/<cédula>.jpg),
// así que sigue ahí aunque la fila se haya borrado. Lo usan todos los caminos que crean
// afiliados: el Admin (uno por uno o Excel), el digitador, Contactos y también el líder,
// que es su propio afiliado (LeadersService).
//
// Si ya había una decisión de Revisión de Fotos para esa cédula (sobrevive a «Borrar
// TODO» a propósito, ver affiliate-photo-review.entity.ts), se restaura tal cual
// (aprobada sigue aprobada, con quién y cuándo). Si no, queda «uploaded» (pendiente
// de revisar): no hay forma de saber si de verdad estaba aprobada.
//
// Best-effort: si Amazon falla, no revienta la carga, que es lo importante.

type Query = (sql: string, params?: unknown[]) => Promise<unknown>;

// Afiliados por lote (para no armar consultas enormes)
export const RECONNECT_CHUNK = 500;

export async function reconnectAffiliatePhotos(
  query: Query,
  cedulas: string[],
  existing: (keys: string[]) => Promise<Set<string>> = existingPhotoKeys,
): Promise<number> {
  if (cedulas.length === 0) return 0;

  // Dos caminos por cédula: donde sube el líder y el de la aprobada (hallazgo n.º 42)
  let hasFixed: Set<string>;
  let hasApproved: Set<string>;
  try {
    const fixedOf = new Map(cedulas.map((cedula) => [affiliatePhotoKey(cedula), cedula]));
    const approvedOf = new Map(cedulas.map((cedula) => [approvedAffiliatePhotoKey(cedula), cedula]));
    const present = await existing([...fixedOf.keys(), ...approvedOf.keys()]);
    hasFixed = new Set([...present].map((key) => fixedOf.get(key)).filter((c): c is string => !!c));
    hasApproved = new Set([...present].map((key) => approvedOf.get(key)).filter((c): c is string => !!c));
  } catch (err) {
    console.warn('Reconectar fotos de Amazon: no se pudo consultar, se sigue sin reconectar:', safeError(err));
    return 0;
  }
  const found = cedulas.filter((cedula) => hasFixed.has(cedula) || hasApproved.has(cedula));

  let reconnected = 0;
  for (let i = 0; i < found.length; i += RECONNECT_CHUNK) {
    const part = found.slice(i, i + RECONNECT_CHUNK);
    const reviews = (await query(
      `SELECT "affiliateCedula" AS cedula, decision, "reviewedAt", "reviewedByCedula"
         FROM affiliate_photo_reviews WHERE "affiliateCedula" = ANY($1)`,
      [part],
    )) as Array<{ cedula: string; decision: 'approved' | 'rejected'; reviewedAt: Date; reviewedByCedula: string }>;
    const reviewOf = new Map(reviews.map((r) => [r.cedula, r]));

    // Sin decisión guardada: la que subió el líder, pendiente de revisar (una copia aprobada sin su decisión no cuenta)
    const withoutReview = part.filter((cedula) => !reviewOf.has(cedula) && hasFixed.has(cedula));
    if (withoutReview.length > 0) {
      const params: unknown[] = [];
      const rows = withoutReview.map((cedula, j) => {
        params.push(cedula, affiliatePhotoKey(cedula));
        return `($${j * 2 + 1}, $${j * 2 + 2})`;
      });
      await query(
        `UPDATE affiliates a
            SET "photoPath" = v.photo_path, "photoStatus" = 'uploaded', "uploadedAt" = now()
           FROM (VALUES ${rows.join(', ')}) AS v(cedula, photo_path)
          WHERE a."personCedula" = v.cedula`,
        params,
      );
      reconnected += withoutReview.length;
    }

    // Con decisión: aprobada, la copia aprobada si está (si no, la de antes de este cambio, en el camino del líder)
    for (const cedula of part.filter((c) => reviewOf.has(c))) {
      const review = reviewOf.get(cedula)!;
      const key =
        review.decision === 'approved' && hasApproved.has(cedula)
          ? approvedAffiliatePhotoKey(cedula)
          : hasFixed.has(cedula)
            ? affiliatePhotoKey(cedula)
            : null;
      if (!key) continue;
      await query(
        `UPDATE affiliates
            SET "photoPath" = $2, "photoStatus" = $3, "uploadedAt" = now(), "reviewedAt" = $4, "reviewedByCedula" = $5
          WHERE "personCedula" = $1`,
        [cedula, key, review.decision, review.reviewedAt, review.reviewedByCedula],
      );
      reconnected += 1;
    }
  }
  return reconnected;
}

