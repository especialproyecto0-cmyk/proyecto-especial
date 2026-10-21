import { BadRequestException } from '@nestjs/common';
import type { StructureRole } from './campaign-structure.js';

// Cruzar una lista de cédulas (de otra base, de un evento…) con varias
// campañas a la vez: en cuáles está cada cédula y con qué papel. Aquí lo que
// no toca la base: limpiar la lista y armar el resultado con lo que encontró
// cada campaña (ver CampaignOpsService.crossList). No se guarda nada.

// Una lista de 300 mil cédulas son unos 4 MB (el tope del cuerpo es 5 MB)
export const LIST_CROSS_MAX = 300_000;

// Solo dígitos, sin repetidos (el navegador ya las manda limpias; esto es por si acaso)
export function listCedulas(value: unknown): string[] {
  const list = Array.isArray(value)
    ? [
        ...new Set(
          value
            .filter((c) => typeof c === 'string' || typeof c === 'number')
            .map((c) => String(c).trim())
            .filter((c) => /^\d{1,15}$/.test(c)),
        ),
      ]
    : [];
  if (list.length === 0)
    throw new BadRequestException('La lista no trae cédulas');
  if (list.length > LIST_CROSS_MAX)
    throw new BadRequestException(
      `La lista es muy grande (máximo ${LIST_CROSS_MAX.toLocaleString('es-CO')} cédulas)`,
    );
  return list;
}

// Una persona de la lista tal como está en una campaña
export interface ListCrossHit {
  cedula: string;
  name: string | null;
  role: StructureRole;
  // Su líder si es afiliado (o si, siendo líder o coordinador, también es afiliado de otro)
  leaderCedula: string | null;
  leader: string | null;
  // Su coordinador (el del líder, si es afiliado); null si es coordinador
  coordinator: string | null;
  group: string | null;
  votingPlace: string | null;
  votingTable: string | null;
}

export interface LeaderInfo {
  name: string | null;
  coordinator: string | null;
  // Cuántos afiliados tiene en total (para el %)
  total: number;
}

export interface CampaignHits {
  id: number;
  name: string;
  responsible: { username: string; name: string | null } | null;
  hits: ListCrossHit[];
  leaders: Map<string, LeaderInfo>;
}

const byName = (a: string, b: string) => a.localeCompare(b, 'es');

export function summarizeListCross(
  cedulas: string[],
  campaigns: CampaignHits[],
) {
  const people = new Map<
    string,
    {
      cedula: string;
      name: string | null;
      votingPlace: string | null;
      votingTable: string | null;
      campaigns: Array<{
        id: number;
        role: StructureRole;
        leader: string | null;
        coordinator: string | null;
        group: string | null;
      }>;
    }
  >();
  const leaders: Array<{
    campaignId: number;
    campaign: string;
    cedula: string;
    name: string | null;
    coordinator: string | null;
    matches: number;
    total: number;
    pct: number;
  }> = [];

  const summary = campaigns.map((c) => {
    const counts = { coordinator: 0, leader: 0, affiliate: 0 };
    const matchesByLeader = new Map<string, number>();
    for (const h of c.hits) {
      counts[h.role]++;
      if (h.leaderCedula)
        matchesByLeader.set(
          h.leaderCedula,
          (matchesByLeader.get(h.leaderCedula) ?? 0) + 1,
        );
      const person = people.get(h.cedula) ?? {
        cedula: h.cedula,
        name: null,
        votingPlace: null,
        votingTable: null,
        campaigns: [],
      };
      person.name ??= h.name;
      if (!person.votingPlace && h.votingPlace) {
        person.votingPlace = h.votingPlace;
        person.votingTable = h.votingTable;
      }
      person.campaigns.push({
        id: c.id,
        role: h.role,
        leader: h.leader,
        coordinator: h.coordinator,
        group: h.group,
      });
      people.set(h.cedula, person);
    }
    for (const [cedula, matches] of matchesByLeader) {
      const info = c.leaders.get(cedula);
      const total = info?.total ?? 0;
      leaders.push({
        campaignId: c.id,
        campaign: c.name,
        cedula,
        name: info?.name ?? null,
        coordinator: info?.coordinator ?? null,
        matches,
        total,
        pct: total > 0 ? Math.round((matches / total) * 1000) / 10 : 0,
      });
    }
    return {
      id: c.id,
      name: c.name,
      responsible: c.responsible,
      found: c.hits.length,
      coordinators: counts.coordinator,
      leaders: counts.leader,
      affiliates: counts.affiliate,
    };
  });

  const found = [...people.values()].sort(
    (a, b) =>
      byName(a.name ?? '', b.name ?? '') || a.cedula.localeCompare(b.cedula),
  );
  leaders.sort(
    (a, b) =>
      b.matches - a.matches ||
      b.pct - a.pct ||
      byName(a.name ?? '', b.name ?? ''),
  );
  return {
    total: cedulas.length,
    found: found.length,
    multi: found.filter((p) => p.campaigns.length > 1).length,
    campaigns: summary.sort(
      (a, b) => b.found - a.found || byName(a.name, b.name),
    ),
    people: found,
    leaders,
    notFound: cedulas.filter((c) => !people.has(c)),
  };
}
