import {
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';

// Verificación en dos pasos del Super Admin (ver two-factor.service.ts): el
// código de 6 números que muestra la app de autenticación del celular (Google
// Authenticator, Microsoft Authenticator…). Es el estándar TOTP (RFC 6238):
// la app y el servidor comparten una clave y cada uno calcula el código con la
// hora, así que el celular no necesita señal. Cambia cada 30 segundos.

export const STEP_SECONDS = 30;
export const CODE_DIGITS = 6;
// Se acepta el código anterior y el siguiente, por si el reloj del celular va
// un poco corrido
const DRIFT_STEPS = 1;

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | BASE32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

// La clave nueva: 20 bytes al azar (32 letras y números)
export const newSecret = () => base32Encode(randomBytes(20));

export const stepAt = (now = Date.now()) =>
  Math.floor(now / 1000 / STEP_SECONDS);

// El código de un paso de 30 segundos
export function codeAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac('sha1', base32Decode(secret))
    .update(counter)
    .digest();
  const offset = hash[hash.length - 1] & 15;
  const number = hash.readUInt32BE(offset) & 0x7fffffff;
  return String(number % 10 ** CODE_DIGITS).padStart(CODE_DIGITS, '0');
}

// El paso al que corresponde el código, o null si no es. afterStep: el último
// que ya se usó; un código ya usado no vale otra vez.
export function matchStep(
  secret: string,
  code: string,
  now = Date.now(),
  afterStep: number | null = null,
): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const current = stepAt(now);
  for (
    let step = current - DRIFT_STEPS;
    step <= current + DRIFT_STEPS;
    step++
  ) {
    if (afterStep !== null && step <= afterStep) continue;
    if (timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(code)))
      return step;
  }
  return null;
}

// Lo que se escanea con el QR. issuer: el nombre con que queda en la app de autenticación
// (EVE; el del Admin, el neutro con el modo discreto prendido, ver admin-two-factor.service.ts)
export function otpauthUrl(secret: string, account: string, issuer = 'EVE'): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${CODE_DIGITS}&period=${STEP_SECONDS}`;
}

// Para escribirla a mano: de a 4 («ABCD EFGH …»)
export const groupedSecret = (secret: string) =>
  secret.replace(/(.{4})(?=.)/g, '$1 ');

// Los códigos de respaldo: 10, de 8 letras y números sin los que se confunden
// (0/O, 1/I/L), como «K7PM-3QXD». Cada uno sirve una sola vez.
export const RECOVERY_CODES = 10;
const RECOVERY_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export function newRecoveryCodes(count = RECOVERY_CODES): string[] {
  const codes = new Set<string>();
  while (codes.size < count) {
    let code = '';
    for (let i = 0; i < 8; i++)
      code += RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)];
    codes.add(`${code.slice(0, 4)}-${code.slice(4)}`);
  }
  return [...codes];
}

// Lo que escribió: sin espacios ni guiones, en mayúsculas («k7pm 3qxd» → «K7PM3QXD»)
export const cleanCode = (input: unknown) =>
  (typeof input === 'string' ? input : '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 16);

export const isRecoveryShape = (code: string) => /^[A-Z0-9]{8}$/.test(code);
