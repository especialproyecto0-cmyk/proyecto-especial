import { createHmac } from 'node:crypto'

// El código de 6 números de la app de autenticación (TOTP, como
// backend-eve/src/auth/totp.ts): para que la QA entre como Super Admin con su
// verificación en dos pasos. La clave va en qa/.env.qa (QA_SUPERADMIN_2FA).

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

function base32Decode(text) {
  let bits = 0
  let value = 0
  const out = []
  for (const ch of String(text).toUpperCase().replace(/[^A-Z2-7]/g, '')) {
    value = (value << 5) | BASE32.indexOf(ch)
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

export const stepAt = (now = Date.now()) => Math.floor(now / 30_000)

export function totpCode(secret, step = stepAt()) {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const hash = createHmac('sha1', base32Decode(secret)).update(counter).digest()
  const number = hash.readUInt32BE(hash[hash.length - 1] & 15) & 0x7fffffff
  return String(number % 1_000_000).padStart(6, '0')
}
