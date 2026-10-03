// Conteo de afiliados (ya cruzados con el censo) por puesto, municipio, zona o
// localidad. La llave SIEMPRE incluye departamento/municipio: "COLEGIO SAN
// JOSE" o "Zona 01" existen en muchos municipios a la vez, y agrupar solo por
// el nombre los sumaba como si fueran un mismo puesto/zona.
const FIELD_BY_GROUP = {
  place: 'votingPlace',
  municipality: 'votingMunicipality',
  zone: 'votingZone',
  locality: 'votingLocality',
}

export function buildDistribution(affiliates, groupBy) {
  const field = FIELD_BY_GROUP[groupBy]
  const map = new Map()

  for (const a of affiliates) {
    if (a.crossStatus !== 'found') continue
    const value = a[field]
    if (!value) continue

    const key =
      groupBy === 'municipality'
        ? `${a.votingDepartment ?? ''}|${value}`
        : `${a.votingDepartment ?? ''}|${a.votingMunicipality ?? ''}|${value}`

    if (!map.has(key)) {
      map.set(key, {
        key,
        name: groupBy === 'zone' ? `Zona ${value}` : value,
        municipality: a.votingMunicipality,
        department: a.votingDepartment,
        count: 0,
      })
    }
    map.get(key).count++
  }

  return Array.from(map.values()).sort((x, y) => y.count - x.count || x.name.localeCompare(y.name, 'es'))
}
