// Para campos OPCIONALES (pueden venir vacíos): devuelve undefined si no hay valor
export function normalizeUpper(value?: string): string | undefined {
  if (!value) return undefined;
  return value.trim().toUpperCase();
}

// Para campos OBLIGATORIOS (siempre traen algo): nunca devuelve undefined
export function normalizeUpperRequired(value: string): string {
  return value.trim().toUpperCase();
}