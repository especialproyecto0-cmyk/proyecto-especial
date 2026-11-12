// Direcciones que pueden llamar a este servidor desde el navegador
// (CORS_ORIGIN, separadas por comas). El navegador compara la dirección
// exacta, sin "/" al final: un "/" de más, unas comillas o un carácter
// invisible al pegar la variable en Railway dejan a la app sin poder
// entrar. Se limpian aquí.
export function corsOrigins(value: string | undefined): string[] {
  const origins = (value ?? '')
    .split(',')
    .map((o) =>
      o
        // caracteres invisibles que a veces se pegan al copiar
        .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
        .trim()
        .replace(/^["']+|["']+$/g, '')
        .trim()
        .replace(/\/+$/, ''),
    )
    .filter(Boolean);
  // Por defecto, solo el puerto típico de Vite en localhost
  return origins.length > 0 ? origins : ['http://localhost:5173'];
}

// ¿Puede llamar a este servidor esa dirección? Las de CORS_ORIGIN y, si el Super
// Admin puso una, la dirección neutra del modo discreto (https://, con o sin
// www.; ver docs/adr/0011). Sin Origin (la misma dirección, o no es un
// navegador) sigue como siempre.
export function originAllowed(origin: string | undefined, origins: string[], neutralHost: string | null): boolean {
  if (!origin) return true;
  if (origins.includes(origin)) return true;
  return !!neutralHost && (origin === `https://${neutralHost}` || origin === `https://www.${neutralHost}`);
}
