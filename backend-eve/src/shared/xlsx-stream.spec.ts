import { describe, it, expect, vi } from 'vitest';
import { PassThrough, Writable } from 'node:stream';
import * as XLSX from 'xlsx';
import {
  writeXlsx,
  sendXlsx,
  xlsxTurns,
  drained,
  XLSX_AT_ONCE,
  XLSX_BUSY,
  columnLetter,
  escapeXml,
  DownloadCancelled,
  type XlsxRow,
  type XlsxSheet,
} from './xlsx-stream.js';
import { readInParts } from './in-parts.js';

// Escribe el Excel en memoria y lo lee con SheetJS, como lo abriría cualquiera
async function build(sheets: XlsxSheet[], options?: { maxSheetRows?: number }) {
  const out = new PassThrough();
  const chunks: Buffer[] = [];
  out.on('data', (c: Buffer) => chunks.push(c));
  const result = await writeXlsx(out, sheets, options);
  const file = Buffer.concat(chunks);
  return { result, file, book: XLSX.read(file, { type: 'buffer', cellStyles: true }) };
}

const rowsOf = (book: XLSX.WorkBook, name: string) => XLSX.utils.sheet_to_json<Record<string, unknown>>(book.Sheets[name], { defval: '' });

async function* inParts(rows: XlsxRow[], size: number) {
  for (let i = 0; i < rows.length; i += size) {
    await new Promise((r) => setImmediate(r));
    yield rows.slice(i, i + size);
  }
}

describe('writeXlsx', () => {
  it('títulos, textos con & < > ", espacios, números y vacíos', async () => {
    const { book, result, file } = await build([
      {
        name: 'Afiliados por puesto',
        columns: [{ title: 'Puesto', width: 40 }, { title: 'Mesa', width: 6 }, { title: 'Cédula' }, { title: 'Nota' }],
        rows: [
          [
            { Puesto: 'IE SAN JOSÉ & <ANEXO> "B"', Mesa: 12, Cédula: '0012345', Nota: '  con espacios ' },
            { Puesto: 'COL. ÑANDÚ', Mesa: '', Cédula: '99', Nota: null },
          ],
        ],
      },
    ]);
    expect(file.subarray(0, 2).toString()).toBe('PK');
    expect(result.rows).toBe(2);
    expect(book.SheetNames).toEqual(['Afiliados por puesto']);
    expect(rowsOf(book, 'Afiliados por puesto')).toEqual([
      { Puesto: 'IE SAN JOSÉ & <ANEXO> "B"', Mesa: 12, Cédula: '0012345', Nota: '  con espacios ' },
      { Puesto: 'COL. ÑANDÚ', Mesa: '', Cédula: '99', Nota: '' },
    ]);
    // La cédula sigue siendo texto (no pierde el 0 de adelante) y la mesa es número
    const sheet = book.Sheets['Afiliados por puesto'];
    expect(sheet.C2.t).toBe('s');
    expect(sheet.B2.t).toBe('n');
    expect(sheet['!cols']?.[0]?.wch ?? sheet['!cols']?.[0]?.width).toBeTruthy();
  });

  it('de a partes, con muchas filas: el archivo sale comprimido y completo', async () => {
    const rows = Array.from({ length: 30_000 }, (_, i) => ({ Cédula: String(1_000_000 + i), Nombre: `PERSONA ${i}`, Mesa: (i % 40) + 1 }));
    const { book, result, file } = await build([
      { name: 'Todos', columns: ['Cédula', 'Nombre', 'Mesa'].map((title) => ({ title })), rows: inParts(rows, 5_000) },
    ]);
    expect(result.rows).toBe(30_000);
    const read = rowsOf(book, 'Todos');
    expect(read).toHaveLength(30_000);
    expect(read[0]).toEqual({ Cédula: '1000000', Nombre: 'PERSONA 0', Mesa: 1 });
    expect(read[29_999]).toEqual({ Cédula: '1029999', Nombre: 'PERSONA 29999', Mesa: 40 });
    // Sin comprimir serían varios MB
    expect(file.length).toBeLessThan(600_000);
  });

  it('sin filas: los títulos y el aviso', async () => {
    const { book, result } = await build([
      { name: 'No entraron', columns: [{ title: 'Cédula' }], rows: [[]], empty: 'No hay nada que mostrar' },
    ]);
    expect(result.rows).toBe(0);
    expect(XLSX.utils.sheet_to_json(book.Sheets['No entraron'], { header: 1 })).toEqual([['Cédula'], ['No hay nada que mostrar']]);
  });

  it('pasado el tope de filas de Excel, sigue en otra hoja', async () => {
    const rows = Array.from({ length: 7 }, (_, i) => ({ N: i + 1 }));
    const { book, result } = await build([{ name: 'Lista', columns: [{ title: 'N' }], rows: inParts(rows, 2) }], { maxSheetRows: 3 });
    expect(result.rows).toBe(7);
    expect(book.SheetNames).toEqual(['Lista', 'Lista (2)', 'Lista (3)']);
    expect(rowsOf(book, 'Lista (3)')).toEqual([{ N: 7 }]);
    // Justo en el tope: no queda una hoja vacía al final
    const exact = await build([{ name: 'Lista', columns: [{ title: 'N' }], rows: inParts(rows.slice(0, 6), 3) }], { maxSheetRows: 3 });
    expect(exact.book.SheetNames).toEqual(['Lista', 'Lista (2)']);
  });

  it('nombres de hoja válidos para Excel y sin repetirse; varias hojas', async () => {
    const { book } = await build([
      { name: 'Por: coordinador/líder [todos]', columns: [{ title: 'A' }], rows: [[{ A: 1 }]] },
      { name: 'Por: coordinador/líder [todos]', columns: [{ title: 'A' }], rows: [[{ A: 2 }]] },
      { name: 'Un nombre larguísimo que pasa de treinta y un letras', columns: [{ title: 'A' }], rows: [[{ A: 3 }]] },
    ]);
    expect(book.SheetNames[0]).toBe('Por  coordinador líder  todos');
    expect(book.SheetNames[1]).toBe('Por  coordinador líder  todos 2');
    expect(book.SheetNames[2]).toHaveLength(31);
    expect(rowsOf(book, book.SheetNames[1])).toEqual([{ A: 2 }]);
  });

  it('si quien descarga se va, deja de leer la base', async () => {
    let closed = false;
    let parts = 0;
    async function* endless() {
      try {
        for (;;) {
          parts++;
          await new Promise((r) => setImmediate(r));
          yield Array.from({ length: 2_000 }, (_, i) => ({ T: `fila ${i} ${'x'.repeat(40)}` }));
        }
      } finally {
        closed = true;
      }
    }
    // Un destino lento que se cae en la tercera escritura
    let writes = 0;
    const out = new Writable({
      highWaterMark: 16,
      write(_chunk, _enc, done) {
        if (++writes === 3) {
          out.destroy();
          return;
        }
        setImmediate(done);
      },
    });
    out.on('error', () => undefined);
    await expect(writeXlsx(out, [{ name: 'X', columns: [{ title: 'T' }], rows: endless() }])).rejects.toBeInstanceOf(DownloadCancelled);
    expect(closed).toBe(true);
    expect(parts).toBeLessThan(10);
  });
});

describe('columnLetter y escapeXml', () => {
  it('A, Z, AA, AZ, BA', () => {
    expect([0, 25, 26, 51, 52].map(columnLetter)).toEqual(['A', 'Z', 'AA', 'AZ', 'BA']);
  });
  it('quita los caracteres que XML no admite', () => {
    expect(escapeXml('a\u0001b & <c>')).toBe('ab &amp; &lt;c&gt;');
  });
});

describe('readInParts', () => {
  function fakeDataSource(total: number) {
    const calls: Array<[string, unknown[] | undefined]> = [];
    let served = 0;
    let released = false;
    const runner = {
      connect: async () => undefined,
      release: async () => {
        released = true;
      },
      query: async (sql: string, params?: unknown[]) => {
        calls.push([sql, params]);
        const fetch = /^FETCH (\d+)/.exec(sql);
        if (!fetch) return [];
        const n = Math.min(Number(fetch[1]), total - served);
        const rows = Array.from({ length: n }, (_, i) => ({ id: served + i }));
        served += n;
        return rows;
      },
    };
    return { dataSource: { createQueryRunner: () => runner } as never, calls, isReleased: () => released };
  }

  it('lee de a partes con un cursor de solo lectura y al final libera la conexión', async () => {
    const { dataSource, calls, isReleased } = fakeDataSource(7);
    const parts: number[] = [];
    for await (const part of readInParts<{ id: number }>(dataSource, 'SELECT id FROM t WHERE x = $1', ['a'], 3)) parts.push(part.length);
    expect(parts).toEqual([3, 3, 1]);
    expect(calls[0][0]).toBe('BEGIN READ ONLY');
    expect(calls[1]).toEqual(['DECLARE eve_parts NO SCROLL CURSOR FOR SELECT id FROM t WHERE x = $1', ['a']]);
    expect(calls.at(-1)?.[0]).toBe('ROLLBACK');
    expect(isReleased()).toBe(true);
  });

  it('whole (un Excel que se lee entero): la base planea para leer todo, dentro de la misma transacción', async () => {
    const { dataSource, calls } = fakeDataSource(2);
    for await (const part of readInParts(dataSource, 'SELECT 1', [], 10, { whole: true })) expect(part).toHaveLength(2);
    expect(calls.slice(0, 3).map((c) => c[0])).toEqual(['BEGIN READ ONLY', 'SET LOCAL cursor_tuple_fraction = 1', 'DECLARE eve_parts NO SCROLL CURSOR FOR SELECT 1']);
  });

  it('si se deja de leer a mitad, también cierra y libera', async () => {
    const { dataSource, calls, isReleased } = fakeDataSource(100);
    for await (const part of readInParts(dataSource, 'SELECT 1', [], 10)) {
      expect(part).toHaveLength(10);
      break;
    }
    expect(calls.at(-1)?.[0]).toBe('ROLLBACK');
    expect(isReleased()).toBe(true);
  });
});

describe('sendXlsx — turnos', () => {
  it(`hasta ${XLSX_AT_ONCE} a la vez; las demás esperan su turno y ninguna se cuela`, async () => {
    let max = 0;
    const slow = (n: number) =>
      (async function* () {
        for (let i = 0; i < n; i++) {
          max = Math.max(max, xlsxTurns().running);
          await new Promise((r) => setTimeout(r, 3));
          yield [{ A: i }];
        }
      })();
    const response = () => Object.assign(new PassThrough(), { setHeader: () => undefined, headersSent: false });
    const all = Array.from({ length: 7 }, (_, i) => {
      const res = response();
      res.resume();
      return sendXlsx(res, `x${i}.xlsx`, [{ name: 'X', columns: [{ title: 'A' }], rows: slow(4) }]);
    });
    const results = await Promise.all(all);
    expect(results.every((r) => r?.rows === 4)).toBe(true);
    expect(max).toBe(XLSX_AT_ONCE);
    expect(xlsxTurns()).toEqual({ running: 0, waiting: 0 });
  });
});

// Tanda A4, hallazgos n.º 88 y 170 de la sesión A
describe('sendXlsx — quien no lee y quien se fue', () => {
  // Una conexión que no lee nada: lo primero que se le escribe ya queda esperando
  const stuck = () => {
    const out = new Writable({ highWaterMark: 1, write: () => undefined });
    return Object.assign(out, {
      setHeader: () => undefined,
      headersSent: false,
      status: vi.fn(function (this: unknown) {
        return this;
      }),
      json: vi.fn(),
    });
  };
  const sheet = (): XlsxSheet[] => [{ name: 'X', columns: [{ title: 'A' }], rows: (async function* () { yield [{ A: 'x'.repeat(5000) }]; })() }];

  it('si quien descarga no lee, la descarga se corta a los maxMs y cierra la conexión', async () => {
    const out = new Writable({ highWaterMark: 1, write: () => undefined });
    out.write('x');
    await expect(drained(out, 30)).rejects.toBeInstanceOf(DownloadCancelled);
    expect(out.destroyed).toBe(true);
  });

  it('las que esperan turno y se van salen de la fila; con demasiadas de una misma campaña, 503 en español', async () => {
    const running = Array.from({ length: XLSX_AT_ONCE }, () => stuck());
    const first = running.map((res, i) => sendXlsx(res, `r${i}.xlsx`, sheet()));
    await vi.waitFor(() => expect(xlsxTurns()).toEqual({ running: XLSX_AT_ONCE, waiting: 0 }));
    const waiting = Array.from({ length: 8 }, () => stuck());
    const queued = waiting.map((res, i) => sendXlsx(res, `w${i}.xlsx`, sheet()));
    await vi.waitFor(() => expect(xlsxTurns().waiting).toBe(8));
    // La novena de la misma campaña ya no espera: 503 enseguida
    const extra = stuck();
    await expect(sendXlsx(extra, 'extra.xlsx', sheet())).resolves.toBeNull();
    expect(extra.status).toHaveBeenCalledWith(503);
    expect(extra.json).toHaveBeenCalledWith(expect.objectContaining({ message: XLSX_BUSY }));
    // Las que esperaban y se van salen de la fila sin armarse
    for (const res of waiting) res.destroy();
    await Promise.all(queued);
    expect(xlsxTurns()).toEqual({ running: XLSX_AT_ONCE, waiting: 0 });
    for (const res of running) res.destroy();
    await Promise.all(first);
    expect(xlsxTurns()).toEqual({ running: 0, waiting: 0 });
  });
});
