import { ServiceUnavailableException } from '@nestjs/common';
import {
  CopyObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  type S3Client,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { tenantStorage } from '../tenancy/tenant-context.js';
import { cloudFrontUrl, photoCdn } from './photo-cdn.js';
import { createS3Client, s3Settings } from './s3-settings.js';

// Fotos en Amazon S3 (bucket de fotos), en este orden:
//   c<campaña>/afiliados/<cédula>.jpg
//   c<campaña>/pedagogia-lideres/<cédula del líder>/<fecha>_visita-<nota>_lider|casa.jpg
//   c<campaña>/pedagogia-afiliados/ronda-<ronda>/<cédula>.jpg
//   c<campaña>/planillas/registro-<registro>.jpg
//   c<campaña>/personas/<cédula>/<marca>.jpg   la foto de la persona (una por cédula)
//   c<campaña>/miniaturas/…   el mismo camino, versión liviana para las listas
// La base guarda ese camino (la "llave"). El navegador sube directo a Amazon
// con un permiso firmado, y para ver una foto se firma una dirección que vence.
// La campaña va en el camino: la misma cédula puede estar en dos campañas.

export const S3_KEY_SQL = '^c[0-9]+/';
const S3_KEY = /^c\d+\/[A-Za-z0-9_./-]+$/;
export const isS3Key = (path: string | null | undefined): path is string =>
  !!path && S3_KEY.test(path) && !path.includes('..');

// La campaña activa (la de la petición, o la de TenancyService.run)
export function currentCampaignId(): number {
  const id = tenantStorage.getStore()?.campaignId;
  if (id === undefined)
    throw new Error('No hay una campaña activa para guardar la foto');
  return id;
}

// Cédulas sintéticas (ej. PEDA-37420223) y cualquier otra cosa: solo letras,
// números, _ y -; lo demás se cambia por _.
const segment = (value: string | number) =>
  String(value).replace(/[^A-Za-z0-9_-]/g, '_');

// Fecha de Colombia (UTC-5), para los nombres de las visitas
const colombiaDate = (at: Date | string) =>
  new Date(new Date(at).getTime() - 5 * 3600 * 1000).toISOString().slice(0, 10);

export const affiliatePhotoKey = (
  cedula: string,
  campaignId = currentCampaignId(),
) => `c${campaignId}/afiliados/${segment(cedula)}.jpg`;

// La foto del volante ya aprobada: en su propio camino, al que no apunta ningún
// permiso de subida (el líder sube a affiliatePhotoKey). Así un permiso que
// pidió antes de la aprobación no la puede cambiar (hallazgo n.º 42).
export const approvedAffiliatePhotoKey = (
  cedula: string,
  campaignId = currentCampaignId(),
) => `c${campaignId}/afiliados/aprobadas/${segment(cedula)}.jpg`;

// Del camino donde sube el líder al de la aprobada (null si no es ese camino)
export function approvedKeyFor(key: string | null | undefined): string | null {
  const m = /^(c\d+)\/afiliados\/([A-Za-z0-9_-]+)\.jpg$/.exec(key ?? '');
  return m ? `${m[1]}/afiliados/aprobadas/${m[2]}.jpg` : null;
}

// Donde sube el líder (o el Admin) con su permiso: un camino nuevo por permiso.
// La imagen pasa a affiliatePhotoKey solo cuando el servidor la registra, con el
// dueño ya revisado (upload-photo). Así un permiso pedido antes de pasar el
// afiliado a otro líder, o de borrarlo, no llega a la foto vigente (hallazgo
// n.º 104). approvedKeyFor y la reconexión por cédula no reconocen este camino.
export const affiliateUploadKey = (
  cedula: string,
  mark = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  campaignId = currentCampaignId(),
) => `c${campaignId}/afiliados/subidas/${segment(cedula)}/${segment(mark)}.jpg`;

// Si esa llave es una subida de esa cédula en esta campaña
export const isAffiliateUploadKey = (
  key: unknown,
  cedula: string,
  campaignId = currentCampaignId(),
): key is string =>
  typeof key === 'string' &&
  isS3Key(key) &&
  new RegExp(
    `^c${campaignId}/afiliados/subidas/${segment(cedula)}/[A-Za-z0-9_-]+\\.jpg$`,
  ).test(key);

export const leaderVisitPhotoKey = (
  note: { id: number; leaderCedula: string; createdAt: Date | string },
  type: 'leader' | 'house',
  campaignId = currentCampaignId(),
) =>
  `c${campaignId}/pedagogia-lideres/${segment(note.leaderCedula)}/${colombiaDate(note.createdAt)}_visita-${note.id}_${type === 'leader' ? 'lider' : 'casa'}.jpg`;

export const roundPhotoKey = (
  roundId: number,
  cedula: string,
  campaignId = currentCampaignId(),
) =>
  `c${campaignId}/pedagogia-afiliados/ronda-${segment(roundId)}/${segment(cedula)}.jpg`;

// La foto de un registro que digitó un coordinador (ver CoordinatorDigitService).
// Así se guardaban antes del hallazgo n.º 103: el permiso subía directo a esta
// llave, la misma que guardaba el registro. Los registros de antes la conservan.
export const draftPhotoKey = (
  draftId: number,
  campaignId = currentCampaignId(),
) => `c${campaignId}/planillas/registro-${segment(draftId)}.jpg`;

// Donde el navegador sube la foto de un registro (coordinador, ayudante o
// digitador en modo planilla): el permiso apunta solo aquí y ningún registro la
// usa (isRegistryPhotoKey no la reconoce). Al guardarla, el servidor la copia a
// draftSavedKey. Así un permiso pedido antes de que el verificador decida, o de
// que el Admin integre, no cambia la foto ya revisada (hallazgo n.º 103).
export const draftUploadKey = (
  draftId: number,
  campaignId = currentCampaignId(),
) => `c${campaignId}/planillas/subidas/registro-${segment(draftId)}.jpg`;

// La que guarda el registro (y, al integrarlo, la persona): una copia con su
// marca, a la que no apunta ningún permiso. isRegistryPhotoKey la reconoce.
export const draftSavedKey = (
  draftId: number,
  mark = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  campaignId = currentCampaignId(),
) =>
  `c${campaignId}/planillas/registro-${segment(draftId)}-${segment(mark)}.jpg`;

// La foto de un registro que digitó un coordinador. Al entrar a la base pasa
// a ser la foto de la persona (si no tenía), sin copiarla: se sigue usando la
// del registro, y por eso nunca se borra al cambiar o quitar la de la persona.
export const isRegistryPhotoKey = (key: string | null | undefined) =>
  !!key && /^c\d+\/planillas\/registro-[A-Za-z0-9_-]+\.jpg$/.test(key);

// La foto de la persona (ver people/person-photo.service.ts). Cada foto nueva
// lleva su propia marca: si dos personas la ponen casi a la vez, la que no
// queda no le pisa el archivo a la que sí.
export const personPhotoKey = (
  cedula: string,
  mark = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  campaignId = currentCampaignId(),
) => `c${campaignId}/personas/${segment(cedula)}/${segment(mark)}.jpg`;

// Si esa llave es una foto de esa persona en esta campaña
export const isPersonPhotoKey = (
  key: unknown,
  cedula: string,
  campaignId = currentCampaignId(),
): key is string =>
  typeof key === 'string' &&
  isS3Key(key) &&
  new RegExp(`^c${campaignId}/personas/${segment(cedula)}/[A-Za-z0-9_-]+\\.jpg$`).test(key);

// Una foto de una reunión de «Mi libreta» del Visor (ver notebook/meetings.service.ts)
export const meetingPhotoKey = (
  meetingId: number,
  mark = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  campaignId = currentCampaignId(),
) => `c${campaignId}/libreta/reunion-${segment(meetingId)}/${segment(mark)}.jpg`;

export const isMeetingPhotoKey = (
  key: unknown,
  meetingId: number,
  campaignId = currentCampaignId(),
): key is string =>
  typeof key === 'string' &&
  new RegExp(`^c${campaignId}/libreta/reunion-${segment(meetingId)}/[A-Za-z0-9_-]+\\.jpg$`).test(key);

// La foto de un contacto de «Mi libreta» del Visor (ver notebook/contacts.service.ts)
export const contactPhotoKey = (
  contactId: number,
  mark = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  campaignId = currentCampaignId(),
) => `c${campaignId}/libreta/contacto-${segment(contactId)}/${segment(mark)}.jpg`;

export const isContactPhotoKey = (
  key: unknown,
  contactId: number,
  campaignId = currentCampaignId(),
): key is string =>
  typeof key === 'string' &&
  new RegExp(`^c${campaignId}/libreta/contacto-${segment(contactId)}/[A-Za-z0-9_-]+\\.jpg$`).test(key);

// La foto de un carro entregado el día de elecciones (ver transport/transport-day.service.ts)
export const transportPhotoKey = (
  pointId: number,
  clientId: string,
  mark = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
  campaignId = currentCampaignId(),
) => `c${campaignId}/transporte/punto-${segment(pointId)}/${segment(clientId)}-${segment(mark)}.jpg`;

export const isTransportPhotoKey = (
  key: unknown,
  pointId: number,
  clientId: string,
  campaignId = currentCampaignId(),
): key is string =>
  typeof key === 'string' &&
  new RegExp(`^c${campaignId}/transporte/punto-${segment(pointId)}/${segment(clientId)}-[A-Za-z0-9_-]+\\.jpg$`).test(key);

// La foto de una entrega de una actividad (ver activities/): una por intento del celular (mark),
// así una foto que se corrige no le pisa el archivo a la que todavía se está viendo
export const activityPhotoKey = (
  activityId: number,
  leaderCedula: string,
  mark: string,
  campaignId = currentCampaignId(),
) => `c${campaignId}/actividades/act-${segment(activityId)}/${segment(leaderCedula)}/${segment(mark)}.jpg`;

export const isActivityPhotoKey = (
  key: unknown,
  activityId: number,
  leaderCedula: string,
  campaignId = currentCampaignId(),
): key is string =>
  typeof key === 'string' &&
  isS3Key(key) &&
  new RegExp(`^c${campaignId}/actividades/act-${segment(activityId)}/${segment(leaderCedula)}/[A-Za-z0-9_-]{8,64}\\.jpg$`).test(key);

export const thumbKeyOf = (key: string) =>
  key.replace(/^(c\d+)\//, '$1/miniaturas/');

export const campaignPhotoPrefix = (campaignId: number) => `c${campaignId}/`;

// ---- Cliente ----

let images: { client: S3Client; bucket: string } | null = null;

function bucket(): { client: S3Client; bucket: string } {
  if (!images) {
    const settings = s3Settings();
    if (settings.missing.length > 0) {
      throw new ServiceUnavailableException(
        `Las fotos van en Amazon y faltan variables en Railway: ${settings.missing.join(', ')}`,
      );
    }
    images = {
      client: createS3Client(settings),
      bucket: settings.imagesBucket,
    };
  }
  return images;
}

// Para las pruebas: un S3 de mentira (o null para volver a leer las variables)
export function setPhotoStorageForTests(
  value: { client: S3Client; bucket: string } | null,
) {
  images = value;
}

// ---- Subir ----

const PHOTO_MAX_BYTES = 3 * 1024 * 1024;
const THUMB_MAX_BYTES = 300 * 1024;
const CACHE = 'private, max-age=3600';

export interface UploadTicket {
  key: string;
  photo: { url: string; fields: Record<string, string> };
  thumb: { url: string; fields: Record<string, string> };
}

// Permiso firmado (10 minutos) para subir la foto y su miniatura directo a
// Amazon: solo esa llave, solo JPEG y con tamaño máximo.
export async function photoUploadTicket(key: string): Promise<UploadTicket> {
  const { client, bucket: Bucket } = bucket();
  const post = (Key: string, max: number) =>
    createPresignedPost(client, {
      Bucket,
      Key,
      Conditions: [
        ['content-length-range', 1, max],
        ['eq', '$Content-Type', 'image/jpeg'],
        ['eq', '$Cache-Control', CACHE],
      ],
      Fields: { 'Content-Type': 'image/jpeg', 'Cache-Control': CACHE },
      Expires: 600,
    });
  const [photo, thumb] = await Promise.all([
    post(key, PHOTO_MAX_BYTES),
    post(thumbKeyOf(key), THUMB_MAX_BYTES),
  ]);
  return { key, photo, thumb };
}

// ---- Ver ----

const HOUR = 3600 * 1000;

// Dirección firmada para ver una foto. Se firma "a la hora en punto" (o al
// momento en que se subió, si fue después): durante esa hora la dirección es
// la misma y el navegador no la vuelve a bajar; si la foto se reemplaza, la
// dirección cambia y no sale la vieja. Vence a las 2 horas de firmada.
// Con CloudFront (photo-cdn.ts) la dirección es de CloudFront, con las mismas
// reglas; sin él, de S3.
export async function photoViewUrl(
  key: string | null | undefined,
  uploadedAt?: Date | string | null,
): Promise<string | null> {
  if (!isS3Key(key)) return null;
  const hourStart = Math.floor(Date.now() / HOUR) * HOUR;
  const uploaded = uploadedAt
    ? Math.floor(new Date(uploadedAt).getTime() / 1000) * 1000
    : 0;
  const signingDate = new Date(
    Math.max(hourStart, Number.isFinite(uploaded) ? uploaded : 0),
  );
  const cdn = photoCdn();
  if (cdn) return cloudFrontUrl(cdn, key, signingDate.getTime() + 2 * HOUR);
  const { client, bucket: Bucket } = bucket();
  return getSignedUrl(client, new GetObjectCommand({ Bucket, Key: key }), {
    expiresIn: 2 * 3600,
    signingDate,
  });
}

export const photoThumbUrl = (
  key: string | null | undefined,
  uploadedAt?: Date | string | null,
) =>
  isS3Key(key)
    ? photoViewUrl(thumbKeyOf(key), uploadedAt)
    : Promise.resolve(null);

// ---- Buscar y borrar ----

// Cuáles de estas llaves ya tienen foto en Amazon (para reconectar fotos por
// cédula). Muchas a la vez: se lista la carpeta; pocas: se pregunta una a una.
export async function existingPhotoKeys(keys: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  if (keys.length === 0) return found;
  const { client, bucket: Bucket } = bucket();
  if (keys.length > 100) {
    const prefixes = [
      ...new Set(keys.map((k) => k.slice(0, k.lastIndexOf('/') + 1))),
    ];
    const wanted = new Set(keys);
    for (const Prefix of prefixes) {
      let ContinuationToken: string | undefined;
      do {
        const res = await client.send(
          new ListObjectsV2Command({ Bucket, Prefix, ContinuationToken }),
        );
        for (const o of res.Contents ?? [])
          if (o.Key && wanted.has(o.Key)) found.add(o.Key);
        ContinuationToken = res.IsTruncated
          ? res.NextContinuationToken
          : undefined;
      } while (ContinuationToken);
    }
    return found;
  }
  for (let i = 0; i < keys.length; i += 10) {
    await Promise.all(
      keys.slice(i, i + 10).map(async (Key) => {
        try {
          await client.send(new HeadObjectCommand({ Bucket, Key }));
          found.add(Key);
        } catch (err) {
          const status = (err as { $metadata?: { httpStatusCode?: number } })
            .$metadata?.httpStatusCode;
          if (status !== 404) throw err;
        }
      }),
    );
  }
  return found;
}

// Los bytes de una foto (ej. para ponerla en el PDF de la ficha, que se arma
// en el navegador): la miniatura si está, si no la grande. null si no está.
export async function readPhoto(key: string, maxBytes = 3 * 1024 * 1024): Promise<Buffer | null> {
  if (!isS3Key(key)) return null;
  const { client, bucket: Bucket } = bucket();
  for (const Key of [thumbKeyOf(key), key]) {
    try {
      const out = await client.send(new GetObjectCommand({ Bucket, Key }));
      if (!out.Body) continue;
      const bytes = Buffer.from(await out.Body.transformToByteArray());
      if (bytes.length > 0 && bytes.length <= maxBytes) return bytes;
    } catch (err) {
      const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
      if (status !== 404 && (err as { name?: string })?.name !== 'NoSuchKey') throw err;
    }
  }
  return null;
}

// Copia una foto y su miniatura a otro camino, dentro del mismo bucket (ej.
// al integrar una campaña en otra: cada campaña tiene sus propios archivos,
// así borrar una no le quita la foto a la otra). Si la miniatura no está, se
// copia solo la grande. false si la foto ya no está en Amazon.
export async function copyPhoto(fromKey: string, toKey: string): Promise<boolean> {
  if (!isS3Key(fromKey) || !isS3Key(toKey))
    throw new Error(`Camino inválido para copiar: ${fromKey} → ${toKey}`);
  const { client, bucket: Bucket } = bucket();
  const copy = async (from: string, to: string) => {
    try {
      await client.send(
        new CopyObjectCommand({
          Bucket,
          Key: to,
          CopySource: `${Bucket}/${from}`,
          ContentType: 'image/jpeg',
          CacheControl: CACHE,
          MetadataDirective: 'REPLACE',
        }),
      );
      return true;
    } catch (err) {
      const status = (err as { $metadata?: { httpStatusCode?: number } })
        ?.$metadata?.httpStatusCode;
      if (status === 404 || (err as { name?: string })?.name === 'NoSuchKey')
        return false;
      throw err;
    }
  };
  if (!(await copy(fromKey, toKey))) return false;
  await copy(thumbKeyOf(fromKey), thumbKeyOf(toKey));
  return true;
}

// Borra una foto y su miniatura (ej. el Líder quita la foto de un afiliado):
// así no vuelve sola si el afiliado se borra y se sube de nuevo (ver
// reconnectPhotos en affiliates.service). Con versiones en el bucket, Amazon
// guarda la anterior unos días (regla de limpieza del bucket).
export async function deletePhoto(key: string): Promise<void> {
  if (!isS3Key(key)) throw new Error(`Camino inválido para borrar: ${key}`);
  const { client, bucket: Bucket } = bucket();
  await client.send(
    new DeleteObjectsCommand({
      Bucket,
      Delete: {
        Objects: [{ Key: key }, { Key: thumbKeyOf(key) }],
        Quiet: true,
      },
    }),
  );
}

// Borra todo lo que esté bajo un camino (ej. las fotos de una campaña
// eliminada). Con versiones en el bucket, Amazon guarda la anterior unos
// días (regla de limpieza del bucket) por si hiciera falta recuperarla.
export async function deletePhotoPrefix(prefix: string): Promise<number> {
  if (!/^c\d+\/$/.test(prefix))
    throw new Error(`Camino inválido para borrar: ${prefix}`);
  const { client, bucket: Bucket } = bucket();
  let deleted = 0;
  let ContinuationToken: string | undefined;
  do {
    const res = await client.send(
      new ListObjectsV2Command({ Bucket, Prefix: prefix, ContinuationToken }),
    );
    const Objects = (res.Contents ?? [])
      .filter((o) => o.Key)
      .map((o) => ({ Key: o.Key! }));
    if (Objects.length > 0) {
      await client.send(
        new DeleteObjectsCommand({ Bucket, Delete: { Objects, Quiet: true } }),
      );
      deleted += Objects.length;
    }
    ContinuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (ContinuationToken);
  return deleted;
}
