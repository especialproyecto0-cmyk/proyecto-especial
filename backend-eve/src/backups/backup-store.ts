import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import { BACKUP_ID_PATTERN, BackupMeta, errorText } from './backup-format.js';

// Dónde quedan guardados los respaldos. En Railway: Amazon S3 (fuera de
// Railway, así un problema con la base o con Railway no se lleva también los
// respaldos). En pruebas: una carpeta del disco.
export interface BackupStore {
  readonly name: 's3' | 'local';
  save(meta: BackupMeta, data: Buffer): Promise<BackupMeta>;
  list(): Promise<BackupMeta[]>;
  read(meta: BackupMeta): Promise<Buffer>;
  remove(meta: BackupMeta): Promise<void>;
  // Otro almacén dentro de este, aparte (ej. 'subidos': los que se suben
  // desde el computador). Lo que guarde no aparece en la lista de este.
  child(name: string): BackupStore;
}

// ---- Carpeta del disco ----

export class LocalBackupStore implements BackupStore {
  readonly name = 'local' as const;
  constructor(private readonly dir: string) {}

  child(name: string): BackupStore {
    return new LocalBackupStore(join(this.dir, name));
  }

  async save(meta: BackupMeta, data: Buffer): Promise<BackupMeta> {
    const saved = { ...meta, bytes: data.length, parts: 1 };
    await mkdir(this.dir, { recursive: true });
    await writeFile(join(this.dir, `${meta.id}.gz`), data);
    await writeFile(join(this.dir, `${meta.id}.json`), JSON.stringify(saved));
    return saved;
  }

  async list(): Promise<BackupMeta[]> {
    const files = await readdir(this.dir).catch(() => [] as string[]);
    const metas: BackupMeta[] = [];
    for (const f of files.filter((name) => name.endsWith('.json'))) {
      const id = f.slice(0, -5);
      if (!BACKUP_ID_PATTERN.test(id) || !files.includes(`${id}.gz`)) continue;
      metas.push(
        JSON.parse(await readFile(join(this.dir, f), 'utf8')) as BackupMeta,
      );
    }
    return metas;
  }

  read(meta: BackupMeta): Promise<Buffer> {
    return readFile(join(this.dir, `${safeId(meta.id)}.gz`));
  }

  async remove(meta: BackupMeta): Promise<void> {
    await rm(join(this.dir, `${safeId(meta.id)}.gz`), { force: true });
    await rm(join(this.dir, `${safeId(meta.id)}.json`), { force: true });
  }
}

function safeId(id: string): string {
  if (!BACKUP_ID_PATTERN.test(id)) throw new Error(`Respaldo inválido: ${id}`);
  return id;
}

// ---- Amazon S3 ----

// Cada respaldo es una carpeta <id>/ en el bucket de respaldos (eve-backup-db):
// respaldo.gz con los datos y datos.json con lo que muestra la lista (fecha,
// tipo, campañas). datos.json se sube al final: un respaldo a medio subir no
// aparece en la lista. El bucket tiene versiones y bloqueo de objetos (Object
// Lock): aunque algo se borre, Amazon guarda la copia hasta que vence.
const DATA_FILE = 'respaldo.gz';
const META_FILE = 'datos.json';

// prefix: para un almacén aparte dentro del mismo bucket (ver child), ej.
// 'subidos/' — sus carpetas quedan subidos/<id>/ y no salen en la lista del
// principal (que solo toma <id>/ con nombre de respaldo).
export class S3BackupStore implements BackupStore {
  readonly name = 's3' as const;
  constructor(
    private readonly client: S3Client,
    private readonly bucket: string,
    private readonly prefix = '',
  ) {}

  child(name: string): BackupStore {
    return new S3BackupStore(this.client, this.bucket, `${this.prefix}${name}/`);
  }

  async save(meta: BackupMeta, data: Buffer): Promise<BackupMeta> {
    const saved = { ...meta, bytes: data.length, parts: 1 };
    const id = this.prefix + safeId(meta.id);
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: `${id}/${DATA_FILE}`,
          Body: data,
          ContentType: 'application/gzip',
        }),
      );
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: `${id}/${META_FILE}`,
          Body: JSON.stringify(saved),
          ContentType: 'application/json',
        }),
      );
    } catch (err) {
      await this.remove(saved).catch(() => undefined);
      throw new Error(`Amazon no recibió el respaldo: ${errorText(err)}`);
    }
    return saved;
  }

  async list(): Promise<BackupMeta[]> {
    const keys = new Set<string>();
    let ContinuationToken: string | undefined;
    do {
      const res = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: this.prefix || undefined,
          ContinuationToken,
        }),
      );
      for (const o of res.Contents ?? []) if (o.Key) keys.add(o.Key);
      ContinuationToken = res.IsTruncated
        ? res.NextContinuationToken
        : undefined;
    } while (ContinuationToken);

    const ids = [...keys]
      .filter((k) => k.startsWith(this.prefix) && k.endsWith(`/${META_FILE}`))
      .map((k) => k.slice(this.prefix.length, -META_FILE.length - 1))
      .filter(
        (id) =>
          BACKUP_ID_PATTERN.test(id) &&
          keys.has(`${this.prefix}${id}/${DATA_FILE}`),
      );
    const metas: BackupMeta[] = [];
    for (let i = 0; i < ids.length; i += 10) {
      const batch = await Promise.all(
        ids.slice(i, i + 10).map(async (id) => {
          try {
            const res = await this.client.send(
              new GetObjectCommand({
                Bucket: this.bucket,
                Key: `${this.prefix}${id}/${META_FILE}`,
              }),
            );
            const meta = JSON.parse(
              (await res.Body?.transformToString()) ?? '',
            ) as BackupMeta;
            return meta.id === id ? meta : null;
          } catch {
            return null; // un datos.json dañado no tumba la lista
          }
        }),
      );
      metas.push(...batch.filter((m): m is BackupMeta => m !== null));
    }
    return metas;
  }

  async read(meta: BackupMeta): Promise<Buffer> {
    try {
      const res = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: `${this.prefix}${safeId(meta.id)}/${DATA_FILE}`,
        }),
      );
      return Buffer.from((await res.Body?.transformToByteArray()) ?? []);
    } catch (err) {
      throw new Error(
        `No se pudo descargar el respaldo de Amazon (${errorText(err)})`,
      );
    }
  }

  async remove(meta: BackupMeta): Promise<void> {
    const id = this.prefix + safeId(meta.id);
    await this.client.send(
      new DeleteObjectsCommand({
        Bucket: this.bucket,
        Delete: {
          Objects: [
            { Key: `${id}/${META_FILE}` },
            { Key: `${id}/${DATA_FILE}` },
          ],
          Quiet: true,
        },
      }),
    );
  }
}
