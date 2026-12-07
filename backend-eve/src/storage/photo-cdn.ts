import { Logger } from '@nestjs/common';
import { createPrivateKey, sign, type KeyObject } from 'node:crypto';

// CloudFront delante del bucket de fotos (punto 89 de docs/contexto.md). Con las tres variables, las fotos se ven
// por CloudFront: más cerca de Colombia, con HTTP/2 (las miniaturas de una lista llegan todas a la vez, no de a 6
// como desde S3) y la salida de datos dentro de lo gratis de CloudFront. El bucket sigue cerrado al público:
// CloudFront solo entrega una foto con un enlace firmado por el servidor, uno por foto, igual que hoy con S3.
// Sin las variables, o si alguna está mal, todo sigue directo de S3 como siempre (la revisión de Amazon del Super
// Admin dice por qué). La llave privada nunca se escribe en un registro ni en un mensaje.

export const CDN_VARS = [
  'CLOUDFRONT_DOMAIN',
  'CLOUDFRONT_KEY_PAIR_ID',
  'CLOUDFRONT_PRIVATE_KEY',
] as const;

export interface PhotoCdn {
  domain: string;
  keyPairId: string;
  privateKey: KeyObject;
}

export interface PhotoCdnStatus {
  cdn: PhotoCdn | null;
  // Alguna de las tres variables tiene algo (si ninguna, no se quiere CloudFront y no es un problema)
  configured: boolean;
  // Qué falta o qué está mal, en palabras; '' si está bien o si no se usa. Nunca lleva la llave.
  problem: string;
}

const DOMAIN =
  /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const KEY_PAIR_ID = /^[A-Z0-9]{8,64}$/;
// Lo que puede ir en el camino de una foto (las llaves de photo-storage.ts y las de prueba): nada que haya que escapar
const PATH = /^[A-Za-z0-9_./-]+$/;

// La llave como la pegue la persona en Railway: con saltos de línea, con «\n» escritos o con espacios en su lugar
export function pemFrom(value: string): string {
  const v = value.replace(/\\n/g, '\n').trim();
  const m =
    /^(-----BEGIN [A-Z ]+-----)\s*([A-Za-z0-9+/=\s]+?)\s*(-----END [A-Z ]+-----)$/.exec(
      v,
    );
  if (!m) return v;
  const body = m[2]
    .replace(/\s+/g, '')
    .replace(/(.{64})/g, '$1\n')
    .trim();
  return `${m[1]}\n${body}\n${m[3]}\n`;
}

export function readPhotoCdn(
  env: NodeJS.ProcessEnv = process.env,
): PhotoCdnStatus {
  const value = (name: (typeof CDN_VARS)[number]) => env[name]?.trim() ?? '';
  const missing = CDN_VARS.filter((name) => !value(name));
  if (missing.length === CDN_VARS.length)
    return { cdn: null, configured: false, problem: '' };
  const wrong = (problem: string): PhotoCdnStatus => ({
    cdn: null,
    configured: true,
    problem,
  });
  if (missing.length > 0)
    return wrong(`Faltan en Railway: ${missing.join(', ')}.`);

  const domain = value('CLOUDFRONT_DOMAIN')
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '')
    .toLowerCase();
  if (!DOMAIN.test(domain))
    return wrong(
      'CLOUDFRONT_DOMAIN no es un dominio: va solo el nombre de la distribución (termina en «.cloudfront.net»), sin «https://» ni «/».',
    );
  const keyPairId = value('CLOUDFRONT_KEY_PAIR_ID');
  if (!KEY_PAIR_ID.test(keyPairId))
    return wrong(
      'CLOUDFRONT_KEY_PAIR_ID no es el ID de una llave pública de CloudFront (letras mayúsculas y números, como sale en CloudFront › Public keys).',
    );
  let privateKey: KeyObject;
  try {
    privateKey = createPrivateKey(pemFrom(value('CLOUDFRONT_PRIVATE_KEY')));
  } catch {
    return wrong(
      'CLOUDFRONT_PRIVATE_KEY no se pudo leer: debe ser la llave privada completa, desde «-----BEGIN» hasta «PRIVATE KEY-----».',
    );
  }
  if (privateKey.asymmetricKeyType !== 'rsa')
    return wrong(
      'CLOUDFRONT_PRIVATE_KEY debe ser una llave RSA de 2048 (la que se crea con «openssl genrsa»).',
    );
  return {
    cdn: { domain, keyPairId, privateKey },
    configured: true,
    problem: '',
  };
}

// ---- Lo de este servidor: se lee una vez ----

const log = new Logger('Fotos');
let status: PhotoCdnStatus | undefined;

export function photoCdnStatus(): PhotoCdnStatus {
  if (!status) {
    status = readPhotoCdn();
    if (status.cdn)
      log.log(`Las fotos se ven por CloudFront («${status.cdn.domain}»).`);
    else if (status.problem)
      log.warn(
        `CloudFront no se usa: ${status.problem} Las fotos siguen saliendo directo de Amazon S3.`,
      );
  }
  return status;
}

export const photoCdn = (): PhotoCdn | null => photoCdnStatus().cdn;

// Para las pruebas: otras variables (o null para volver a leer las del servidor)
export function setPhotoCdnForTests(env: NodeJS.ProcessEnv | null) {
  status = env ? readPhotoCdn(env) : undefined;
  signed.clear();
}

// ---- Firmar ----

// Firmar con RSA cuesta ~0,4 ms por foto (70 veces lo de S3): una lista de 100 fotos con sus miniaturas serían
// ~80 ms del hilo principal. Por eso se firma en los hilos de trabajo de Node, y cada enlace se guarda hasta que
// cambia la hora (durante esa hora es el mismo: ver photoViewUrl), con un tope para no crecer sin fin.
const SIGNED_MAX = 10_000;
const signed = new Map<string, string>();

// La política fija de CloudFront («canned policy», la de la documentación de Amazon): solo esa dirección y hasta
// esa hora (en segundos)
export const cannedPolicy = (url: string, expires: number) =>
  `{"Statement":[{"Resource":"${url}","Condition":{"DateLessThan":{"AWS:EpochTime":${expires}}}}]}`;

// La firma en base64 con los cambios que pide CloudFront para que quepa en una dirección
const urlSafe = (base64: string) =>
  base64.replace(/\+/g, '-').replace(/=/g, '_').replace(/\//g, '~');

export async function cloudFrontUrl(
  cdn: PhotoCdn,
  path: string,
  expiresAt: number,
): Promise<string> {
  if (!PATH.test(path) || path.includes('..'))
    throw new Error('Camino inválido para firmar');
  const url = `https://${cdn.domain}/${path}`;
  const expires = Math.floor(expiresAt / 1000);
  const id = `${url} ${expires}`;
  const known = signed.get(id);
  if (known) return known;
  const signature = await new Promise<Buffer>((resolve, reject) =>
    sign(
      'sha1',
      Buffer.from(cannedPolicy(url, expires)),
      cdn.privateKey,
      (err, out) => (err ? reject(err) : resolve(out)),
    ),
  );
  const result = `${url}?Expires=${expires}&Signature=${urlSafe(signature.toString('base64'))}&Key-Pair-Id=${cdn.keyPairId}`;
  if (signed.size >= SIGNED_MAX) {
    // Lo más viejo primero (un Map recuerda el orden en que entró cada uno)
    for (const old of signed.keys()) {
      signed.delete(old);
      if (signed.size < SIGNED_MAX * 0.9) break;
    }
  }
  signed.set(id, result);
  return result;
}
