import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Affiliate } from '../affiliates/affiliate.entity.js';

// Cifras para la pantalla de Inicio — todo en UNA consulta de conteos, sin
// traer filas: antes la única forma de ver "cuántas fotos hay por validar" o
// "cuántos faltan por cruzar" era abrir ese módulo, que baja la lista entera
// de afiliados (hasta 40 mil) solo para contarlos.
export interface CampaignSummary {
  structure: { groups: number; coordinators: number; leaders: number; affiliates: number };
  census: { found: number; notFound: number; notCrossed: number };
  photos: { pending: number; uploaded: number; approved: number; rejected: number };
  leaderPedagogy: { ok: number; revisit: number; flagged: number; notVisited: number };
  affiliatePedagogy: { flagged: number };
  calls: { total: number; affiliatesCalled: number; confirmed: number };
  // Coordinadores y líderes que cumplen años hoy (aviso "🎂 Hoy cumplen" de Inicio)
  birthdaysToday: BirthdayToday[];
}

export interface BirthdayToday {
  cedula: string;
  name: string;
  roles: Array<'Coordinador' | 'Líder'>;
}

export interface SummaryRow {
  [key: string]: string | number | null;
}

// Postgres devuelve COUNT(*) como texto (bigint) — se pasa a número aquí, y
// lo que no venga queda en 0 en vez de NaN.
const n = (value: string | number | null | undefined) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

export function toSummary(row: SummaryRow, birthdaysToday: BirthdayToday[] = []): CampaignSummary {
  return {
    structure: { groups: n(row.groups), coordinators: n(row.coordinators), leaders: n(row.leaders), affiliates: n(row.affiliates) },
    census: { found: n(row.census_found), notFound: n(row.census_not_found), notCrossed: n(row.census_not_crossed) },
    photos: { pending: n(row.photo_pending), uploaded: n(row.photo_uploaded), approved: n(row.photo_approved), rejected: n(row.photo_rejected) },
    leaderPedagogy: { ok: n(row.ped_ok), revisit: n(row.ped_revisit), flagged: n(row.ped_flagged), notVisited: n(row.ped_none) },
    affiliatePedagogy: { flagged: n(row.aff_flagged) },
    calls: { total: n(row.calls_total), affiliatesCalled: n(row.calls_people), confirmed: n(row.calls_confirmed) },
    birthdaysToday,
  };
}

// Qué mes y qué días de nacimiento cumplen años "hoy" en Colombia (UTC-5, sin
// horario de verano), aunque el servidor esté en otra zona. El 29 de febrero
// se celebra el 28 cuando el año no es bisiesto (igual que utils/birthdays.js).
export function birthdayDaysFor(now: Date): { month: number; days: number[] } {
  const bogota = new Date(now.getTime() - 5 * 3600 * 1000);
  const year = bogota.getUTCFullYear();
  const month = bogota.getUTCMonth() + 1;
  const day = bogota.getUTCDate();
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return { month, days: month === 2 && day === 28 && !leap ? [28, 29] : [day] };
}

export const BIRTHDAYS_TODAY_SQL = `
  SELECT p.cedula, p."firstName", p."lastName",
    EXISTS (SELECT 1 FROM coordinators c WHERE c."personCedula" = p.cedula) AS is_coordinator,
    EXISTS (SELECT 1 FROM leaders l WHERE l."personCedula" = p.cedula) AS is_leader
  FROM persons p
  WHERE p.cedula IN (SELECT "personCedula" FROM coordinators UNION SELECT "personCedula" FROM leaders)
    AND EXTRACT(MONTH FROM p."birthDate") = $1
    AND EXTRACT(DAY FROM p."birthDate") = ANY($2)
  ORDER BY is_coordinator DESC, p."firstName", p."lastName"
`;

export function toBirthdaysToday(rows: Array<{ cedula: string; firstName: string | null; lastName: string | null; is_coordinator: boolean; is_leader: boolean }>): BirthdayToday[] {
  return rows.map((r) => ({
    cedula: r.cedula,
    name: `${r.firstName ?? ''} ${r.lastName ?? ''}`.trim(),
    roles: [...(r.is_coordinator ? (['Coordinador'] as const) : []), ...(r.is_leader ? (['Líder'] as const) : [])],
  }));
}

export const SUMMARY_SQL = `
  SELECT
    (SELECT COUNT(*) FROM groups) AS groups,
    (SELECT COUNT(*) FROM coordinators) AS coordinators,
    l.leaders, l.ped_ok, l.ped_revisit, l.ped_flagged, l.ped_none,
    a.affiliates, a.census_found, a.census_not_found, a.census_not_crossed,
    a.photo_pending, a.photo_uploaded, a.photo_approved, a.photo_rejected, a.aff_flagged,
    c.calls_total, c.calls_people, c.calls_confirmed
  FROM
    (SELECT
       COUNT(*) AS leaders,
       COUNT(*) FILTER (WHERE "pedagogyStatus" = 'ok') AS ped_ok,
       COUNT(*) FILTER (WHERE "pedagogyStatus" = 'revisit') AS ped_revisit,
       COUNT(*) FILTER (WHERE "pedagogyStatus" = 'flagged') AS ped_flagged,
       COUNT(*) FILTER (WHERE "pedagogyStatus" IS NULL) AS ped_none
     FROM leaders) l,
    (SELECT
       COUNT(*) AS affiliates,
       COUNT(*) FILTER (WHERE "crossStatus" = 'found') AS census_found,
       COUNT(*) FILTER (WHERE "crossStatus" = 'not_found') AS census_not_found,
       COUNT(*) FILTER (WHERE "crossStatus" = 'not_crossed') AS census_not_crossed,
       COUNT(*) FILTER (WHERE "photoStatus" = 'pending') AS photo_pending,
       COUNT(*) FILTER (WHERE "photoStatus" = 'uploaded') AS photo_uploaded,
       COUNT(*) FILTER (WHERE "photoStatus" = 'approved') AS photo_approved,
       COUNT(*) FILTER (WHERE "photoStatus" = 'rejected') AS photo_rejected,
       COUNT(*) FILTER (WHERE "pedagogyFlagReason" IS NOT NULL) AS aff_flagged
     FROM affiliates) a,
    (SELECT
       COUNT(*) AS calls_total,
       COUNT(DISTINCT "personCedula") AS calls_people,
       COUNT(DISTINCT "personCedula") FILTER (WHERE result = 'confirmado') AS calls_confirmed
     FROM call_logs) c
`;

@Injectable()
export class SummaryService {
  constructor(
    @InjectRepository(Affiliate)
    private readonly affiliatesRepository: Repository<Affiliate>,
  ) {}

  async getSummary(now = new Date()): Promise<CampaignSummary> {
    const { month, days } = birthdayDaysFor(now);
    const [rows, birthdayRows] = await Promise.all([
      this.affiliatesRepository.manager.query(SUMMARY_SQL) as Promise<SummaryRow[]>,
      this.affiliatesRepository.manager.query(BIRTHDAYS_TODAY_SQL, [month, days]),
    ]);
    return toSummary(rows[0] ?? {}, toBirthdaysToday(birthdayRows));
  }
}
