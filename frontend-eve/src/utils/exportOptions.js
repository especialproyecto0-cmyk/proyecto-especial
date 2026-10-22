// Cómo sale el archivo — se elige en la vista previa (pages/ExportPreview.jsx),
// igual para todos los informes: papel, orientación, tamaño de letra y qué
// columnas salen (y en qué orden). Se recuerda por "forma de tabla": el mismo
// informe (las mismas columnas) vuelve a salir como se dejó la última vez.

export const PAPERS = {
  carta: { label: 'Carta', format: 'letter' },
  oficio: { label: 'Oficio', format: [612, 936] }, // 21,6 × 33 cm, el oficio de aquí
}
export const ORIENTATIONS = { landscape: 'Horizontal', portrait: 'Vertical' }
export const SIZES = { compacta: 'Compacta', normal: 'Normal', grande: 'Grande' }

export const DEFAULT_OPTIONS = {
  page: { paper: 'carta', orientation: 'landscape', size: 'normal' },
  columns: { hidden: [], order: [] },
}

// Letra de las tablas para cada tamaño
export const TABLE_FONT = {
  compacta: { fontSize: 7, cellPadding: 2.5 },
  normal: { fontSize: 8, cellPadding: 4 },
  grande: { fontSize: 10, cellPadding: 5 },
}

export function pageLabel(page) {
  return `${PAPERS[page.paper]?.label ?? 'Carta'} ${ORIENTATIONS[page.orientation]?.toLowerCase() ?? 'horizontal'}`
}

// Columnas que siempre salen y no se mueven
const FIXED = ['#']

// La misma columna con otro nombre (ej. al ordenar por apellido el nombre se
// titula distinto): para elegir columnas cuentan como una sola.
const ALIASES = {
  'Afiliado (apellidos, nombres)': 'Nombre Afiliado',
  'Apellidos y nombres': 'Nombre',
  'Coordinador (apellidos, nombres)': 'Nombre del Coordinador',
}
export const canonical = (column) => ALIASES[column] ?? column

// Las columnas en el orden de aparición, como las pone el Excel
export function columnsOf(rows) {
  const seen = new Set()
  for (const row of rows) for (const key of Object.keys(row)) seen.add(key)
  return [...seen]
}

export function isFixed(column) {
  return FIXED.includes(column)
}

// Las columnas en el orden elegido (las que no se movieron, en su lugar de siempre)
export function orderedColumns(columns, choice = DEFAULT_OPTIONS.columns) {
  const rank = new Map((choice.order ?? []).map((c, i) => [c, i]))
  const movable = columns.filter((c) => !isFixed(c)).map((c, i) => ({ c, r: rank.has(canonical(c)) ? rank.get(canonical(c)) : null, i }))
  // Las que están en el orden elegido se reparten en ese orden; las demás quedan donde estaban
  const chosen = movable.filter((m) => m.r !== null).sort((a, b) => a.r - b.r)
  let next = 0
  const placed = movable.map((m) => (m.r === null ? m.c : chosen[next++].c))
  return [...columns.filter(isFixed), ...placed]
}

export function visibleColumns(columns, choice = DEFAULT_OPTIONS.columns) {
  const hidden = new Set(choice.hidden ?? [])
  return orderedColumns(columns, choice).filter((c) => isFixed(c) || !hidden.has(canonical(c)))
}

const TOTAL = /^(SUB)?TOTAL\b/i

// Las filas solo con las columnas elegidas, en su orden. Si la etiqueta de un
// total ("TOTAL", "Subtotal") quedaba en una columna oculta, pasa a la primera
// visible — un total sin su etiqueta no se entiende.
export function applyColumns(rows, choice = DEFAULT_OPTIONS.columns) {
  if (rows.length === 0) return rows
  const all = columnsOf(rows)
  const cols = visibleColumns(all, choice)
  if (cols.length === all.length && cols.every((c, i) => c === all[i])) return rows
  const firstText = cols.find((c) => !isFixed(c))
  const hidden = all.filter((c) => !cols.includes(c))
  return rows.map((row) => {
    const out = Object.fromEntries(cols.map((c) => [c, row[c] ?? '']))
    const lost = hidden.map((c) => row[c]).find((v) => TOTAL.test(String(v ?? '')))
    if (lost && firstText && !cols.some((c) => TOTAL.test(String(out[c])))) {
      out[firstText] = out[firstText] !== '' ? `${lost} · ${out[firstText]}` : lost
    }
    return out
  })
}

// Llave de memoria: las columnas de la tabla (no el nombre del archivo, que
// cambia con la fecha o el coordinador elegido)
export function optionsKey(columns) {
  const text = [...new Set(columns.map(canonical))].sort().join('|')
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0
  return `export_options:${(h >>> 0).toString(36)}`
}

// defaultPage: el papel con el que sale la primera vez (ej. la ficha de una persona, vertical)
// defaultColumns: { hidden, order } con que sale la primera vez (ej. Exportar: los datos
// del líder y del coordinador, desmarcados hasta que se elijan)
export function loadOptions(columns, defaultPage, defaultColumns) {
  const base = {
    page: defaultPage ? { ...DEFAULT_OPTIONS.page, ...defaultPage } : DEFAULT_OPTIONS.page,
    columns: defaultColumns ? { ...DEFAULT_OPTIONS.columns, ...defaultColumns } : DEFAULT_OPTIONS.columns,
  }
  try {
    const saved = JSON.parse(localStorage.getItem(optionsKey(columns)) || 'null')
    return saved ? { page: { ...base.page, ...saved.page }, columns: { ...base.columns, ...saved.columns } } : base
  } catch {
    return base
  }
}

export function saveOptions(columns, options) {
  try {
    localStorage.setItem(optionsKey(columns), JSON.stringify(options))
  } catch {
    // sin almacenamiento: solo dura esta vez
  }
}
