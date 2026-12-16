import { Logger } from '@nestjs/common';

// El cifrado de la conexión a la base (hallazgo n.º 98). Railway (y la mayoría de Postgres en la nube) exige conexión
// cifrada con un certificado propio que Node no reconoce. Sin DATABASE_CA_CERT se confía en cualquiera (como siempre):
// va cifrada pero no se revisa que del otro lado esté de verdad la base. Con el certificado de la base en
// DATABASE_CA_CERT (el texto «-----BEGIN CERTIFICATE-----…», lo pone el usuario a mano en Railway), se revisa y una
// base falsa no conecta. Ver docs/por-checar-al-montar.md.

let warned = false;

export function databaseSsl(env: NodeJS.ProcessEnv = process.env): {
  rejectUnauthorized: boolean;
  ca?: string;
} {
  const ca = env.DATABASE_CA_CERT?.trim();
  if (ca) return { rejectUnauthorized: true, ca: ca.replace(/\\n/g, '\n') };
  if (!warned && env.NODE_ENV === 'production') {
    warned = true;
    new Logger('Base').warn(
      'La conexión a la base va cifrada sin revisar su certificado: falta DATABASE_CA_CERT (ver por-checar-al-montar)',
    );
  }
  return { rejectUnauthorized: false };
}
