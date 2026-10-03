// Datos de afiliados para Informes y Gráficas (GET /affiliates/report-data).
//
// Antes cada informe pedía GET /affiliates: los 40 mil afiliados con su líder
// y su coordinador COMPLETOS repetidos en cada uno (~69 MB). Ahora llega una
// tabla compacta — los nombres de columna una sola vez y luego solo valores —
// con los campos que usan los informes; el líder y el coordinador de cada uno
// los arma el navegador con las listas de líderes y coordinadores que ya
// carga (ver frontend utils/reportData.js), así cada informe recibe
// exactamente la misma forma de datos que antes y su lógica no cambia.

// Orden de las columnas de cada fila. "person." = campo de la persona.
export const REPORT_COLUMNS = [
  'personCedula',
  'leaderCedula',
  'crossStatus',
  'photoStatus',
  'votingDepartment',
  'votingMunicipality',
  'votingZone',
  'votingLocality',
  'votingPlace',
  'votingAddress',
  'votingTable',
  'registeredAt',
  'uploadedAt',
  'reviewedAt',
  'person.firstName',
  'person.lastName',
  'person.phone',
  'person.phone2',
  'person.email',
  'person.address',
  'person.neighborhood',
  'person.municipality',
  'person.sex',
  'person.birthDate',
] as const;

// birthDate va como texto (::text): así llega "1990-05-01", igual que en
// GET /affiliates — si no, el driver la convierte en fecha con hora y zona.
//
// Orden: por fecha de inscripción y, entre los inscritos a la vez (una misma
// carga de Excel), en el orden en que entraron (ctid) — o sea, el del archivo.
// GET /affiliates no fijaba orden: salía así mismo, salvo que un afiliado
// editado (ej. al subirle la foto) "saltaba" al final de los listados.
export const REPORT_DATA_SQL = `
  SELECT a."personCedula", a."leaderCedula", a."crossStatus", a."photoStatus",
         a."votingDepartment", a."votingMunicipality", a."votingZone", a."votingLocality",
         a."votingPlace", a."votingAddress", a."votingTable",
         a."registeredAt", a."uploadedAt", a."reviewedAt",
         p."firstName", p."lastName", p.phone, p.phone2, p.email, p.address, p.neighborhood,
         p.municipality, p.sex, p."birthDate"::text AS "birthDate"
    FROM affiliates a
    JOIN persons p ON p.cedula = a."personCedula"
   ORDER BY a."registeredAt", a.ctid
`;

const SQL_KEYS = REPORT_COLUMNS.map((c) => (c.startsWith('person.') ? c.slice('person.'.length) : c));

export function toReportRow(r: Record<string, unknown>): unknown[] {
  return SQL_KEYS.map((key) => r[key] ?? null);
}
