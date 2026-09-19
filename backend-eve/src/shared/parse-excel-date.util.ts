// Excel guarda las fechas como número de días desde 1900 (con el famoso bug del
// año bisiesto de 1900 que nunca existió — de ahí el 25569, días entre esa base
// y el 1 de enero de 1970). xlsx a veces ya las da como Date, a veces como ese
// número crudo — hay que cubrir ambos casos.
export function parseExcelDate(value: any): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;

  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }

  if (typeof value === 'number') {
    const utcDays = value - 25569;
    const utcMs = utcDays * 86400 * 1000;
    return new Date(utcMs).toISOString().slice(0, 10);
  }

  return String(value).trim();
}
