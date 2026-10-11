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
