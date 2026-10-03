// Mismas columnas que espera cada carga masiva (ver *.controller.ts de cada uno) —
// así el Excel que sale de aquí se puede volver a subir tal cual si hace falta
// sin perder ningún dato. Si se agrega una columna a una carga masiva, va aquí también.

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
    FECNAC: c.person?.birthDate ?? '',
  }
}

export function leaderRow(l) {
  return {
    COORDINA: l.coordinatorCedula ?? '',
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

export function affiliateRow(a) {
  return {
    COORDINA: a.leader?.coordinatorCedula ?? '',
    LIDER: a.leaderCedula,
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
