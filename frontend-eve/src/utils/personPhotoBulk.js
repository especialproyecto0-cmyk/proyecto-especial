// Cargas › Fotos de personas: de los archivos (sueltos o dentro de un .zip) a
// lo que se va a subir. La cédula sale del nombre del archivo (1045000000.jpg,
// «CC 1.045.000.000.jpg», «1045000000 (1).jpg»). Funciones puras: la pantalla
// está en pages/PersonPhotosPanel.jsx y el lector de .zip en zipReader.js.

const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' }

const baseName = (name) =>
  String(name ?? '')
    .split(/[\\/]/)
    .pop()
const extension = (name) => (/\.([A-Za-z0-9]+)$/.exec(baseName(name))?.[1] ?? '').toLowerCase()

// Los que vienen dentro del .zip pero no son de nadie (carpetas de Mac, ocultos)
export const isJunk = (name) => /(^|\/)__MACOSX\//.test(name) || baseName(name).startsWith('.')

export const imageType = (name) => TYPES[extension(name)] ?? null
export const isZip = (name) => extension(name) === 'zip'

// La cédula del nombre: el primer grupo de números (sin los puntos de miles), hasta 10 dígitos
export function cedulaFromName(name) {
  const stem = baseName(name)
    .replace(/\.[A-Za-z0-9]+$/, '')
    .replace(/(\d)\.(?=\d)/g, '$1')
  const digits = /\d+/.exec(stem)?.[0] ?? ''
  return digits.length >= 1 && digits.length <= 10 ? digits : null
}

// items: [{ name, read }] → los que sirven, y los que no con su motivo
export function sortFiles(items) {
  const ok = []
  const skipped = []
  const seen = new Map()
  for (const item of items) {
    if (!imageType(item.name)) {
      skipped.push({ name: item.name, reason: 'No es una foto (jpg, png o webp)' })
      continue
    }
    const cedula = cedulaFromName(item.name)
    if (!cedula) {
      skipped.push({ name: item.name, reason: 'El nombre no tiene una cédula' })
      continue
    }
    if (seen.has(cedula)) {
      skipped.push({ name: item.name, cedula, reason: `Repetida: ya viene en ${seen.get(cedula)}` })
      continue
    }
    seen.set(cedula, baseName(item.name))
    ok.push({ ...item, cedula })
  }
  return { ok, skipped }
}

// Con lo que respondió el servidor (bulk/check): a quién se le pone, quién ya tiene y quién no es de la campaña
export function planUpload(ok, check) {
  const people = new Map((check?.people ?? []).map((p) => [p.cedula, p]))
  const plan = { toSave: [], hadPhoto: [], missing: [] }
  for (const item of ok) {
    const person = people.get(item.cedula)
    if (!person) plan.missing.push(item)
    else if (person.hasPhoto) plan.hadPhoto.push({ ...item, personName: person.name })
    else plan.toSave.push({ ...item, personName: person.name })
  }
  return plan
}

// De a cuántas se pide permiso y se guardan (el servidor recibe hasta 50)
export const BATCH = 10

export function chunks(list, size = BATCH) {
  const out = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

// El Excel de las que no quedaron: archivo, cédula y por qué
export function notSavedRows(groups) {
  return groups.flatMap(({ items, reason }) =>
    items.map((i) => ({ ARCHIVO: baseName(i.name), CEDULA: i.cedula ?? '', MOTIVO: i.reason ?? reason })),
  )
}
