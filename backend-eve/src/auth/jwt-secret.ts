// JWT_SECRET: la llave con la que el servidor firma los pases. Cada instalación tiene la suya en Railway, larga y al
// azar. Sin la variable (como en desarrollo local) se usa esta llave fija, que está aquí a la vista: con ella cualquiera
// que haya visto el código podría fabricarse un pase. Por eso en producción el servidor no arranca sin la variable
// (ver productionKeyProblems, hallazgo n.º 26 de docs/seguridad/hallazgos.md). Es una función (y no una constante)
// para leer la variable cuando ya se cargó el .env.
export const DEV_JWT_SECRET = 'eve-dev-secret-cambiar-en-produccion';

export function jwtSecret(): string {
  return process.env.JWT_SECRET || DEV_JWT_SECRET;
}

// Una llave más corta que esto se puede adivinar probando: se avisa en los registros (no se bloquea, para no tumbar un
// montaje que ya funciona con una más corta)
export const MIN_KEY_LENGTH = 32;

// ¿Está en un servidor de verdad? En Railway siempre hay RAILWAY_ENVIRONMENT_NAME (o RAILWAY_ENVIRONMENT, o
// RAILWAY_PROJECT_ID); fuera de Railway, NODE_ENV=production.
export function isProduction(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === 'production' || !!(env.RAILWAY_ENVIRONMENT_NAME || env.RAILWAY_ENVIRONMENT || env.RAILWAY_PROJECT_ID);
}

// Lo que impide arrancar (errors) y lo que solo se avisa (warnings). Nunca dice los valores.
export function productionKeyProblems(env: NodeJS.ProcessEnv = process.env): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!isProduction(env)) return { errors, warnings };
  const jwt = env.JWT_SECRET?.trim() ?? '';
  if (!jwt || jwt === DEV_JWT_SECRET)
    errors.push('Falta JWT_SECRET (la llave de los pases): ponla en Railway, un texto largo al azar. Sin ella, cualquiera que vea el código podría entrar como cualquiera.');
  else if (jwt.length < MIN_KEY_LENGTH)
    warnings.push(`JWT_SECRET es corta (menos de ${MIN_KEY_LENGTH} caracteres): cámbiala por una más larga al azar (todos vuelven a entrar).`);
  const twoFactor = env.SUPERADMIN_2FA_KEY?.trim() ?? '';
  if (!twoFactor)
    errors.push('Falta SUPERADMIN_2FA_KEY (la llave con la que se guardan cifradas las claves de los dos pasos y las de los ayudantes): ponla en Railway, un texto largo al azar, y no la cambies después.');
  else if (twoFactor.length < MIN_KEY_LENGTH)
    warnings.push(`SUPERADMIN_2FA_KEY es corta (menos de ${MIN_KEY_LENGTH} caracteres). No la cambies sin leer docs/por-checar-al-montar.md: las claves guardadas dejarían de leerse.`);
  return { errors, warnings };
}
