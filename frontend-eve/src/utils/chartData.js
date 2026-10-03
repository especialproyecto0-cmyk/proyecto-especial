// Conteo por PERSONA para las gráficas (afiliados por Coordinador/Líder):
// la llave es la cédula, no el nombre — dos homónimos son dos barras, y cada
// barra sabe a quién abrir en la ficha de consulta. Con el nombre repetido en
// el top, se le agrega el final de la cédula para poder distinguirlos.
export function countByPerson(items, getPerson) {
  const map = new Map()
  for (const item of items) {
    const person = getPerson(item)
    if (!person?.cedula) continue
    const entry = map.get(person.cedula) ?? { id: person.cedula, label: person.name || person.cedula, value: 0 }
    entry.value++
    map.set(person.cedula, entry)
  }
  return [...map.values()]
}

export function topPeopleWithOther(entries, n = 10, otherLabel = 'Otros') {
  const sorted = [...entries].sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, 'es'))
  const top = sorted.slice(0, n)

  const labelCount = new Map()
  for (const e of top) labelCount.set(e.label, (labelCount.get(e.label) ?? 0) + 1)
  const rows = top.map((e) => (labelCount.get(e.label) > 1 ? { ...e, label: `${e.label} · ${String(e.id).slice(-4)}` } : e))

  if (sorted.length > n) {
    rows.push({ label: otherLabel, value: sorted.slice(n).reduce((sum, e) => sum + e.value, 0) })
  }
  return rows
}
