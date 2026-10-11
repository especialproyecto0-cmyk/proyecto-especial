import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { createS3Client, s3Settings, type S3Settings } from './s3-settings.js';
import { explainS3Error } from './s3-errors.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { countLegacyPhotoPaths, legacyTotal } from './legacy-photo-paths.js';

export interface S3CheckStep {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface S3CheckResult {
  ok: boolean;
  region: string;
  imagesBucket: string;
  backupsBucket: string;
  steps: S3CheckStep[];
}

// Los archivos de prueba van en pruebas/ (nunca se mezclan con fotos ni
// respaldos de verdad) y se borran al terminar.
const TEST_PREFIX = 'pruebas/';
const BROWSER_KEY = /^pruebas\/navegador-[0-9a-z-]+\.png$/;
const BROWSER_MAX_BYTES = 200_000;

const stamp = () =>
  `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomBytes(3).toString('hex')}`.toLowerCase();

// Subir, leer y borrar un archivito en un bucket: si algo falla, dice en
// qué paso y qué revisar.
export async function checkBucket(
  client: S3Client,
  bucket: string,
  label: string,
): Promise<S3CheckStep> {
  const key = `${TEST_PREFIX}servidor-${stamp()}.txt`;
  const body = `Prueba de conexión de EVE (${new Date().toISOString()})`;
  const step = (ok: boolean, detail: string): S3CheckStep => ({
    id: `bucket:${bucket}`,
    label,
    ok,
    detail,
  });
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentType: 'text/plain; charset=utf-8',
      }),
    );
  } catch (err) {
    return step(false, `No se pudo subir: ${explainS3Error(err, bucket)}`);
  }
  try {
    const res = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: key }),
    );
    const read = await res.Body?.transformToString();
    if (read !== body)
      return step(false, 'Se subió, pero al leerlo no volvió igual.');
  } catch (err) {
    return step(
      false,
      `Se subió, pero no se pudo leer: ${explainS3Error(err, bucket)}`,
    );
  }
  try {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  } catch (err) {
    return step(
      false,
      `Se subió y se leyó, pero no se pudo borrar: ${explainS3Error(err, bucket)}`,
    );
  }
  return step(true, 'Subió, leyó y borró un archivo de prueba.');
}

// Prueba de conexión con Amazon S3 (Super Admin): las variables de Railway,
// y subir/leer/borrar en los dos buckets desde el servidor. La parte del
// navegador (CORS) va aparte: browserTicket + browserVerify.
@Injectable()
export class S3CheckService {
  constructor(@Optional() private readonly tenancy?: TenancyService) {}

  // protected: las pruebas usan otras variables u otro cliente
  protected settings(): S3Settings {
    return s3Settings();
  }

  protected client(settings: S3Settings): S3Client {
    return createS3Client(settings);
  }

  async serverCheck(): Promise<S3CheckResult> {
    const settings = this.settings();
    const result = (steps: S3CheckStep[]): S3CheckResult => ({
      ok: steps.every((s) => s.ok),
      region: settings.region,
      imagesBucket: settings.imagesBucket,
      backupsBucket: settings.backupsBucket,
      steps,
    });
    const config: S3CheckStep = {
      id: 'config',
      label: 'Variables en Railway',
      ok: settings.missing.length === 0,
      detail:
        settings.missing.length === 0
          ? `Región ${settings.region}, buckets «${settings.imagesBucket}» y «${settings.backupsBucket}».`
          : `Faltan en Railway: ${settings.missing.join(', ')}.`,
    };
    if (!config.ok) return result([config]);

    const client = this.client(settings);
    const steps = [
      config,
      await checkBucket(
        client,
        settings.imagesBucket,
        `Fotos («${settings.imagesBucket}»)`,
      ),
      await checkBucket(
        client,
        settings.backupsBucket,
        `Respaldos («${settings.backupsBucket}»)`,
      ),
    ];
    if (this.tenancy) steps.push(await this.legacyStep());
    return result(steps);
  }

  // En la base no debe quedar ninguna ruta de Cloudinary (se borran solas al
  // arrancar el servidor; ver legacy-photo-cleanup.ts).
  private async legacyStep(): Promise<S3CheckStep> {
    const label = 'Rutas viejas de Cloudinary en la base';
    const left: string[] = [];
    await this.tenancy!.forEachCampaign(async (campaign) => {
      const counts = await countLegacyPhotoPaths(
        this.tenancy!.currentDataSource().manager,
      );
      if (legacyTotal(counts) > 0)
        left.push(`«${campaign.name}»: ${legacyTotal(counts)}`);
    });
    return left.length === 0
      ? {
          id: 'legacy',
          label,
          ok: true,
          detail: 'Ninguna: todas las fotos apuntan a Amazon.',
        }
      : {
          id: 'legacy',
          label,
          ok: false,
          detail: `Quedan en ${left.join(', ')}. Se borran solas al reiniciar el servidor.`,
        };
  }

  // Permiso firmado para que el navegador suba una imagencita de prueba
  // directo a Amazon — si el CORS del bucket no deja, falla en el navegador.
  async browserTicket(): Promise<{
    url: string;
    fields: Record<string, string>;
    key: string;
  }> {
    const settings = this.settings();
    if (settings.missing.length > 0) {
      throw new BadRequestException(
        `Faltan en Railway: ${settings.missing.join(', ')}.`,
      );
    }
    const key = `${TEST_PREFIX}navegador-${stamp()}.png`;
    const { url, fields } = await createPresignedPost(this.client(settings), {
      Bucket: settings.imagesBucket,
      Key: key,
      Conditions: [
        ['content-length-range', 1, BROWSER_MAX_BYTES],
        ['eq', '$Content-Type', 'image/png'],
      ],
      Fields: { 'Content-Type': 'image/png' },
      Expires: 300,
    });
    return { url, fields, key };
  }

  // Después de la subida desde el navegador: ¿llegó? Y se borra.
  async browserVerify(key: string): Promise<{ ok: boolean; detail: string }> {
    if (!BROWSER_KEY.test(String(key ?? '')))
      throw new BadRequestException('Archivo de prueba inválido');
    const settings = this.settings();
    if (settings.missing.length > 0) {
      throw new BadRequestException(
        `Faltan en Railway: ${settings.missing.join(', ')}.`,
      );
    }
    const client = this.client(settings);
    try {
      await client.send(
        new HeadObjectCommand({ Bucket: settings.imagesBucket, Key: key }),
      );
    } catch (err) {
      return {
        ok: false,
        detail: `El navegador dijo que subió, pero Amazon no la tiene: ${explainS3Error(err, settings.imagesBucket)}`,
      };
    }
    try {
      await client.send(
        new DeleteObjectCommand({ Bucket: settings.imagesBucket, Key: key }),
      );
    } catch (err) {
      return {
        ok: false,
        detail: `Subió desde el navegador, pero no se pudo borrar: ${explainS3Error(err, settings.imagesBucket)}`,
      };
    }
    return {
      ok: true,
      detail:
        'El navegador subió una imagen de prueba directo a Amazon (el CORS está bien).',
    };
  }
}
