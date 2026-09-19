// Excel guarda las fechas como número de días desde 1900 (con el famoso bug del
// año bisiesto de 1900 que nunca existió — de ahí el 25569, días entre esa base
// y el 1 de enero de 1970). xlsx a veces ya las da como Date, a veces como ese
// número crudo — hay que cubrir ambos casos. También hay que cubrir texto
// "DD/MM/AAAA" (así trae la fecha de nacimiento un Excel de Elector): el
// parser genérico de Date() asume el formato de Estados Unidos (MM/DD) y
// convierte cosas como "15/03/1985" en una fecha inválida.
//
// SIEMPRE se valida antes de devolver — una sola fila con una fecha rara ya
// tumbó una carga completa de 778 líderes (columna FECNAC con basura), porque
// esto se manda tal cual a un ::date de Postgres en un solo INSERT por lote:
// si una fila no sirve, revienta a las demás también. Mejor ignorar esa fecha
// puntual que perder la carga entera.
// El año se limita a algo plausible para una fecha de nacimiento — no tanto por
// estética, sino porque un número de Excel fuera de rango (ej. una celda mal
// escrita) da una fecha técnicamente "válida" pero absurda (año 941), y eso sí
// se guarda sin quejarse en un ::date de Postgres.
function toIsoIfValid(date: Date): string | undefined {
  if (isNaN(date.getTime())) return undefined;
  const year = date.getUTCFullYear();
  if (year < 1900 || year > new Date().getUTCFullYear()) return undefined;
  return date.toISOString().slice(0, 10);
}

export function parseExcelDate(value: any): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;

  if (value instanceof Date) {
    return toIsoIfValid(value);
  }

  if (typeof value === 'number') {
    const utcDays = value - 25569;
    const utcMs = utcDays * 86400 * 1000;
    return toIsoIfValid(new Date(utcMs));
  }

  const text = String(value).trim();
  if (!text) return undefined;

  const dmy = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    // new Date() NO rechaza un día que no existe (31 de abril, 30 de febrero) —
    // lo "acomoda" en otra fecha en silencio (31/04 -> 1 de mayo). Se arma la
    // fecha y se revisa que día/mes/año se conserven tal cual se escribieron;
    // si no, es que no existía de verdad.
    if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
      return undefined;
    }
    return toIsoIfValid(date);
  }

  return toIsoIfValid(new Date(text));
}
