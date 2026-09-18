// Paleta validada (CVD-safe) de la skill de dataviz — no son colores al ojo,
// pasan el validador de contraste/daltonismo (ver scripts/validate_palette.js).
// Un solo lugar para tocar si algún día cambia la marca.

export const CATEGORICAL = [
  '#2a78d6', // 1 blue
  '#eb6834', // 2 orange
  '#1baf7a', // 3 aqua
  '#eda100', // 4 yellow
  '#e87ba4', // 5 magenta
  '#008300', // 6 green
  '#4a3aa7', // 7 violet
  '#e34948', // 8 red
]

export const STATUS = {
  good: '#0ca30c',
  warning: '#fab219',
  serious: '#ec835a',
  critical: '#d03b3b',
  muted: '#b9b8b2',
}

export const INK = {
  primary: '#0b0b0b',
  secondary: '#52514e',
  muted: '#898781',
  grid: '#e1e0d9',
  baseline: '#c3c2b7',
  surface: '#fcfcfb',
}

export function formatInt(n) {
  return Number(n || 0).toLocaleString('es-CO')
}

// Compacta para ejes/labels apretados: 1.2K, 3.4M — nunca en el valor exacto de un tooltip o tabla.
export function formatCompact(n) {
  const num = Number(n || 0)
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
  if (num >= 1_000) return `${(num / 1_000).toFixed(1).replace(/\.0$/, '')}K`
  return String(num)
}

export function pct(part, total) {
  if (!total) return 0
  return Math.round((part / total) * 1000) / 10
}

// Agrupa un arreglo, ordena descendente y dobla la cola en "Otros" — el mismo
// patrón para cualquier "Top N por X" (coordinador, líder, municipio, localidad).
export function topNWithOther(counts, n = 10, otherLabel = 'Otros') {
  const entries = Object.entries(counts)
    .filter(([label]) => label)
    .sort((a, b) => b[1] - a[1])
  if (entries.length <= n) return entries.map(([label, value]) => ({ label, value }))

  const top = entries.slice(0, n)
  const restTotal = entries.slice(n).reduce((sum, [, v]) => sum + v, 0)
  return [...top.map(([label, value]) => ({ label, value })), { label: otherLabel, value: restTotal }]
}
