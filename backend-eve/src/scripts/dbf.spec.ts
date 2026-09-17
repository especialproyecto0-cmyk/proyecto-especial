import { writeFileSync, mkdtempSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { readDbfRecords } from './dbf.js';

// Arma un DBF mínimo en memoria: cabecera de 32 bytes + descriptores de campo + registros
function makeDbf(fields: Array<[string, string, number]>, records: Buffer[]): Buffer {
  const recordLength = 1 + fields.reduce((sum, f) => sum + f[2], 0);
  const headerLength = 32 + fields.length * 32 + 1;
  const head = Buffer.alloc(32);
  head[0] = 0x30;
  head.writeUInt32LE(records.length, 4);
  head.writeUInt16LE(headerLength, 8);
  head.writeUInt16LE(recordLength, 10);

  const descriptors = Buffer.alloc(fields.length * 32 + 1);
  fields.forEach(([name, type, len], i) => {
    descriptors.write(name, i * 32, 'latin1');
    descriptors[i * 32 + 11] = type.charCodeAt(0);
    descriptors[i * 32 + 16] = len;
  });
  descriptors[fields.length * 32] = 0x0d;

  return Buffer.concat([head, descriptors, ...records]);
}

describe('readDbfRecords', () => {
  it('lee campos N e I y salta registros borrados', () => {
    const record = (deleted: boolean, cedula: string, dep: number) => {
      const b = Buffer.alloc(1 + 10 + 4, 0x20);
      b[0] = deleted ? 0x2a : 0x20;
      b.write(cedula.padStart(10), 1, 'latin1');
      b.writeInt32LE(dep, 11);
      return b;
    };
    const file = join(mkdtempSync(join(tmpdir(), 'dbf-')), 't.DBF');
    writeFileSync(
      file,
      makeDbf(
        [['CENCED', 'N', 10], ['CENDEP', 'I', 4]],
        [record(false, '123', 3), record(true, '999', 3), record(false, '456', 5)],
      ),
    );

    expect([...readDbfRecords(file)]).toEqual([
      { CENCED: 123, CENDEP: 3 },
      { CENCED: 456, CENDEP: 5 },
    ]);
  });

  it('recorta espacios de los campos C', () => {
    const b = Buffer.alloc(1 + 6, 0x20);
    b.write('01', 1, 'latin1');
    const file = join(mkdtempSync(join(tmpdir(), 'dbf-')), 't.DBF');
    writeFileSync(file, makeDbf([['DIVPUE', 'C', 6]], [b]));
    expect([...readDbfRecords(file)]).toEqual([{ DIVPUE: '01' }]);
  });
});
