// Columnas de fotos de los informes. Una campaña Edil no tiene fotos (ver
// utils/campaignFeatures.js): ahí saldrían todas en "Sin foto" o en cero, así
// que se quitan del Excel/PDF en vez de mostrar columnas que no dicen nada.
export const PHOTO_COLUMNS = ['Aprobados', 'Rechazados', 'Por validar', 'Sin foto', 'Estado de foto']

export function omitColumns(rows, columns) {
  if (columns.length === 0) return rows
  const drop = new Set(columns)
  return rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => !drop.has(key))))
}

// Para exportGroupedToExcel/Pdf: [{ sheetName, rows }, ...]
export function omitColumnsInGroups(groups, columns) {
  if (columns.length === 0) return groups
  return groups.map((g) => ({ ...g, rows: omitColumns(g.rows, columns) }))
}
