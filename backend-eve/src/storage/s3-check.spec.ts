import { describe, it, expect, vi } from 'vitest';
import type { S3Client } from '@aws-sdk/client-s3';
import { generateKeyPairSync } from 'node:crypto';
import {
  checkBucket,
  explainCdnAnswer,
  S3CheckService,
} from './s3-check.service.js';
import { readPhotoCdn } from './photo-cdn.js';
import { s3Settings, type S3Settings } from './s3-settings.js';
import { explainS3Error } from './s3-errors.js';
import type { TenancyService } from '../tenancy/tenancy.service.js';

const ENV = {
  AWS_ACCESS_KEY_ID: 'AKIA',
  AWS_SECRET_ACCESS_KEY: 'secreta',
  AWS_REGION: 'us-east-2',
  S3_BUCKET_IMAGENES: 'eve-imagenes',
  S3_BUCKET_RESPALDOS: 'eve-backup-db',
};

const awsError = (name: string, status?: number) =>
  Object.assign(new Error(name), {
    name,
    $metadata: { httpStatusCode: status },
  });

// Un S3 de mentira: guarda lo que se sube y falla donde se le diga.
function fakeClient(failOn: Record<string, Error> = {}) {
  const store = new Map<string, string>();
  const send = vi.fn(
    async (cmd: {
      constructor: { name: string };
      input: { Bucket: string; Key: string; Body?: string };
    }) => {
      const op = cmd.constructor.name;
      const key = `${cmd.input.Bucket}/${cmd.input.Key}`;
      const fail = failOn[`${op}:${cmd.input.Bucket}`] ?? failOn[op];
      if (fail) throw fail;
      if (op === 'PutObjectCommand') store.set(key, String(cmd.input.Body));
      if (op === 'GetObjectCommand')
        return { Body: { transformToString: async () => store.get(key) } };
      if (op === 'DeleteObjectCommand') store.delete(key);
      return {};
    },
  );
  return { send, store } as unknown as S3Client & {
    send: typeof send;
    store: Map<string, string>;
  };
}

class TestService extends S3CheckService {
  constructor(
    private readonly env: NodeJS.ProcessEnv,
    private readonly fake: S3Client,
    tenancy?: TenancyService,
  ) {
    super(tenancy);
  }
  protected settings(): S3Settings {
    return s3Settings(this.env);
  }
  protected client(): S3Client {
    return this.fake;
  }
}

describe('Amazon S3 — prueba de conexión', () => {
  it('dice qué variables faltan en Railway, sin mostrar valores', () => {
    expect(s3Settings(ENV).missing).toEqual([]);
    expect(
      s3Settings({ ...ENV, AWS_REGION: ' ', AWS_SECRET_ACCESS_KEY: undefined })
        .missing,
    ).toEqual(['AWS_SECRET_ACCESS_KEY', 'AWS_REGION']);
  });

  it('sube, lee y borra en los dos buckets; sin dejar nada', async () => {
    const client = fakeClient();
    const result = await new TestService(ENV, client).serverCheck();
    expect(result.ok).toBe(true);
    expect(result.steps.map((s) => [s.id, s.ok])).toEqual([
      ['config', true],
      ['bucket:eve-imagenes', true],
      ['bucket:eve-backup-db', true],
    ]);
    expect(client.store.size).toBe(0);
    for (const call of client.send.mock.calls)
      expect(call[0].input.Key).toMatch(/^pruebas\/servidor-/);
  });

  it('avisa si en la base quedan rutas de fotos de Cloudinary', async () => {
    // Dos campañas: la primera ya limpia, la segunda con 2 fotos de afiliado y 1 de ronda
    const counts = [
      { affiliates: '0', visits: '0', rounds: '0' },
      { affiliates: '2', visits: '0', rounds: '1' },
    ];
    let current = 0;
    const tenancy = {
      forEachCampaign: async (
        fn: (c: { id: number; name: string }) => Promise<void>,
      ) => {
        for (const [i, name] of ['Campaña A', 'Campaña B'].entries()) {
          current = i;
          await fn({ id: i + 1, name });
        }
      },
      currentDataSource: () => ({
        manager: { query: async () => [counts[current]] },
      }),
    } as unknown as TenancyService;

    const dirty = await new TestService(
      ENV,
      fakeClient(),
      tenancy,
    ).serverCheck();
    expect(dirty.ok).toBe(false);
    expect(dirty.steps.at(-1)).toMatchObject({ id: 'legacy', ok: false });
    expect(dirty.steps.at(-1)!.detail).toContain('«Campaña B»: 3');
    expect(dirty.steps.at(-1)!.detail).not.toContain('Campaña A');

    counts[1] = { affiliates: '0', visits: '0', rounds: '0' };
    const clean = await new TestService(
      ENV,
      fakeClient(),
      tenancy,
    ).serverCheck();
    expect(clean.ok).toBe(true);
    expect(clean.steps.at(-1)).toMatchObject({ id: 'legacy', ok: true });
  });

  it('si faltan variables no intenta conectarse', async () => {
    const client = fakeClient();
    const result = await new TestService(
      { ...ENV, S3_BUCKET_RESPALDOS: '' },
      client,
    ).serverCheck();
    expect(result.ok).toBe(false);
    expect(result.steps).toEqual([
      expect.objectContaining({
        id: 'config',
        ok: false,
        detail: 'Faltan en Railway: S3_BUCKET_RESPALDOS.',
      }),
    ]);
    expect(client.send).not.toHaveBeenCalled();
  });

  it('dice en qué paso y qué revisar', async () => {
    const client = fakeClient({
      'PutObjectCommand:eve-backup-db': awsError('NoSuchBucket', 404),
      DeleteObjectCommand: awsError('AccessDenied', 403),
    });
    const step = await checkBucket(client, 'eve-backup-db', 'Respaldos');
    expect(step.ok).toBe(false);
    expect(step.detail).toBe(
      'No se pudo subir: No existe «eve-backup-db»: revisa el nombre en S3_BUCKET_IMAGENES / S3_BUCKET_RESPALDOS.',
    );
    const other = await checkBucket(client, 'eve-imagenes', 'Fotos');
    expect(other.detail).toMatch(
      /^Se subió y se leyó, pero no se pudo borrar: Amazon negó el permiso sobre «eve-imagenes»/,
    );
  });

  it('traduce los errores de Amazon a qué revisar', () => {
    expect(explainS3Error(awsError('InvalidAccessKeyId', 403))).toMatch(
      /AWS_ACCESS_KEY_ID/,
    );
    expect(explainS3Error(awsError('SignatureDoesNotMatch', 403))).toMatch(
      /AWS_SECRET_ACCESS_KEY/,
    );
    expect(explainS3Error(awsError('PermanentRedirect', 301), 'b')).toMatch(
      /otra región/,
    );
    expect(explainS3Error(awsError('Raro', 301), 'b')).toMatch(/us-east-2/);
    expect(
      explainS3Error(Object.assign(new Error('x'), { code: 'ENOTFOUND' })),
    ).toMatch(/No se pudo conectar/);
    expect(explainS3Error(awsError('Otro', 500))).toBe(
      'Amazon respondió un error (Otro): Otro',
    );
  });

  it('la verificación del navegador solo acepta su archivo de prueba, y lo borra', async () => {
    const client = fakeClient();
    const service = new TestService(ENV, client);
    await expect(service.browserVerify('c1/afiliados/123.jpg')).rejects.toThrow(
      'Archivo de prueba inválido',
    );
    await expect(
      service.browserVerify(
        'pruebas/navegador-2026-10-11t19-55-25-611z-316a2c.png',
      ),
    ).resolves.toEqual({
      ok: true,
      detail: expect.stringMatching(/el CORS está bien/),
    });
    expect(client.send.mock.calls.map((c) => c[0].constructor.name)).toEqual([
      'HeadObjectCommand',
      'DeleteObjectCommand',
    ]);
  });
});

describe('CloudFront — prueba de conexión', () => {
  const pem = generateKeyPairSync('rsa', { modulusLength: 2048 })
    .privateKey.export({ type: 'pkcs8', format: 'pem' })
    .toString();
  const CDN_ENV = {
    CLOUDFRONT_DOMAIN: 'd111111abcdef8.cloudfront.net',
    CLOUDFRONT_KEY_PAIR_ID: 'KPRUEBA123456',
    CLOUDFRONT_PRIVATE_KEY: pem,
  };

  // CloudFront de mentira: con firma entrega lo que hay en el bucket de mentira; sin firma responde `unsigned`
  class CdnService extends TestService {
    asked: string[] = [];
    constructor(
      private readonly cdnEnv: NodeJS.ProcessEnv,
      private readonly fakeS3: ReturnType<typeof fakeClient>,
      private readonly answer: {
        signed?: (body: string) => Response;
        unsigned?: number;
        down?: boolean;
      } = {},
    ) {
      super(ENV, fakeS3);
    }
    protected cdnStatus() {
      return readPhotoCdn(this.cdnEnv);
    }
    protected async fetchUrl(url: string): Promise<Response> {
      this.asked.push(url);
      if (this.answer.down)
        throw Object.assign(new Error('x'), { name: 'TimeoutError' });
      const u = new URL(url);
      const body = this.fakeS3.store.get(`eve-imagenes${u.pathname}`) ?? '';
      if (!u.searchParams.has('Signature'))
        return new Response(body, { status: this.answer.unsigned ?? 403 });
      return this.answer.signed?.(body) ?? new Response(body, { status: 200 });
    }
  }

  it('sin CloudFront no aparece el paso (como siempre)', async () => {
    const result = await new CdnService({}, fakeClient()).serverCheck();
    expect(result.steps.map((s) => s.id)).not.toContain('cdn');
  });

  it('con firma entrega el archivo de prueba y sin firma no: bien, y no deja nada en el bucket', async () => {
    const s3 = fakeClient();
    const service = new CdnService(CDN_ENV, s3);
    const result = await service.serverCheck();
    expect(result.ok).toBe(true);
    expect(result.steps.at(-1)).toMatchObject({
      id: 'cdn',
      ok: true,
      detail: expect.stringContaining('«d111111abcdef8.cloudfront.net»'),
    });
    expect(service.asked).toHaveLength(2);
    expect(service.asked[0]).toMatch(
      /^https:\/\/d111111abcdef8\.cloudfront\.net\/pruebas\/cloudfront-[0-9a-z-]+\.txt\?Expires=\d+&Signature=[A-Za-z0-9~_-]+&Key-Pair-Id=KPRUEBA123456$/,
    );
    expect(service.asked[1]).toBe(service.asked[0].split('?')[0]);
    expect(s3.store.size).toBe(0);
  });

  it('si entrega sin firma, lo dice: las fotos quedarían a la vista', async () => {
    const result = await new CdnService(CDN_ENV, fakeClient(), {
      unsigned: 200,
    }).serverCheck();
    expect(result.ok).toBe(false);
    expect(result.steps.at(-1)!.detail).toMatch(
      /SIN firma.*Restrict viewer access/,
    );
  });

  it('dice qué revisar según lo que responda CloudFront', async () => {
    const casos: [(body: string) => Response, RegExp][] = [
      [
        () =>
          new Response(
            '<Error><Code>AccessDenied</Code><HostId>x</HostId></Error>',
            { status: 403 },
          ),
        /Origin access control/,
      ],
      [
        () =>
          new Response('<Error><Code>InvalidKey</Code></Error>', {
            status: 403,
          }),
        /no aceptó la firma/,
      ],
      [
        () => new Response('', { status: 404 }),
        /no encontró el archivo de prueba.*«eve-imagenes»/,
      ],
      [() => new Response('', { status: 502 }), /HTTP 502/],
      [() => new Response('otra cosa', { status: 200 }), /con otro contenido/],
    ];
    for (const [signed, mensaje] of casos) {
      const s3 = fakeClient();
      const result = await new CdnService(CDN_ENV, s3, {
        signed,
      }).serverCheck();
      expect(result.steps.at(-1)).toMatchObject({ id: 'cdn', ok: false });
      expect(result.steps.at(-1)!.detail).toMatch(mensaje);
      expect(s3.store.size).toBe(0);
    }
    expect(explainCdnAnswer(301, '', 'b')).toBe(
      'CloudFront respondió HTTP 301 al pedir el archivo de prueba con firma.',
    );
  });

  it('si no llega a CloudFront o falta una variable, lo dice sin probar de más', async () => {
    const down = await new CdnService(CDN_ENV, fakeClient(), {
      down: true,
    }).serverCheck();
    expect(down.steps.at(-1)!.detail).toMatch(
      /no pudo llegar a «d111111abcdef8\.cloudfront\.net» \(TimeoutError\)/,
    );
    const s3 = fakeClient();
    const service = new CdnService(
      { ...CDN_ENV, CLOUDFRONT_PRIVATE_KEY: '' },
      s3,
    );
    const half = await service.serverCheck();
    expect(half.steps.at(-1)).toMatchObject({
      id: 'cdn',
      ok: false,
      detail:
        'Faltan en Railway: CLOUDFRONT_PRIVATE_KEY. Mientras tanto, las fotos se ven directo desde Amazon S3.',
    });
    expect(service.asked).toEqual([]);
  });
});
