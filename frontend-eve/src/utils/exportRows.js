// Mismas columnas que espera cada carga masiva (ver *.controller.ts de cada uno) —
// así el Excel que sale de aquí se puede volver a subir tal cual si hace falta
// sin perder ningún dato. Si se agrega una columna a una carga masiva, va aquí también.
// Además, toda la info de su relación al lado de cada cédula (los datos del
// coordinador junto a COORDINA, los del líder junto a LIDER) y el nombre del
// grupo: salen desmarcados (RELATION_COLUMNS) y se agregan en la vista previa
// con «Columnas», como en los informes. La carga no los lee: al volver a subir
// el archivo se ignoran.

const fullName = (p) => (p ? `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim() : '')

// Los datos de una persona de la relación: NOMBRE COORDINADOR, DIRECCION COORDINADOR…
const INFO = [
  ['NOMBRE', fullName],
  ['DIRECCION', (p) => p?.address ?? ''],
  ['BARRIO', (p) => p?.neighborhood ?? ''],
  ['CIUDAD', (p) => p?.municipality ?? ''],
  ['TELCELU', (p) => p?.phone ?? ''],
  ['TELFIJO', (p) => p?.phone2 ?? ''],
  ['EMAIL', (p) => p?.email ?? ''],
  ['SEXO', (p) => p?.sex ?? ''],
  ['FECNAC', (p) => p?.birthDate ?? ''],
]
const infoOf = (person, who) => Object.fromEntries(INFO.map(([field, value]) => [`${field} ${who}`, value(person)]))

// Las columnas de la relación: salen desmarcadas hasta que se elijan en «Columnas»
export const RELATION_COLUMNS = [...INFO.map(([f]) => `${f} COORDINADOR`), ...INFO.map(([f]) => `${f} LIDER`), 'NOMBRE GRUPO']

export function coordinatorRow(c) {
  return {
    CEDULA: c.personCedula,
    NOMBRES: c.person?.firstName ?? '',
    APELLIDOS: c.person?.lastName ?? '',
    DIRECCION: c.person?.address ?? '',
    BARRIO: c.person?.neighborhood ?? '',
    CIUDAD: c.person?.municipality ?? '',
    TELCELU: c.person?.phone ?? '',
    TELFIJO: c.person?.phone2 ?? '',
    EMAIL: c.person?.email ?? '',
    SEXO: c.person?.sex ?? '',
    GRUPO: c.groupCode ?? '',
    'NOMBRE GRUPO': c.group?.name ?? '',
    FECNAC: c.person?.birthDate ?? '',
  }
}

// groupNames: Map código del grupo → nombre (de GET /groups)
export function leaderRow(l, groupNames = new Map()) {
  return {
    COORDINA: l.coordinatorCedula ?? '',
    ...infoOf(l.coordinator?.person, 'COORDINADOR'),
    'NOMBRE GRUPO': groupNames.get(l.coordinator?.groupCode) ?? '',
    CEDULA: l.personCedula,
    NOMBRES: l.person?.firstName ?? '',
    APELLIDOS: l.person?.lastName ?? '',
    DIRECCION: l.person?.address ?? '',
    BARRIO: l.person?.neighborhood ?? '',
    CIUDAD: l.person?.municipality ?? '',
    TELCELU: l.person?.phone ?? '',
    TELFIJO: l.person?.phone2 ?? '',
    EMAIL: l.person?.email ?? '',
    SEXO: l.person?.sex ?? '',
    FECNAC: l.person?.birthDate ?? '',
  }
}

export function affiliateRow(a, groupNames = new Map()) {
  return {
    COORDINA: a.leader?.coordinatorCedula ?? '',
    ...infoOf(a.leader?.coordinator?.person, 'COORDINADOR'),
    'NOMBRE GRUPO': groupNames.get(a.leader?.coordinator?.groupCode) ?? '',
    LIDER: a.leaderCedula,
    ...infoOf(a.leader?.person, 'LIDER'),
    CEDULA: a.personCedula,
    NOMBRES: a.person?.firstName ?? '',
    APELLIDOS: a.person?.lastName ?? '',
    DIRECCION: a.person?.address ?? '',
    BARRIO: a.person?.neighborhood ?? '',
    CIUDAD: a.person?.municipality ?? '',
    TELCELU: a.person?.phone ?? '',
    TELFIJO: a.person?.phone2 ?? '',
    EMAIL: a.person?.email ?? '',
    SEXO: a.person?.sex ?? '',
    FECNAC: a.person?.birthDate ?? '',
  }
}
