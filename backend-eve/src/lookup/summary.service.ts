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

export function toSummary(row: SummaryRow): CampaignSummary {
  return {
    structure: { groups: n(row.groups), coordinators: n(row.coordinators), leaders: n(row.leaders), affiliates: n(row.affiliates) },
    census: { found: n(row.census_found), notFound: n(row.census_not_found), notCrossed: n(row.census_not_crossed) },
    photos: { pending: n(row.photo_pending), uploaded: n(row.photo_uploaded), approved: n(row.photo_approved), rejected: n(row.photo_rejected) },
    leaderPedagogy: { ok: n(row.ped_ok), revisit: n(row.ped_revisit), flagged: n(row.ped_flagged), notVisited: n(row.ped_none) },
    affiliatePedagogy: { flagged: n(row.aff_flagged) },
    calls: { total: n(row.calls_total), affiliatesCalled: n(row.calls_people), confirmed: n(row.calls_confirmed) },
  };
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

  async getSummary(): Promise<CampaignSummary> {
    const rows: SummaryRow[] = await this.affiliatesRepository.manager.query(SUMMARY_SQL);
    return toSummary(rows[0] ?? {});
  }
}
