import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'fs';
import { basename, dirname } from 'path';
import { pipeline } from 'stream/promises';
import type { Readable } from 'stream';
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createS3Client, s3Settings } from '../storage/s3-settings.js';

// Censo.DBF y divipol.DBF se guardan también en Amazon (bucket de respaldos,
// carpeta censo/). El disco del servidor en Railway se borra en cada
// despliegue: antes, después de cada actualización de la app el panel decía
// que faltaban los archivos y no dejaba cruzar hasta volver a subirlos. Ahora
// el disco es solo la copia de trabajo: si falta, se baja de Amazon.
// Sin Amazon configurado (pruebas locales) todo sigue solo en disco.

export const CENSUS_S3_PREFIX = 'censo/';

type Store = { client: S3Client; bucket: string };
let store: Store | null | undefined;

function censusStore(): Store | null {
  if (store === undefined) {
    const settings = s3Settings();
    store = settings.missing.length === 0 ? { client: createS3Client(settings), bucket: settings.backupsBucket } : null;
  }
  return store;
}

const keyFor = (localPath: string) => `${CENSUS_S3_PREFIX}${basename(localPath)}`;

const isMissing = (err: unknown) => {
  const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
  return e?.name === 'NoSuchKey' || e?.name === 'NotFound' || e?.$metadata?.httpStatusCode === 404;
};

export type CensusFileInfo = { exists: false } | { exists: true; size: number; updatedAt: Date };

// Sube a Amazon el archivo que acaba de llegar al disco. Devuelve false si
// Amazon no está configurado (queda solo en disco).
export async function saveCensusFile(localPath: string): Promise<boolean> {
  const s3 = censusStore();
  if (!s3) return false;
  await s3.client.send(
    new PutObjectCommand({
      Bucket: s3.bucket,
      Key: keyFor(localPath),
      Body: createReadStream(localPath),
      ContentLength: statSync(localPath).size,
      ContentType: 'application/octet-stream',
    }),
  );
  return true;
}

// El archivo en disco, o lo que hay en Amazon si en disco no está (sin bajarlo).
export async function censusFileInfo(localPath: string): Promise<CensusFileInfo> {
  if (existsSync(localPath)) {
    const stats = statSync(localPath);
    return { exists: true, size: stats.size, updatedAt: stats.mtime };
  }
  const s3 = censusStore();
  if (!s3) return { exists: false };
  try {
    const head = await s3.client.send(new HeadObjectCommand({ Bucket: s3.bucket, Key: keyFor(localPath) }));
    return { exists: true, size: head.ContentLength ?? 0, updatedAt: head.LastModified ?? new Date() };
  } catch (err) {
    if (isMissing(err)) return { exists: false };
    throw err;
  }
}

// Deja el archivo en disco (bajándolo de Amazon si hace falta) y dice si quedó.
// Dos pedidos a la vez del mismo archivo comparten la misma descarga.
const downloads = new Map<string, Promise<boolean>>();

export function ensureCensusFile(localPath: string): Promise<boolean> {
  if (existsSync(localPath)) return Promise.resolve(true);
  const s3 = censusStore();
  if (!s3) return Promise.resolve(false);
  const running = downloads.get(localPath);
  if (running) return running;
  const job = (async () => {
    const partial = `${localPath}.descargando`;
    try {
      const res = await s3.client.send(new GetObjectCommand({ Bucket: s3.bucket, Key: keyFor(localPath) }));
      mkdirSync(dirname(localPath), { recursive: true });
      await pipeline(res.Body as Readable, createWriteStream(partial));
      renameSync(partial, localPath);
      return true;
    } catch (err) {
      rmSync(partial, { force: true });
      if (isMissing(err)) return false;
      throw err;
    } finally {
      downloads.delete(localPath);
    }
  })();
  downloads.set(localPath, job);
  return job;
}
