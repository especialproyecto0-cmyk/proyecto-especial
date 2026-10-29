import { TEMPLATE_COLUMNS, TEMPLATE_ROWS, leaderOption, templateFileName } from './offlineExcel.js'

// La plantilla de «Digitar sin internet» (ver OfflineExcelPanel): un Excel
// con la hoja «Digitar» (lo único que se llena), las listas para escoger
// (líderes del digitador, barrios y ciudades, en una hoja escondida) y las
// instrucciones. Con rows (las filas con error de una revisión) sale ya
// llena, con una columna más que dice qué corregir.
// exceljs pesa: se carga solo al bajar la plantilla.

const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF5FC' } }
const SHEET = 'Digitar'
const LISTS = 'Listas'

export async function downloadTemplate({ name, campaign = '', leaders, barrios = [], cities = [], rows = [], forAdmin = false }) {
  const mod = await import('exceljs')
  const ExcelJS = mod.default ?? mod
  const wb = new ExcelJS.Workbook()
  wb.creator = 'EVE'
  const fixing = rows.length > 0

  const sheet = wb.addWorksheet(SHEET, { views: [{ state: 'frozen', ySplit: 1 }] })
  const help = wb.addWorksheet('Instrucciones')
  const lists = wb.addWorksheet(LISTS, { state: 'hidden' })

  // Las listas para escoger, cada una en su columna
  const columnOf = (values, col, title) => {
    lists.getCell(1, col).value = title
    values.forEach((value, i) => {
      lists.getCell(i + 2, col).value = value
    })
    return `${LISTS}!$${String.fromCharCode(64 + col)}$2:$${String.fromCharCode(64 + col)}$${Math.max(values.length, 1) + 1}`
  }
  const leaderRange = columnOf(leaders.map(leaderOption), 1, 'LIDERES')
  const barrioRange = columnOf(barrios, 2, 'BARRIOS')
  const cityRange = columnOf(cities, 3, 'CIUDADES')

  sheet.columns = [
    ...TEMPLATE_COLUMNS.map((c) => ({ header: c.key, key: c.key, width: c.width })),
    ...(fixing ? [{ header: 'QUÉ CORREGIR', key: 'ERROR', width: 55 }] : []),
  ]
  const header = sheet.getRow(1)
  header.font = { bold: true }
  header.fill = HEADER_FILL
  header.height = 20
  for (const key of ['CEDULA', 'TELCELU']) sheet.getColumn(key).numFmt = '0'

  for (const row of rows) {
    const added = sheet.addRow({
      ...Object.fromEntries(TEMPLATE_COLUMNS.map((c) => [c.key, row[c.field] ?? ''])),
      ERROR: row.message,
    })
    added.getCell('ERROR').font = { color: { argb: 'FFC50000' } }
  }

  // Las reglas de cada columna, para todas las filas que se pueden llenar
  const last = 1 + Math.max(TEMPLATE_ROWS, rows.length + 200)
  const range = (col) => `${col}2:${col}${last}`
  const list = (formula, title, error, errorStyle = 'stop') => ({
    type: 'list',
    allowBlank: true,
    formulae: [formula],
    showErrorMessage: true,
    errorStyle,
    errorTitle: title,
    error,
  })
  sheet.dataValidations.add(range('A'), {
    ...list(leaderRange, 'Líder', 'Escoge el líder de la lista: la flechita al lado de la celda.'),
    showInputMessage: true,
    promptTitle: 'Líder',
    prompt: 'Escoge uno de la lista.',
  })
  sheet.dataValidations.add(range('B'), {
    type: 'whole',
    operator: 'between',
    allowBlank: true,
    formulae: [1, 9999999999],
    showErrorMessage: true,
    errorTitle: 'Cédula',
    error: 'Solo números, sin puntos ni espacios (máximo 10).',
  })
  sheet.dataValidations.add(range('E'), {
    type: 'whole',
    operator: 'between',
    allowBlank: true,
    formulae: [3000000000, 3999999999],
    showErrorMessage: true,
    errorTitle: 'Celular',
    error: '10 números, empezando por 3 (ej. 3001234567).',
  })
  if (barrios.length) {
    sheet.dataValidations.add(range('G'), list(barrioRange, 'Barrio', 'Ese barrio no está en la lista. Si de verdad se llama así, dale «Sí».', 'warning'))
  }
  if (cities.length) {
    // La lista de ciudades es fija (solo el Super Admin agrega): no deja escribir otra
    sheet.dataValidations.add(range('H'), list(cityRange, 'Ciudad', 'Escoge la ciudad de la lista: la flechita al lado de la celda.'))
  }

  // Instrucciones
  help.getColumn(1).width = 110
  const today = new Date().toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' })
  const lines = [
    [fixing ? `Corregir y volver a subir — ${name}` : `Digitar sin internet — ${name}`, { bold: true, size: 14 }],
    [[campaign && `Campaña: ${campaign}`, `Bajada el ${today}`, `${leaders.length} ${leaders.length === 1 ? 'líder' : 'líderes'}`].filter(Boolean).join(' · ')],
    [''],
    ...(forAdmin ? [[`Pásale este archivo a ${name} (por USB, WhatsApp o correo) antes de que se vaya el internet.`]] : []),
    ...(fixing
      ? [
          ['1. En la hoja «Digitar» están solo las filas que tenían error. La columna «QUÉ CORREGIR» dice qué pasó con cada una.'],
          ['2. Corrígelas (o borra las que no van) y vuelve a subir este archivo en EVE › Sin internet.'],
        ]
      : [
          ['1. Digita en la hoja «Digitar»: una persona por fila. No cambies los títulos de las columnas.'],
          ['2. LIDER: escógelo de la lista (la flechita al lado de la celda). Solo salen los líderes asignados.'],
          ['3. CEDULA: solo números, sin puntos. NOMBRES y APELLIDOS son obligatorios.'],
          ['4. TELCELU: 10 números, empezando por 3. DIRECCION, BARRIO y CIUDAD: si no los sabes, déjalos vacíos.'],
          ['5. BARRIO y CIUDAD: escoge de la lista; si el barrio no está, escríbelo igual.'],
          ['6. Cuando vuelva el internet: entra a EVE › Sin internet › «Escoger el Excel». Antes de guardar nada te muestra qué'],
          ['    entra, qué ya estaba, los cruces y los errores.'],
        ]),
    [''],
    ['Si una persona ya es afiliada de otro líder, no se le quita: queda como cruce («Cruzado no ingresado») para el líder de tu fila.'],
    ['Si subes el mismo archivo dos veces no pasa nada: lo que ya entró sale como «Ya estaba».'],
  ]
  lines.forEach(([text, font], i) => {
    const cell = help.getCell(i + 1, 1)
    cell.value = text
    if (font) cell.font = font
  })

  const buffer = await wb.xlsx.writeBuffer()
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = templateFileName(name, fixing)
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
