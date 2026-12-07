import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { generateKeyPairSync, verify, type KeyObject } from 'node:crypto';
import {
  cannedPolicy,
  cloudFrontUrl,
  pemFrom,
  readPhotoCdn,
  setPhotoCdnForTests,
  type PhotoCdn,
} from './photo-cdn.js';
import {
  photoThumbUrl,
  photoViewUrl,
  setPhotoStorageForTests,
} from './photo-storage.js';

// Una llave de mentira, creada para estas pruebas (CloudFront usa RSA de 2048)
let pem = '';
let publicKey: KeyObject;
beforeAll(() => {
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
  pem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  publicKey = pair.publicKey;
});

const env = (extra: Record<string, string> = {}) => ({
  CLOUDFRONT_DOMAIN: 'd111111abcdef8.cloudfront.net',
  CLOUDFRONT_KEY_PAIR_ID: 'KPRUEBA123456',
  CLOUDFRONT_PRIVATE_KEY: pem,
  ...extra,
});

// La firma de CloudFront vuelta a base64 normal
const signatureOf = (url: string) =>
  Buffer.from(
    new URL(url).searchParams
      .get('Signature')!
      .replace(/-/g, '+')
      .replace(/_/g, '=')
      .replace(/~/g, '/'),
    'base64',
  );

afterEach(() => {
  setPhotoCdnForTests(null);
  setPhotoStorageForTests(null);
  vi.useRealTimers();
});

describe('CloudFront para las fotos — las variables', () => {
  it('sin ninguna variable no se usa, y no es un problema', () => {
    expect(readPhotoCdn({})).toEqual({
      cdn: null,
      configured: false,
      problem: '',
    });
  });

  it('con alguna que falte, dice cuáles (y se sigue con S3)', () => {
    const r = readPhotoCdn({ CLOUDFRONT_DOMAIN: 'd1.cloudfront.net' });
    expect(r.cdn).toBeNull();
    expect(r.configured).toBe(true);
    expect(r.problem).toBe(
      'Faltan en Railway: CLOUDFRONT_KEY_PAIR_ID, CLOUDFRONT_PRIVATE_KEY.',
    );
  });

  it('con las tres bien, lista para firmar; el dominio pegado con https:// y / también sirve', () => {
    const r = readPhotoCdn(
      env({ CLOUDFRONT_DOMAIN: ' https://D111111abcdef8.cloudfront.net/ ' }),
    );
    expect(r.problem).toBe('');
    expect(r.cdn?.domain).toBe('d111111abcdef8.cloudfront.net');
    expect(r.cdn?.keyPairId).toBe('KPRUEBA123456');
  });

  it('la llave pegada con «\\n» escritos o con espacios en vez de saltos también sirve', () => {
    const escrita = pem.trim().replace(/\n/g, '\\n');
    const conEspacios = pem.trim().replace(/\n/g, ' ');
    for (const llave of [escrita, conEspacios]) {
      expect(
        readPhotoCdn(env({ CLOUDFRONT_PRIVATE_KEY: llave })).cdn,
      ).not.toBeNull();
      expect(pemFrom(llave)).toContain('-----BEGIN PRIVATE KEY-----\n');
    }
  });

  it('dice qué está mal sin mostrar nunca la llave', () => {
    const casos: [Record<string, string>, RegExp][] = [
      [
        { CLOUDFRONT_DOMAIN: 'https://mi sitio/fotos' },
        /CLOUDFRONT_DOMAIN no es un dominio/,
      ],
      [
        { CLOUDFRONT_KEY_PAIR_ID: 'k-minúscula' },
        /CLOUDFRONT_KEY_PAIR_ID no es el ID/,
      ],
      [
        { CLOUDFRONT_PRIVATE_KEY: pem.slice(0, 200) },
        /CLOUDFRONT_PRIVATE_KEY no se pudo leer/,
      ],
      [
        {
          CLOUDFRONT_PRIVATE_KEY: generateKeyPairSync('ec', {
            namedCurve: 'P-256',
          })
            .privateKey.export({ type: 'pkcs8', format: 'pem' })
            .toString(),
        },
        /debe ser una llave RSA/,
      ],
    ];
    const cuerpo = pem.split('\n')[1];
    for (const [extra, mensaje] of casos) {
      const r = readPhotoCdn(env(extra));
      expect(r.cdn).toBeNull();
      expect(r.problem).toMatch(mensaje);
      expect(r.problem).not.toContain(cuerpo.slice(0, 20));
    }
  });
});

describe('CloudFront para las fotos — firmar', () => {
  const cdn = (): PhotoCdn => readPhotoCdn(env()).cdn!;

  it('firma como pide CloudFront: la política fija con esa dirección y esa hora, en RSA-SHA1', async () => {
    const url = await cloudFrontUrl(
      cdn(),
      'c22/afiliados/3000000001.jpg',
      1_765_000_000_999,
    );
    expect(url).toMatch(
      /^https:\/\/d111111abcdef8\.cloudfront\.net\/c22\/afiliados\/3000000001\.jpg\?Expires=1765000000&Signature=[A-Za-z0-9~_-]+&Key-Pair-Id=KPRUEBA123456$/,
    );
    const policy = cannedPolicy(
      'https://d111111abcdef8.cloudfront.net/c22/afiliados/3000000001.jpg',
      1_765_000_000,
    );
    expect(policy).toBe(
      '{"Statement":[{"Resource":"https://d111111abcdef8.cloudfront.net/c22/afiliados/3000000001.jpg","Condition":{"DateLessThan":{"AWS:EpochTime":1765000000}}}]}',
    );
    expect(
      verify('sha1', Buffer.from(policy), publicKey, signatureOf(url)),
    ).toBe(true);
  });

  it('la misma foto y la misma hora dan la misma dirección (la segunda vez sin volver a firmar)', async () => {
    const c = cdn();
    const a = await cloudFrontUrl(
      c,
      'c22/miniaturas/afiliados/1.jpg',
      1_765_000_000_000,
    );
    expect(
      await cloudFrontUrl(
        c,
        'c22/miniaturas/afiliados/1.jpg',
        1_765_000_000_000,
      ),
    ).toBe(a);
    expect(
      await cloudFrontUrl(
        c,
        'c22/miniaturas/afiliados/1.jpg',
        1_765_003_600_000,
      ),
    ).not.toBe(a);
  });

  it('no firma caminos raros', async () => {
    for (const camino of [
      'c22/../c1/afiliados/1.jpg',
      'c22/afiliados/1.jpg?x=1',
      'c22/a fil.jpg',
      '',
    ]) {
      await expect(
        cloudFrontUrl(cdn(), camino, 1_765_000_000_000),
      ).rejects.toThrow('Camino inválido para firmar');
    }
  });
});

describe('photoViewUrl con CloudFront', () => {
  it('misma dirección durante la hora, nueva si la foto se reemplaza, vence a las 2 horas, sin tocar S3', async () => {
    // Sin variables de Amazon en las pruebas: si fuera por S3, fallaría
    setPhotoCdnForTests(env());
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-11T15:10:00Z'));
    const key = 'c1/afiliados/1001.jpg';
    const subida = '2026-10-01T08:00:00Z';
    const a = await photoViewUrl(key, subida);
    expect(a).toMatch(
      /^https:\/\/d111111abcdef8\.cloudfront\.net\/c1\/afiliados\/1001\.jpg\?Expires=/,
    );
    // 15:00 + 2 h
    expect(new URL(a!).searchParams.get('Expires')).toBe(
      String(Date.parse('2026-10-11T17:00:00Z') / 1000),
    );
    vi.setSystemTime(new Date('2026-10-11T15:50:00Z'));
    expect(await photoViewUrl(key, subida)).toBe(a);
    // reemplazada a las 15:40: dirección nueva que vence a las 17:40
    const nueva = await photoViewUrl(key, '2026-10-11T15:40:00Z');
    expect(nueva).not.toBe(a);
    expect(new URL(nueva!).searchParams.get('Expires')).toBe(
      String(Date.parse('2026-10-11T17:40:00Z') / 1000),
    );
    vi.setSystemTime(new Date('2026-10-11T16:05:00Z'));
    expect(await photoViewUrl(key, subida)).not.toBe(a);
    expect(await photoThumbUrl(key, subida)).toMatch(
      /\.cloudfront\.net\/c1\/miniaturas\/afiliados\/1001\.jpg\?/,
    );
  });

  it('lo que no es una foto de Amazon tampoco se firma con CloudFront', async () => {
    setPhotoCdnForTests(env());
    for (const old of [
      'eve-afiliados/1001',
      'https://res.cloudinary.com/x/1001.jpg',
      'c1/../c2/afiliados/1.jpg',
      null,
    ]) {
      expect(await photoViewUrl(old, null)).toBeNull();
      expect(await photoThumbUrl(old, null)).toBeNull();
    }
  });

  it('con una variable mal, sigue por S3 como siempre', async () => {
    setPhotoCdnForTests(env({ CLOUDFRONT_KEY_PAIR_ID: '' }));
    const fake = {
      client: new (await import('@aws-sdk/client-s3')).S3Client({
        region: 'us-east-2',
        credentials: { accessKeyId: 'AKIAPRUEBA', secretAccessKey: 'secreta' },
      }),
      bucket: 'eve-imagenes',
    };
    setPhotoStorageForTests(fake);
    const url = await photoViewUrl('c1/afiliados/1001.jpg', null);
    expect(url).toContain('X-Amz-Signature=');
    expect(url).not.toContain('cloudfront');
  });
});
