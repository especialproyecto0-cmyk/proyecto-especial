import { openSync, readSync, closeSync, fstatSync } from 'fs';

// Lector mínimo de DBF (dBase / Visual FoxPro) para los archivos de la Registraduría.
// Soporta los tipos que traen Censo.DBF y divipol.DBF: C (texto), N (número como texto),
// I (entero 4 bytes), B (double 8 bytes). Todo lo demás se devuelve como texto crudo.

export interface DbfField {
  name: string;
  type: string;
  length: number;
  offset: number;
}

export interface DbfHeader {
  recordCount: number;
  headerLength: number;
  recordLength: number;
  fields: DbfField[];
}

// Lo más que se lee a la vez (con registros muy largos, menos registros por bloque)
export const DBF_READ_MAX_BYTES = 16 * 1024 * 1024;

// Un archivo con la cabecera alterada o incompleta (hallazgo n.º 87): antes el lector creía lo que decía la
// cabecera sin compararlo con el tamaño del archivo, y se quedaba trabajando sin parar o sin memoria.
export class DbfDamagedError extends Error {}
const damaged = (detail: string) =>
  new DbfDamagedError(`El archivo está dañado o incompleto (${detail}). Vuelve a descargarlo de la Registraduría y súbelo otra vez.`);

export function readDbfHeader(fd: number): DbfHeader {
  const fileSize = fstatSync(fd).size;
  if (fileSize < 33) throw damaged('no alcanza a traer la cabecera');
  const head = Buffer.alloc(32);
  readSync(fd, head, 0, 32, 0);
  const recordCount = head.readUInt32LE(4);
  const headerLength = head.readUInt16LE(8);
  const recordLength = head.readUInt16LE(10);
  if (headerLength < 33 || headerLength > fileSize) throw damaged('la cabecera dice un tamaño que no corresponde');

  const descriptors = Buffer.alloc(headerLength - 32);
  readSync(fd, descriptors, 0, descriptors.length, 32);

  const fields: DbfField[] = [];
  let offset = 1; // el byte 0 de cada registro es la marca de borrado
  for (let i = 0; i + 32 <= descriptors.length && descriptors[i] !== 0x0d; i += 32) {
    const name = descriptors.toString('latin1', i, i + 11).replace(/\0.*$/, '');
    const type = String.fromCharCode(descriptors[i + 11]);
    const length = descriptors[i + 16];
    fields.push({ name, type, length, offset });
    offset += length;
  }

  const header = { recordCount, headerLength, recordLength, fields };
  checkDbfHeader(header, fileSize);
  return header;
}

// Que la cabecera cuadre con el archivo: los campos caben en cada registro y los registros que dice caben en el archivo
export function checkDbfHeader(header: DbfHeader, fileSize: number): void {
  const { recordCount, headerLength, recordLength, fields } = header;
  if (fields.length === 0) throw damaged('no trae columnas');
  if (recordLength < 1 || 1 + fields.reduce((sum, f) => sum + f.length, 0) > recordLength) throw damaged('las columnas no caben en cada registro');
  const room = Math.floor((fileSize - headerLength) / recordLength);
  if (recordCount > room)
    throw damaged(`dice que trae ${recordCount.toLocaleString('es-CO')} registros y solo alcanza para ${room.toLocaleString('es-CO')}`);
}

// Revisa un archivo sin leer sus registros (al subirlo y antes de abrirlo con otro lector). Devuelve su cabecera.
export function checkDbfFile(path: string): DbfHeader {
  const fd = openSync(path, 'r');
  try {
    return readDbfHeader(fd);
  } finally {
    closeSync(fd);
  }
}

function decodeField(record: Buffer, field: DbfField): string | number {
  const { offset, length, type } = field;
  switch (type) {
    case 'I':
      return record.readInt32LE(offset);
    case 'B':
      return record.readDoubleLE(offset);
    case 'N': {
      const text = record.toString('latin1', offset, offset + length).trim();
      return text === '' ? NaN : Number(text);
    }
    default:
      return record.toString('latin1', offset, offset + length).trim();
  }
}

// Itera todos los registros no borrados como objetos { NOMBRE_CAMPO: valor }
export function* readDbfRecords(path: string, batchSize = 10000): Generator<Record<string, string | number>> {
  const fd = openSync(path, 'r');
  try {
    const header = readDbfHeader(fd);
    const { recordCount, headerLength, recordLength, fields } = header;
    const perBlock = Math.max(1, Math.min(batchSize, Math.floor(DBF_READ_MAX_BYTES / recordLength)));
    const batch = Buffer.alloc(recordLength * perBlock);

    for (let start = 0; start < recordCount; start += perBlock) {
      const count = Math.min(perBlock, recordCount - start);
      const read = readSync(fd, batch, 0, recordLength * count, headerLength + start * recordLength);
      // El archivo se acortó mientras se leía: no se siguen leyendo registros viejos del bloque anterior
      if (read < recordLength * count) throw damaged('se terminó antes de lo que dice la cabecera');

      for (let i = 0; i < count; i++) {
        const record = batch.subarray(i * recordLength, (i + 1) * recordLength);
        if (record[0] === 0x2a) continue; // '*' = registro borrado
        const row: Record<string, string | number> = {};
        for (const field of fields) row[field.name] = decodeField(record, field);
        yield row;
      }
    }
  } finally {
    closeSync(fd);
  }
}
