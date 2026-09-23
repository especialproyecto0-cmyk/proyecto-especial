import { BadRequestException } from '@nestjs/common';
import * as XLSX from 'xlsx';

// Lee un Excel subido y devuelve sus filas con los nombres de columna sin espacios
// extra (ej. "CEDULA " -> "CEDULA") — comparten este mismo formato de Elector los
// 3 cargues masivos (coordinadores, líderes, afiliados).
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- las filas del Excel
// llegan sin tipar (mismo `any` que ya usaba cada controlador antes de este helper)
export function parseExcelSheet(buffer: Buffer, sheetName?: string): any[] {
  const workbook = XLSX.read(buffer, { type: 'buffer' });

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
