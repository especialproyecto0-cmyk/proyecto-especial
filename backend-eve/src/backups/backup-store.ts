import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  BACKUP_ID_PATTERN,
  BackupMeta,
  errorText,
  splitIntoParts,
} from './backup-format.js';

// Dónde quedan guardados los respaldos. En Railway: Cloudinary (fuera de
// Railway, así un problema con la base o con Railway no se lleva también los
// respaldos). En pruebas: una carpeta del disco.
export interface BackupStore {
  readonly name: 'cloudinary' | 'local';
  save(meta: BackupMeta, data: Buffer): Promise<BackupMeta>;
  list(): Promise<BackupMeta[]>;
  read(meta: BackupMeta): Promise<Buffer>;
  remove(meta: BackupMeta): Promise<void>;
}

// ---- Carpeta del disco ----

export class LocalBackupStore implements BackupStore {
  readonly name = 'local' as const;
  constructor(private readonly dir: string) {}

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

// ---- Cloudinary ----

// Cada respaldo es una carpeta eve-respaldos/<id>/ con partes de 9 MB (el
// plan gratis no recibe archivos de más de 10 MB), como archivos "raw"
// privados (authenticated): nadie los puede abrir con el enlace a secas.
// Los datos para listarlo (fecha, tipo, campañas) van en el contexto de la
// primera parte, así la lista no necesita descargar nada.
export const CLOUDINARY_BACKUP_FOLDER = 'eve-respaldos';
const PART_SIZE = 9 * 1024 * 1024;
const CONTEXT_MAX = 900;

type Cloudinary = typeof import('cloudinary').v2;

interface CloudinaryResource {
  public_id: string;
  bytes: number;
  context?: { custom?: Record<string, string> };
}

const partName = (id: string, n: number) =>
  `${CLOUDINARY_BACKUP_FOLDER}/${id}/parte-${String(n).padStart(3, '0')}`;

// El contexto de Cloudinary tiene un límite de tamaño: si son muchas
// campañas, se guardan las que quepan (el archivo trae todas).
export function compactMetaForContext(meta: BackupMeta): string {
  const campaigns = [...meta.campaigns];
  let text = JSON.stringify({ ...meta, campaigns });
  while (text.length > CONTEXT_MAX && campaigns.length > 0) {
    campaigns.pop();
    text = JSON.stringify({
      ...meta,
      campaigns,
      moreCampaigns: meta.campaigns.length - campaigns.length,
    });
  }
  return text;
}

export class CloudinaryBackupStore implements BackupStore {
  readonly name = 'cloudinary' as const;
  constructor(private readonly cloudinary: Cloudinary) {}

  async save(meta: BackupMeta, data: Buffer): Promise<BackupMeta> {
    const parts = splitIntoParts(data, PART_SIZE);
    const saved = { ...meta, bytes: data.length, parts: parts.length };
    // Primero las partes 2..N y al final la 1 (la que lleva los datos): un
    // respaldo a medio subir no aparece en la lista.
    const order = [...parts.keys()].slice(1).concat(0);
    try {
      for (const i of order) {
        await this.upload(
          partName(meta.id, i + 1),
          parts[i],
          i === 0 ? { eve: compactMetaForContext(saved) } : undefined,
        );
      }
    } catch (err) {
      await this.remove(saved).catch(() => undefined);
      throw err;
    }
    return saved;
  }

  private upload(
    publicId: string,
    data: Buffer,
    context?: Record<string, string>,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const stream = this.cloudinary.uploader.upload_stream(
        {
          resource_type: 'raw',
          type: 'authenticated',
          public_id: publicId,
          overwrite: true,
          ...(context ? { context } : {}),
        },
        (error) =>
          error
            ? reject(
                new Error(error.message ?? 'Cloudinary no recibió el respaldo'),
              )
            : resolve(),
      );
      stream.end(data);
    });
  }

  async list(): Promise<BackupMeta[]> {
    const resources: CloudinaryResource[] = [];
    let cursor: string | undefined;
    do {
      const res = (await this.cloudinary.api.resources({
        resource_type: 'raw',
        type: 'authenticated',
        prefix: `${CLOUDINARY_BACKUP_FOLDER}/`,
        context: true,
        max_results: 500,
        ...(cursor ? { next_cursor: cursor } : {}),
      })) as { resources: CloudinaryResource[]; next_cursor?: string };
      resources.push(...res.resources);
      cursor = res.next_cursor;
    } while (cursor);

    const partsById = new Map<string, number>();
    for (const r of resources) {
      const id = r.public_id.split('/')[1];
      partsById.set(id, (partsById.get(id) ?? 0) + 1);
    }
    const metas: BackupMeta[] = [];
    for (const r of resources) {
      const raw = r.context?.custom?.eve;
      if (!raw || !r.public_id.endsWith('/parte-001')) continue;
      try {
        const meta = JSON.parse(raw) as BackupMeta;
        // Sin todas sus partes, no se ofrece (no se podría restaurar).
        if (
          BACKUP_ID_PATTERN.test(meta.id) &&
          partsById.get(meta.id) === meta.parts
        )
          metas.push(meta);
      } catch {
        // contexto que no es nuestro: se ignora
      }
    }
    return metas;
  }

  async read(meta: BackupMeta): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for (let n = 1; n <= meta.parts; n++)
      chunks.push(await this.download(partName(safeId(meta.id), n)));
    return Buffer.concat(chunks);
  }

  // Descarga firmada por la API (la forma de bajar archivos privados): no
  // depende de las restricciones de entrega de la cuenta. Si falla, la URL
  // firmada de siempre (la misma que usan las fotos).
  private async download(publicId: string): Promise<Buffer> {
    const urls = [
      this.cloudinary.utils.private_download_url(publicId, '', {
        resource_type: 'raw',
        type: 'authenticated',
        expires_at: Math.floor(Date.now() / 1000) + 600,
      }),
      this.cloudinary.url(publicId, {
        resource_type: 'raw',
        type: 'authenticated',
        sign_url: true,
        secure: true,
      }),
    ];
    let lastError = '';
    for (const url of urls) {
      try {
        const res = await fetch(url);
        if (res.ok) return Buffer.from(await res.arrayBuffer());
        lastError = `HTTP ${res.status}`;
      } catch (err) {
        lastError = errorText(err);
      }
    }
    throw new Error(
      `No se pudo descargar el respaldo de Cloudinary (${lastError})`,
    );
  }

  async remove(meta: BackupMeta): Promise<void> {
    await this.cloudinary.api.delete_resources_by_prefix(
      `${CLOUDINARY_BACKUP_FOLDER}/${safeId(meta.id)}/`,
      {
        resource_type: 'raw',
        type: 'authenticated',
      },
    );
  }
}
