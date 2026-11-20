import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  base32Decode,
  base32Encode,
  cleanCode,
  codeAt,
  groupedSecret,
  isRecoveryShape,
  matchStep,
  newRecoveryCodes,
  newSecret,
  otpauthUrl,
  stepAt,
} from './totp.js';
import { seal, unseal } from './secret-box.js';

// La clave de ejemplo del estándar (RFC 6238): «12345678901234567890»
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('El código de 6 números (TOTP)', () => {
  it('da los mismos códigos que el estándar', () => {
    expect(RFC_SECRET).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(codeAt(RFC_SECRET, stepAt(59_000))).toBe('287082');
    expect(codeAt(RFC_SECRET, stepAt(1_111_111_109_000))).toBe('081804');
    expect(codeAt(RFC_SECRET, stepAt(1_234_567_890_000))).toBe('005924');
    expect(base32Decode(RFC_SECRET).toString()).toBe('12345678901234567890');
  });

  it('acepta el de ahora, el anterior y el siguiente; nada más', () => {
    const now = 1_234_567_890_000;
    const step = stepAt(now);
    expect(matchStep(RFC_SECRET, codeAt(RFC_SECRET, step), now)).toBe(step);
    expect(matchStep(RFC_SECRET, codeAt(RFC_SECRET, step - 1), now)).toBe(
      step - 1,
    );
    expect(matchStep(RFC_SECRET, codeAt(RFC_SECRET, step + 1), now)).toBe(
      step + 1,
    );
    expect(matchStep(RFC_SECRET, codeAt(RFC_SECRET, step - 2), now)).toBeNull();
    expect(matchStep(RFC_SECRET, '12345', now)).toBeNull();
    expect(matchStep(RFC_SECRET, 'abcdef', now)).toBeNull();
  });

  it('un código ya usado no vale otra vez', () => {
    const now = 1_234_567_890_000;
    const step = stepAt(now);
    expect(
      matchStep(RFC_SECRET, codeAt(RFC_SECRET, step), now, step),
    ).toBeNull();
    expect(
      matchStep(RFC_SECRET, codeAt(RFC_SECRET, step - 1), now, step - 1),
    ).toBeNull();
    expect(matchStep(RFC_SECRET, codeAt(RFC_SECRET, step + 1), now, step)).toBe(
      step + 1,
    );
  });

  it('la clave nueva, el QR y la clave para escribir a mano', () => {
    const secret = newSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(newSecret()).not.toBe(secret);
    expect(otpauthUrl('ABC', 'super')).toBe(
      'otpauth://totp/EVE%3Asuper?secret=ABC&issuer=EVE&algorithm=SHA1&digits=6&period=30',
    );
    // El Admin con el modo discreto de toda la app: el nombre neutro (ADR 0015)
    expect(otpauthUrl('ABC', 'ana.admin', 'Agenda Sur')).toBe(
      'otpauth://totp/Agenda%20Sur%3Aana.admin?secret=ABC&issuer=Agenda%20Sur&algorithm=SHA1&digits=6&period=30',
    );
    expect(groupedSecret('ABCDEFGHIJ')).toBe('ABCD EFGH IJ');
  });
});

describe('Los códigos de respaldo', () => {
  it('10 distintos, de 8, sin letras que se confunden', () => {
    const codes = newRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    for (const code of codes)
      expect(code).toMatch(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
  });

  it('se reconocen como los escriban', () => {
    expect(cleanCode(' k7pm-3qxd ')).toBe('K7PM3QXD');
    expect(isRecoveryShape(cleanCode('k7pm 3qxd'))).toBe(true);
    expect(isRecoveryShape(cleanCode('123456'))).toBe(false);
    expect(cleanCode(undefined)).toBe('');
  });
});

describe('La clave guardada cifrada', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('se lee con la misma llave; con otra llave, no', () => {
    vi.stubEnv('SUPERADMIN_2FA_KEY', 'llave-de-prueba-1');
    const sealed = seal('GEZDGNBVGY3TQOJQ');
    expect(sealed).toMatch(/^v1\./);
    expect(sealed).not.toContain('GEZDGNBVGY3TQOJQ');
    expect(unseal(sealed)).toBe('GEZDGNBVGY3TQOJQ');
    vi.stubEnv('SUPERADMIN_2FA_KEY', 'otra-llave');
    expect(unseal(sealed)).toBeNull();
    expect(unseal(null)).toBeNull();
    expect(unseal('cualquier cosa')).toBeNull();
  });
});
