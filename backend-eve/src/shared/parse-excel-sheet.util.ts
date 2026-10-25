import { BadRequestException } from '@nestjs/common';
import * as XLSX from 'xlsx';

export const UNREADABLE_FILE = 'No pudimos leer el archivo. Asegúrate de que sea un Excel (.xlsx) o un CSV.';

// Abre un archivo subido. Si no es un Excel o CSV que se pueda leer (ej. un PDF
// o una página web con otro nombre), responde ese mensaje (400) en vez de un
// error 500 sin explicación.
export function readWorkbook(buffer: Buffer): XLSX.WorkBook {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: 'buffer' });
  } catch {
    throw new BadRequestException(UNREADABLE_FILE);
  }
  if (workbook.SheetNames.length === 0) throw new BadRequestException(UNREADABLE_FILE);
  return workbook;
}

// Lee un Excel subido y devuelve sus filas con los nombres de columna sin espacios
// extra (ej. "CEDULA " -> "CEDULA") — comparten este mismo formato de Elector los
// 3 cargues masivos (coordinadores, líderes, afiliados).
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- las filas del Excel
// llegan sin tipar (mismo `any` que ya usaba cada controlador antes de este helper)
export function parseExcelSheet(buffer: Buffer, sheetName?: string): any[] {
  const workbook = readWorkbook(buffer);

  if (sheetName && !workbook.SheetNames.includes(sheetName)) {
    throw new BadRequestException(`La hoja "${sheetName}" no existe en este archivo`);
  }
  const targetSheetName = sheetName && workbook.SheetNames.includes(sheetName) ? sheetName : workbook.SheetNames[0];

  const sheet = workbook.Sheets[targetSheetName];
  const rawRows: any[] = XLSX.utils.sheet_to_json(sheet);

  return rawRows.map((row) => {
    const clean: any = {};
    for (const key in row) {
      clean[key.trim()] = row[key];
    }
    return clean;
  });
}
