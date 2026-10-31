import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';

// La clave de la app de autenticación del Super Admin se guarda cifrada en la
// base (ver two-factor.service.ts): si alguien se llevara la base, sin la llave
// no le sirve. La llave es la variable SUPERADMIN_2FA_KEY de Railway (un texto
// largo al azar). Sin la variable (como en desarrollo local) usa una fija, y
// al arrancar lo avisa en los registros (ver tenancy.bootstrap.ts).
// Si la variable cambia, la clave guardada ya no se puede leer: hay que
// apagar la verificación con SUPERADMIN_2FA_RESET y activarla otra vez.

export const TWO_FACTOR_KEY_VAR = 'SUPERADMIN_2FA_KEY';
const DEV_KEY = 'eve-dev-2fa-cambiar-en-produccion';
const VERSION = 'v1';

export const hasTwoFactorKey = () => !!process.env[TWO_FACTOR_KEY_VAR]?.trim();

function key(): Buffer {
  const text = process.env[TWO_FACTOR_KEY_VAR]?.trim() || DEV_KEY;
  return createHash('sha256').update(text).digest();
}

// «v1.<iv+etiqueta+cifrado en base64url>» (AES-256-GCM)
export function seal(text: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return `${VERSION}.${Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url')}`;
}

// null si no se puede leer (la llave cambió o el dato está dañado)
export function unseal(sealed: string | null | undefined): string | null {
  if (!sealed?.startsWith(`${VERSION}.`)) return null;
  try {
    const raw = Buffer.from(sealed.slice(VERSION.length + 1), 'base64url');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      key(),
      raw.subarray(0, 12),
    );
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([
      decipher.update(raw.subarray(28)),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    return null;
  }
}
