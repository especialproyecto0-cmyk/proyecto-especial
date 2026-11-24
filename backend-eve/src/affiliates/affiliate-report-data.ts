import { BadRequestException } from '@nestjs/common';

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

// Más liviano (v: 2). Con 250 mil afiliados la tabla pesaba ~60 MB sin
// comprimir, y el navegador tenía que leerla entera (en el celular, mucha
// memoria). Ahora:
// - los textos que se repiten miles de veces (el líder, el puesto de
//   votación y su dirección, la localidad, el municipio, el barrio…) van una
//   sola vez en dict[columna], y en cada fila solo su número en esa lista;
// - las fechas van como milisegundos (un número) en vez de texto.
// El navegador lo vuelve exactamente a lo de antes (ver frontend
// utils/reportData.js), así que cada informe sale igual.
export const REPORT_DICT_COLUMNS = [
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
  'person.neighborhood',
  'person.municipality',
  'person.sex',
] as const;
export const REPORT_TIME_COLUMNS = ['registeredAt', 'uploadedAt', 'reviewedAt'] as const;

export interface CompactReport {
  v: 2;
  // Con solo las columnas de un grupo de informes (ver REPORT_SETS)
  set?: ReportSet;
  columns: readonly string[];
  dict: Record<string, unknown[]>;
  time: readonly string[];
  rows: unknown[][];
}

// Lo que necesita cada informe (docs/contexto.md, punto 58): los que solo cuentan (Totales de la
// Campaña, el que abre primero, y Gráficas) no necesitan nombres, celulares ni direcciones de
// nadie. Con 287 mil afiliados: ~0,5 MB comprimido en vez de 6,4 MB, y el celular arma 7 columnas
// en vez de 24. Los demás informes siguen con todas (muestran y descargan a cada persona).
// «resumen» lo usan también Resumen general, Totales por coordinador, Por coordinador y Coordinador
// por localidad; «conteos» (punto 68), los que cuentan por zona, puesto y mesa: Consolidado,
// Distribución por puesto y Puestos de votación por coordinador. Esos dos no traen nada de la persona;
// «cumpleanos», solo lo que muestra Cumpleaños y edades.
export const REPORT_SETS = {
  resumen: ['leaderCedula', 'crossStatus', 'photoStatus', 'votingDepartment', 'votingMunicipality', 'votingLocality', 'registeredAt'],
  conteos: [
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
  ],
  // No encontrados (punto 71, con ?status=not_found): lo que muestra y descarga (cédula, nombre, celular, líder) y por
  // lo que se puede ordenar (barrio, registro; el puesto y la localidad vienen vacíos: no están en el censo). Sin la
  // dirección, el correo, el otro celular, el sexo ni la fecha de nacimiento.
  noencontrados: [
    'personCedula',
    'leaderCedula',
    'crossStatus',
    'votingMunicipality',
    'votingLocality',
    'votingPlace',
    'votingTable',
    'registeredAt',
    'person.firstName',
    'person.lastName',
    'person.phone',
    'person.neighborhood',
  ],
  // Cumpleaños y edades (punto 68): nombre, celular, barrio, sexo y fecha de nacimiento; sin la dirección ni el puesto
  cumpleanos: [
    'personCedula',
    'leaderCedula',
    'person.firstName',
    'person.lastName',
    'person.phone',
    'person.neighborhood',
    'person.sex',
    'person.birthDate',
  ],
} as const satisfies Record<string, readonly (typeof REPORT_COLUMNS)[number][]>;
export type ReportSet = keyof typeof REPORT_SETS;

export const isReportSet = (value: unknown): value is ReportSet => typeof value === 'string' && Object.hasOwn(REPORT_SETS, value);

// Mismo orden que REPORT_DATA_SQL. La tabla de personas, solo si el grupo trae algo de la persona
export function reportSetSql(set: ReportSet): string {
  return reportSql(REPORT_SETS[set]).sql;
}

// Los listados traen solo lo que se va a ver (punto 68): los afiliados de unos coordinadores (General de
// afiliados, Planillas, General por coordinador y Por líder) o solo los no encontrados (No encontrados).
export interface ReportScope {
  coordinators?: string[];
  status?: 'not_found';
}

// Por pedido: lo mismo que piden las pantallas (SCOPE_PART en reportData.js). Toda la campaña va por los datos de
// siempre, armados una vez para todos (hallazgo n.º 24: antes eran 500 y se podía pedir toda la campaña por aquí).
export const MAX_SCOPE_COORDINATORS = 100;
const SCOPE_STATUSES = ['not_found'] as const;
const CEDULA = /^\d{1,20}$/;

// ?coordinators=1,2,3 y/o ?status=not_found. null: sin recorte (toda la campaña).
export function parseReportScope(query: Record<string, unknown> | undefined): ReportScope | null {
  const scope: ReportScope = {};
  const coordinators = query?.coordinators;
  if (coordinators !== undefined) {
    if (typeof coordinators !== 'string') throw new BadRequestException('Hay una cédula de coordinador que no es válida.');
    const list = [
      ...new Set(
        coordinators
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean),
      ),
    ];
    if (list.length === 0) throw new BadRequestException('Elige al menos un coordinador.');
    if (list.length > MAX_SCOPE_COORDINATORS) {
      throw new BadRequestException(`Son demasiados coordinadores de una vez (máximo ${MAX_SCOPE_COORDINATORS}).`);
    }
    if (!list.every((c) => CEDULA.test(c))) throw new BadRequestException('Hay una cédula de coordinador que no es válida.');
    scope.coordinators = list;
  }
  const status = query?.status;
  if (status !== undefined) {
    if (!(SCOPE_STATUSES as readonly unknown[]).includes(status)) throw new BadRequestException('Ese estado del censo no se puede pedir aquí.');
    scope.status = status as ReportScope['status'];
  }
  return scope.coordinators || scope.status ? scope : null;
}

type ReportColumn = (typeof REPORT_COLUMNS)[number];
const sqlColumn = (c: ReportColumn) => {
  if (!c.startsWith('person.')) return `a."${c}"`;
  const key = c.slice('person.'.length);
  // Como en REPORT_DATA_SQL: la fecha de nacimiento como texto
  return key === 'birthDate' ? `p."birthDate"::text AS "birthDate"` : `p."${key}"`;
};

// Las columnas pedidas, en el mismo orden que REPORT_DATA_SQL; los valores del recorte van como parámetros
export function reportSql(columns: readonly ReportColumn[], scope: ReportScope = {}): { sql: string; params: unknown[] } {
  const params: unknown[] = [];
  const joins: string[] = [];
  const where: string[] = [];
  if (columns.some((c) => c.startsWith('person.'))) joins.push('JOIN persons p ON p.cedula = a."personCedula"');
  if (scope.coordinators) {
    params.push(scope.coordinators);
    joins.push('JOIN leaders l ON l."personCedula" = a."leaderCedula"');
    where.push(`l."coordinatorCedula" = ANY($${params.length})`);
  }
  if (scope.status) {
    params.push(scope.status);
    where.push(`a."crossStatus" = $${params.length}`);
  }
  const sql = [
    `SELECT ${columns.map(sqlColumn).join(', ')} FROM affiliates a`,
    ...joins,
    where.length ? `WHERE ${where.join(' AND ')}` : '',
    'ORDER BY a."registeredAt", a.ctid',
  ]
    .filter(Boolean)
    .join(' ');
  return { sql, params };
}

export function compactReport(sqlRows: Record<string, unknown>[], columns: readonly string[] = REPORT_COLUMNS): CompactReport {
  const keys = columns.map((c) => (c.startsWith('person.') ? c.slice('person.'.length) : c));
  const dictIndex = new Map<number, Map<unknown, number>>();
  const dict: Record<string, unknown[]> = {};
  const timeAt = new Set<number>();
  columns.forEach((c, i) => {
    if ((REPORT_DICT_COLUMNS as readonly string[]).includes(c)) {
      dictIndex.set(i, new Map());
      dict[c] = [];
    }
    if ((REPORT_TIME_COLUMNS as readonly string[]).includes(c)) timeAt.add(i);
  });
  const rows = sqlRows.map((r) =>
    keys.map((key, i) => {
      const value = r[key] ?? null;
      if (value === null) return null;
      const index = dictIndex.get(i);
      if (index) {
        let n = index.get(value);
        if (n === undefined) {
          n = index.size;
          index.set(value, n);
          dict[columns[i]].push(value);
        }
        return n;
      }
      if (timeAt.has(i)) {
        const ms = value instanceof Date ? value.getTime() : Date.parse(String(value));
        return Number.isNaN(ms) ? null : ms;
      }
      return value;
    }),
  );
  return { v: 2, columns, dict, time: REPORT_TIME_COLUMNS.filter((c) => columns.includes(c)), rows };
}
