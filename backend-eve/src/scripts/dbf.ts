import { openSync, readSync, closeSync } from 'fs';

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

export function readDbfHeader(fd: number): DbfHeader {
  const head = Buffer.alloc(32);
  readSync(fd, head, 0, 32, 0);
  const recordCount = head.readUInt32LE(4);
  const headerLength = head.readUInt16LE(8);
  const recordLength = head.readUInt16LE(10);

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

  return { recordCount, headerLength, recordLength, fields };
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
    const batch = Buffer.alloc(recordLength * batchSize);

    for (let start = 0; start < recordCount; start += batchSize) {
      const count = Math.min(batchSize, recordCount - start);
      readSync(fd, batch, 0, recordLength * count, headerLength + start * recordLength);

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
