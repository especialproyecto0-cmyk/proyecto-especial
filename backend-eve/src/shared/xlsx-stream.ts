// Excel grandes por partes (docs/contexto.md, punto 58). SheetJS arma el archivo entero
// de una vez y sin parar: con los 287 mil afiliados de una campaña grande eran 15 s con el
// servidor detenido para todos, 148 MB sin comprimir y 1,5 GB más de memoria. Aquí el
// archivo sale mientras se lee la base, de a pedazos y comprimido: el servidor sigue
// atendiendo a los demás entre pedazo y pedazo, y la memoria no crece con el archivo.
//
// Un .xlsx es un .zip con unos pocos XML. Las celdas de texto van dentro de la hoja
// («inlineStr»): Excel, LibreOffice y Google Sheets las abren igual, y nunca son fórmulas.
// Cada pedazo se comprime aparte (en los hilos de zlib, no en el del servidor) y los
// pedazos se pegan como un solo «deflate», igual que hace pigz.
import { crc32 as nodeCrc32, deflateRaw, constants } from 'node:zlib';
import { promisify } from 'node:util';
import type { Writable } from 'node:stream';
import { tenantStorage } from '../tenancy/tenant-context.js';
import { TurnLeft, Turns, TurnsBusy } from './turns.js';

export type XlsxCell = string | number | boolean | null | undefined;
export type XlsxRow = Record<string, XlsxCell>;

export interface XlsxColumn {
  // El título de la columna, y también la llave de cada fila
  title: string;
  // Ancho en caracteres
  width?: number;
}

export interface XlsxSheet {
  name: string;
  columns: XlsxColumn[];
  // Las filas, de a partes (lo que devuelva cada consulta a la base)
  rows: AsyncIterable<XlsxRow[]> | Iterable<XlsxRow[]>;
  // Lo que dice la hoja si no hay filas
  empty?: string;
}

// Excel no abre hojas de más de 1.048.576 filas: lo que pase sigue en «Hoja (2)»
export const MAX_SHEET_ROWS = 1_048_575;
// Excel corta el texto de una celda en 32.767 caracteres
const MAX_CELL_TEXT = 32_767;
// Filas por cada pedazo que se comprime y se manda (unos 10 ms de trabajo del servidor)
const ROWS_PER_PIECE = 1_000;
// Cuántas descargas grandes se arman a la vez; las demás esperan su turno
export const XLSX_AT_ONCE = 3;
// Lo más que se espera a que quien descarga reciba lo que ya salió. Si no lee (la pestaña abierta y quieta, o alguien
// que lo hace a propósito), la descarga se corta: así suelta su turno y lo que tenía tomado en la base, que dejaba
// esperando sin fin a borrar o restaurar la campaña (tanda A4, hallazgo n.º 170).
export const DRAIN_MAX_MS = 120_000;
export const XLSX_BUSY = 'Hay muchas descargas preparándose. Intenta de nuevo en un momento.';

const ZIP_LIMIT = 0xffff_ffff;

const deflate = promisify(deflateRaw);

// ---- CRC-32 (el de zlib si la versión de Node lo trae) ----

let crcTable: Uint32Array | null = null;
function jsCrc32(data: Buffer, previous = 0): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = (previous ^ 0xffffffff) >>> 0;
  for (let i = 0; i < data.length; i++) crc = crcTable[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
const crc32: (data: Buffer, previous?: number) => number = typeof nodeCrc32 === 'function' ? nodeCrc32 : jsCrc32;

// ---- El .zip, escrito mientras sale ----

// Quien descargaba se fue (cerró la pestaña o se cayó la señal): se deja de leer la base
export class DownloadCancelled extends Error {
  constructor() {
    super('La descarga se canceló');
  }
}

interface ZipEntry {
  name: Buffer;
  crc: number;
  compressed: number;
  size: number;
  offset: number;
}

// Fecha y hora del .zip (formato de MS-DOS)
function dosTime(date: Date): { time: number; day: number } {
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    day: ((Math.max(date.getFullYear(), 1980) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

// Banderas: bit 3 (el tamaño y el CRC van después de los datos) y bit 11 (nombres en UTF-8)
const FLAGS = 0x0808;
const DEFLATE = 8;
const VERSION = 20;

// Espera a que quien descarga reciba lo que ya salió. Si se va, o si pasan maxMs sin que lea, la descarga se corta
// (DownloadCancelled) y se cierra la conexión (ver DRAIN_MAX_MS)
export function drained(out: Writable, maxMs = DRAIN_MAX_MS): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const stalled = setTimeout(() => {
      cancel();
      out.destroy();
    }, maxMs);
    const done = () => {
      clearTimeout(stalled);
      out.off('drain', drain);
      out.off('close', cancel);
      out.off('error', cancel);
    };
    const drain = () => (done(), resolve());
    const cancel = () => (done(), reject(new DownloadCancelled()));
    out.once('drain', drain);
    out.once('close', cancel);
    out.once('error', cancel);
  });
}

export class ZipStream {
  private offset = 0;
  private readonly entries: ZipEntry[] = [];
  private readonly stamp = dosTime(new Date());
  private gone = false;

  constructor(
    private readonly out: Writable,
    private readonly level = 6,
  ) {
    out.once('close', () => (this.gone = true));
  }

  private async put(data: Buffer): Promise<void> {
    if (this.gone || this.out.destroyed) throw new DownloadCancelled();
    this.offset += data.length;
    if (this.offset > ZIP_LIMIT) throw new Error('El archivo pasa de 4 GB');
    if (this.out.write(data)) return;
    await drained(this.out);
  }

  // Un archivo del .zip, de a pedazos de texto
  async file(name: string, pieces: AsyncIterable<string> | Iterable<string>): Promise<void> {
    const nameBytes = Buffer.from(name, 'utf8');
    const offset = this.offset;
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(VERSION, 4);
    header.writeUInt16LE(FLAGS, 6);
    header.writeUInt16LE(DEFLATE, 8);
    header.writeUInt16LE(this.stamp.time, 10);
    header.writeUInt16LE(this.stamp.day, 12);
    // CRC y tamaños en 0: van en el descriptor de después
    header.writeUInt16LE(nameBytes.length, 26);
    await this.put(Buffer.concat([header, nameBytes]));

    let crc = 0;
    let size = 0;
    let compressed = 0;
    let pending: Buffer | null = null;
    // Cada pedazo se comprime sin cerrar (Z_SYNC_FLUSH); el último cierra el «deflate»
    const send = async (data: Buffer, last: boolean) => {
      const out = await deflate(data, { level: this.level, finishFlush: last ? constants.Z_FINISH : constants.Z_SYNC_FLUSH });
      compressed += out.length;
      await this.put(out);
    };
    for await (const piece of pieces) {
      if (!piece) continue;
      if (pending) await send(pending, false);
      pending = Buffer.from(piece, 'utf8');
      crc = crc32(pending, crc);
      size += pending.length;
      if (size > ZIP_LIMIT) throw new Error('El archivo pasa de 4 GB');
    }
    await send(pending ?? Buffer.alloc(0), true);

    const descriptor = Buffer.alloc(16);
    descriptor.writeUInt32LE(0x08074b50, 0);
    descriptor.writeUInt32LE(crc >>> 0, 4);
    descriptor.writeUInt32LE(compressed, 8);
    descriptor.writeUInt32LE(size, 12);
    await this.put(descriptor);
    this.entries.push({ name: nameBytes, crc: crc >>> 0, compressed, size, offset });
  }

  // El índice del .zip y el final
  async finish(): Promise<void> {
    const start = this.offset;
    for (const e of this.entries) {
      const h = Buffer.alloc(46);
      h.writeUInt32LE(0x02014b50, 0);
      h.writeUInt16LE(VERSION, 4);
      h.writeUInt16LE(VERSION, 6);
      h.writeUInt16LE(FLAGS, 8);
      h.writeUInt16LE(DEFLATE, 10);
      h.writeUInt16LE(this.stamp.time, 12);
      h.writeUInt16LE(this.stamp.day, 14);
      h.writeUInt32LE(e.crc, 16);
      h.writeUInt32LE(e.compressed, 20);
      h.writeUInt32LE(e.size, 24);
      h.writeUInt16LE(e.name.length, 28);
      h.writeUInt32LE(e.offset, 42);
      await this.put(Buffer.concat([h, e.name]));
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(this.entries.length, 8);
    end.writeUInt16LE(this.entries.length, 10);
    end.writeUInt32LE(this.offset - start, 12);
    end.writeUInt32LE(start, 16);
    await this.put(end);
    await new Promise<void>((resolve) => this.out.end(resolve));
  }
}

// ---- Las hojas ----

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

// Lo que XML no admite (caracteres de control) se quita; & < > " se escriben como entidades
// eslint-disable-next-line no-control-regex -- justamente: los caracteres de control que XML no admite
const BAD_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;
const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
export function escapeXml(text: string): string {
  return text.replace(BAD_XML, '').replace(/[&<>"]/g, (c) => ESCAPES[c]);
}

// 0 → A, 25 → Z, 26 → AA
export function columnLetter(index: number): string {
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function cellXml(value: XlsxCell, ref: string, style = ''): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'number') return Number.isFinite(value) ? `<c r="${ref}"${style}><v>${value}</v></c>` : '';
  let text = typeof value === 'boolean' ? (value ? 'Sí' : 'No') : String(value);
  if (text.length > MAX_CELL_TEXT) text = text.slice(0, MAX_CELL_TEXT);
  const space = /^\s|\s$/.test(text) ? ' xml:space="preserve"' : '';
  return `<c r="${ref}"${style} t="inlineStr"><is><t${space}>${escapeXml(text)}</t></is></c>`;
}

// Nombre de hoja válido para Excel: sin []:*?/\, hasta 31 letras y sin repetirse
function sheetName(name: string, suffix: string, taken: Set<string>): string {
  const base = name.replace(/[[\]:*?/\\]/g, ' ').trim() || 'Hoja';
  let candidate = base.slice(0, 31 - suffix.length) + suffix;
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) {
    const extra = ` ${n}`;
    candidate = base.slice(0, 31 - suffix.length - extra.length) + suffix + extra;
  }
  taken.add(candidate.toLowerCase());
  return candidate;
}

const STYLES =
  XML_HEAD +
  `<styleSheet xmlns="${NS}">` +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '</styleSheet>';

// Escribe el .xlsx en `out` mientras llegan las filas. Devuelve cuántas filas salieron.
export async function writeXlsx(
  out: Writable,
  sheets: XlsxSheet[],
  options: { maxSheetRows?: number; level?: number } = {},
): Promise<{ rows: number }> {
  const maxRows = options.maxSheetRows ?? MAX_SHEET_ROWS;
  const zip = new ZipStream(out, options.level);
  const written: string[] = [];
  const taken = new Set<string>();
  let total = 0;

  for (const sheet of sheets) {
    const keys = sheet.columns.map((c) => c.title);
    const letters = keys.map((_, i) => columnLetter(i));
    const head =
      XML_HEAD +
      `<worksheet xmlns="${NS}" xmlns:r="${REL_NS}">` +
      // La fila de títulos queda fija al bajar
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      (sheet.columns.some((c) => c.width)
        ? `<cols>${sheet.columns
            .map((c, i) => (c.width ? `<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"/>` : ''))
            .join('')}</cols>`
        : '') +
      '<sheetData>' +
      `<row r="1">${keys.map((k, i) => cellXml(k, `${letters[i]}1`, ' s="1"')).join('')}</row>`;

    const source = (Symbol.asyncIterator in sheet.rows ? sheet.rows[Symbol.asyncIterator]() : sheet.rows[Symbol.iterator]()) as
      AsyncIterator<XlsxRow[]> | Iterator<XlsxRow[]>;
    let carry: XlsxRow[] = [];
    let finished = false;
    try {
      for (let part = 0; ; part++) {
        // ¿Queda algo para otra hoja?
        while (part > 0 && !carry.length && !finished) {
          const next = await source.next();
          if (next.done) finished = true;
          else carry = next.value;
        }
        if (part > 0 && !carry.length) break;
        let count = 0;
        async function* pieces(): AsyncGenerator<string> {
          yield head;
          while (count < maxRows) {
            let batch: XlsxRow[];
            if (carry.length) {
              batch = carry;
              carry = [];
            } else {
              const next = await source.next();
              if (next.done) {
                finished = true;
                break;
              }
              batch = next.value;
            }
            if (batch.length > maxRows - count) {
              carry = batch.slice(maxRows - count);
              batch = batch.slice(0, maxRows - count);
            }
            // De a ROWS_PER_PIECE filas: entre pedazo y pedazo el servidor atiende a los demás
            for (let from = 0; from < batch.length; from += ROWS_PER_PIECE) {
              let xml = '';
              for (const row of batch.slice(from, from + ROWS_PER_PIECE)) {
                const r = count + 2;
                let cells = '';
                for (let i = 0; i < keys.length; i++) cells += cellXml(row[keys[i]], `${letters[i]}${r}`);
                xml += `<row r="${r}">${cells}</row>`;
                count++;
              }
              yield xml;
            }
          }
          if (count === 0 && part === 0 && sheet.empty) yield `<row r="2">${cellXml(sheet.empty, 'A2')}</row>`;
          yield '</sheetData></worksheet>';
        }
        written.push(sheetName(sheet.name, part === 0 ? '' : ` (${part + 1})`, taken));
        await zip.file(`xl/worksheets/sheet${written.length}.xml`, pieces());
        total += count;
        if (finished) break;
      }
    } finally {
      // Si se cortó a mitad, la lectura de la base se cierra (y la conexión queda libre)
      if (!finished) await source.return?.();
    }
  }

  // Lo del libro va al final: ahí ya se sabe cuántas hojas salieron
  await zip.file('xl/styles.xml', [STYLES]);
  await zip.file('xl/workbook.xml', [
    XML_HEAD +
      `<workbook xmlns="${NS}" xmlns:r="${REL_NS}"><bookViews><workbookView/></bookViews><sheets>` +
      written.map((name, i) => `<sheet name="${escapeXml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
      '</sheets></workbook>',
  ]);
  await zip.file('xl/_rels/workbook.xml.rels', [
    XML_HEAD +
      `<Relationships xmlns="${PKG_REL_NS}">` +
      written.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL_NS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
      `<Relationship Id="rId${written.length + 1}" Type="${REL_NS}/styles" Target="styles.xml"/>` +
      '</Relationships>',
  ]);
  await zip.file('_rels/.rels', [
    XML_HEAD +
      `<Relationships xmlns="${PKG_REL_NS}"><Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  ]);
  await zip.file('[Content_Types].xml', [
    XML_HEAD +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      written
        .map(
          (_, i) =>
            `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
        )
        .join('') +
      '</Types>',
  ]);
  await zip.finish();
  return { rows: total };
}

// ---- La respuesta ----

// Turnos: hasta XLSX_AT_ONCE descargas a la vez; las demás esperan (la pantalla dice «Preparando…»). Se reparten entre
// campañas (una que pide muchas no hace esperar a las demás), con tope de cuántas esperan, y la de quien se fue sale de
// la fila sin armarse (tanda A4, hallazgo n.º 88; ver shared/turns.ts).
const XLSX_TURNS = new Turns(XLSX_AT_ONCE, { waiting: 30, perOwner: 8 });

// Para las pruebas: cuántas descargas se están armando y cuántas esperan
export const xlsxTurns = () => XLSX_TURNS.state;

export interface XlsxResponse extends Writable {
  setHeader(name: string, value: string): unknown;
  headersSent: boolean;
}

// Manda el Excel a quien lo pidió. Lo que pueda fallar (permisos, filtros) hay que revisarlo
// antes: una vez empieza a salir el archivo ya no se puede responder con un error; si algo
// falla a mitad, la descarga se corta y la pantalla dice que no se pudo.
export async function sendXlsx(
  res: XlsxResponse,
  fileName: string,
  sheets: XlsxSheet[],
  log?: { error: (message: string) => void },
): Promise<{ rows: number } | null> {
  const left = new AbortController();
  res.once('close', () => left.abort());
  try {
    return await XLSX_TURNS.run(
      async () => {
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
        res.setHeader('Cache-Control', 'no-store');
        return await writeXlsx(res, sheets);
      },
      { owner: String(tenantStorage.getStore()?.campaignId ?? ''), signal: left.signal },
    );
  } catch (error) {
    // Muchas esperando: se le dice que intente en un momento (todavía no salió nada del archivo)
    const status = (res as { status?: (code: number) => { json: (body: unknown) => unknown } }).status;
    if (error instanceof TurnsBusy && !res.headersSent && typeof status === 'function') {
      status.call(res, 503).json({ statusCode: 503, message: XLSX_BUSY });
      return null;
    }
    if (!(error instanceof DownloadCancelled || error instanceof TurnLeft))
      log?.error(`No se pudo terminar «${fileName}»: ${(error as Error).message}`);
    res.destroy();
    return null;
  }
}
