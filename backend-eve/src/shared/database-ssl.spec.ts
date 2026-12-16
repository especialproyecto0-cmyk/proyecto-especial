import { describe, expect, it } from 'vitest';
import { databaseSsl } from './database-ssl.js';

// Hallazgo n.º 98: la conexión a la base iba cifrada pero sin revisar que del otro lado estuviera la base de verdad
describe('el cifrado de la conexión a la base', () => {
  it('con el certificado de la base, lo revisa (una base falsa no conecta)', () => {
    const ca = '-----BEGIN CERTIFICATE-----\\nABC\\n-----END CERTIFICATE-----';
    expect(databaseSsl({ DATABASE_CA_CERT: ca } as NodeJS.ProcessEnv)).toEqual({
      rejectUnauthorized: true,
      ca: '-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----',
    });
  });

  it('sin él, sigue como siempre (cifrada, sin revisar)', () => {
    expect(
      databaseSsl({ DATABASE_CA_CERT: '  ' } as NodeJS.ProcessEnv),
    ).toEqual({ rejectUnauthorized: false });
    expect(databaseSsl({} as NodeJS.ProcessEnv)).toEqual({
      rejectUnauthorized: false,
    });
  });
});
