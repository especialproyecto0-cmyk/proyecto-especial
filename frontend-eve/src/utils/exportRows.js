// Mismas columnas que espera cada carga masiva (ver *.controller.ts de cada uno) —
// así el Excel que sale de aquí se puede volver a subir tal cual si hace falta
// sin perder ningún dato. Si se agrega una columna a una carga masiva, va aquí también.
// Además, el nombre de su relación al lado de cada cédula (NOMBRE COORDINADOR
// junto a COORDINA, NOMBRE LIDER junto a LIDER) y el de su grupo: la carga no
// los lee, así que al volver a subir el archivo se ignoran. En la vista previa
// se quitan o se ordenan con «Columnas», como en los informes.

const fullName = (p) => (p ? `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim() : '')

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
    'NOMBRE COORDINADOR': fullName(l.coordinator?.person),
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
    'NOMBRE COORDINADOR': fullName(a.leader?.coordinator?.person),
    'NOMBRE GRUPO': groupNames.get(a.leader?.coordinator?.groupCode) ?? '',
    LIDER: a.leaderCedula,
    'NOMBRE LIDER': fullName(a.leader?.person),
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
