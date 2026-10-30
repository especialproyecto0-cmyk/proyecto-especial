// Lee un .zip en el navegador foto por foto, sin cargarlo entero en memoria:
// primero el índice del final del archivo y después, al pedir cada foto, solo
// sus bytes (los descomprime el propio navegador, DecompressionStream). Sirve
// para .zip de varios GB (ZIP64). Solo lo que se necesita para fotos:
// guardadas tal cual (método 0) o comprimidas (método 8, deflate).

const EOCD = 0x06054b50
const ZIP64_LOCATOR = 0x07064b50
const ZIP64_EOCD = 0x06064b50
const CENTRAL = 0x02014b50
const LOCAL = 0x04034b50
const MAX_TAIL = 65_535 + 22

const read = async (file, start, end) => new DataView(await file.slice(start, end).arrayBuffer())
const u64 = (view, at) => Number(view.getBigUint64(at, true))

function decodeName(bytes, utf8) {
  try {
    // Sin la marca de UTF-8, muchos .zip igual vienen en UTF-8; si no, en latin1
    return new TextDecoder('utf-8', { fatal: !utf8 }).decode(bytes)
  } catch {
    return new TextDecoder('latin1').decode(bytes)
  }
}

// Dónde empieza el índice y cuántas entradas tiene
async function directory(file) {
  const tailStart = Math.max(0, file.size - MAX_TAIL)
  const tail = await read(file, tailStart, file.size)
  let at = -1
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === EOCD) {
      at = i
      break
    }
  }
  if (at < 0) throw new Error('No es un .zip, o está dañado')
  let count = tail.getUint16(at + 10, true)
  let size = tail.getUint32(at + 12, true)
  let offset = tail.getUint32(at + 16, true)
  if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) {
    const locatorAt = tailStart + at - 20
    const locator = await read(file, locatorAt, locatorAt + 20)
    if (locator.getUint32(0, true) !== ZIP64_LOCATOR) throw new Error('No es un .zip, o está dañado')
    const recordAt = u64(locator, 8)
    const record = await read(file, recordAt, recordAt + 56)
    if (record.getUint32(0, true) !== ZIP64_EOCD) throw new Error('No es un .zip, o está dañado')
    count = u64(record, 32)
    size = u64(record, 40)
    offset = u64(record, 48)
  }
  return { count, size, offset }
}

// Las entradas del .zip (sin carpetas): { name, size, read() → Blob }
export async function zipEntries(file) {
  const { count, size, offset } = await directory(file)
  const view = await read(file, offset, offset + size)
  const entries = []
  let p = 0
  for (let i = 0; i < count && p + 46 <= view.byteLength; i++) {
    if (view.getUint32(p, true) !== CENTRAL) throw new Error('El .zip está dañado')
    const flags = view.getUint16(p + 8, true)
    const method = view.getUint16(p + 10, true)
    let compressed = view.getUint32(p + 20, true)
    let original = view.getUint32(p + 24, true)
    const nameLength = view.getUint16(p + 28, true)
    const extraLength = view.getUint16(p + 30, true)
    const commentLength = view.getUint16(p + 32, true)
    let local = view.getUint32(p + 42, true)
    const name = decodeName(new Uint8Array(view.buffer, view.byteOffset + p + 46, nameLength), Boolean(flags & 0x800))
    // ZIP64: los tamaños y el lugar que no cabían en 4 bytes van en el campo extra 0x0001
    let e = p + 46 + nameLength
    const extraEnd = e + extraLength
    while (e + 4 <= extraEnd) {
      const id = view.getUint16(e, true)
      const len = view.getUint16(e + 2, true)
      if (id === 0x0001) {
        let q = e + 4
        if (original === 0xffffffff) {
          original = u64(view, q)
          q += 8
        }
        if (compressed === 0xffffffff) {
          compressed = u64(view, q)
          q += 8
        }
        if (local === 0xffffffff) local = u64(view, q)
      }
      e += 4 + len
    }
    p = extraEnd + commentLength
    if (name.endsWith('/')) continue
    const entry = { name, size: original, method }
    entry.read = async () => {
      const header = await read(file, local, local + 30)
      if (header.getUint32(0, true) !== LOCAL) throw new Error('El .zip está dañado')
      const start = local + 30 + header.getUint16(26, true) + header.getUint16(28, true)
      const data = file.slice(start, start + compressed)
      if (method === 0) return data
      if (method === 8) return new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob()
      throw new Error('Ese .zip usa una compresión que no se puede leer aquí')
    }
    entries.push(entry)
  }
  return entries
}
