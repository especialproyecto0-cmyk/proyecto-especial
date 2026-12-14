import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { SystemSetting } from '../system/system-setting.entity.js';
import { findInParts } from '../shared/in-parts.js';
import {
  normText,
  numberedParams,
  wordsCondition,
} from '../people/person-search.js';
import { RequiredFieldOverride } from './required-field-override.entity.js';
import {
  cleanOwnFieldsChange,
  effectiveFields,
  hasOwnFields,
  ownFieldsText,
  readOwnFields,
  readRequiredFields,
  REQUIRED_GROUPS,
  type OwnFields,
  type RequiredFieldKey,
  type RequiredFields,
  type RequiredGroup,
} from './required-fields.rules.js';

// Los campos obligatorios al digitar afiliados (puntos 86 y 92): lo de cada grupo (la tarjeta de
// Cargas › Digitadores › Equipo) y lo de cada persona «a su medida». Lo usan el me() de quien
// digita (coordinador y su ayudante, líder, digitador) y las listas del Admin.

// Quiénes de verdad son de cada grupo (para no guardar cédulas sueltas): el SQL que trae su cédula
const MEMBERS: Record<RequiredGroup, string> = {
  coordinator: `SELECT c."personCedula" AS cedula FROM coordinators c WHERE c."personCedula" = ANY($1)`,
  leader: `SELECT l."personCedula" AS cedula FROM leaders l WHERE l."personCedula" = ANY($1)`,
  digitizer: `SELECT DISTINCT u."personCedula" AS cedula FROM users u WHERE u.role = 'digitador' AND u."personCedula" = ANY($1)`,
};
const PAGE = 50;
const fullName = (first?: string | null, last?: string | null) =>
  first ? `${first} ${last ?? ''}`.trim() : '';
// Las filas de un INSERT/DELETE … RETURNING (según el driver llegan solas o con el conteo)
const returned = (out: unknown): unknown[] =>
  Array.isArray(out) && Array.isArray(out[0])
    ? out[0]
    : Array.isArray(out)
      ? out
      : [];

export interface OwnFieldsRow {
  group: RequiredGroup;
  cedula: string;
  name: string;
  own: OwnFields;
  text: string;
}

@Injectable()
export class RequiredFieldsService {
  constructor(
    @InjectRepository(SystemSetting)
    private readonly settingsRepository: Repository<SystemSetting>,
    @InjectRepository(RequiredFieldOverride)
    private readonly ownRepository: Repository<RequiredFieldOverride>,
  ) {}

  // Lo de cada grupo (la tarjeta)
  async groups(): Promise<RequiredFields> {
    const setting = await this.settingsRepository.findOneBy({ id: 1 });
    return readRequiredFields(setting?.requiredAffiliateFields ?? null);
  }

  // Lo propio de una persona (nada: va como todos)
  async ownOf(
    group: RequiredGroup,
    cedula: string | null | undefined,
  ): Promise<OwnFields> {
    if (!cedula) return {};
    const row = await this.ownRepository.findOneBy({
      group,
      personCedula: cedula,
    });
    return readOwnFields(row?.fields ?? null);
  }

  // Lo que se le pide de verdad a quien digita (lo de su grupo con lo suyo encima)
  async effective(
    group: RequiredGroup,
    cedula: string | null | undefined,
  ): Promise<RequiredFieldKey[]> {
    const [groups, own] = await Promise.all([
      this.groups(),
      this.ownOf(group, cedula),
    ]);
    return effectiveFields(groups[group], own);
  }

  // Lo propio de muchos a la vez (las listas del Admin), por partes
  async ownMap(
    group: RequiredGroup,
    cedulas: readonly string[],
  ): Promise<Map<string, OwnFields>> {
    const unique = [...new Set(cedulas.filter(Boolean))];
    const rows = await findInParts(
      unique,
      (part) =>
        this.ownRepository.query(
          `SELECT "personCedula" AS cedula, fields FROM required_field_overrides WHERE "group" = $1 AND "personCedula" = ANY($2)`,
          [group, part],
        ) as Promise<Array<{ cedula: string; fields: unknown }>>,
    );
    return new Map(rows.map((r) => [r.cedula, readOwnFields(r.fields)]));
  }

  // Cuántos van a su medida en cada grupo (la tarjeta: «A la medida de cada persona · 12»)
  async counts(): Promise<Record<RequiredGroup, number> & { total: number }> {
    const rows: Array<{ group: string; n: number }> =
      await this.ownRepository.query(
        `SELECT "group", count(*)::int AS n FROM required_field_overrides GROUP BY "group"`,
      );
    const out = { coordinator: 0, leader: 0, digitizer: 0, total: 0 };
    for (const r of rows) {
      if ((REQUIRED_GROUPS as readonly string[]).includes(r.group)) {
        out[r.group as RequiredGroup] = r.n;
        out.total += r.n;
      }
    }
    return out;
  }

  // La tarjeta abierta y «Ver los 12»: los que van a su medida, con su nombre, de a 50 (opcional: un grupo y una búsqueda)
  async people(
    query: Record<string, unknown>,
  ): Promise<{ total: number; rows: OwnFieldsRow[] }> {
    const params: unknown[] = [];
    const conds: string[] = [];
    const group = typeof query.group === 'string' ? query.group : '';
    if ((REQUIRED_GROUPS as readonly string[]).includes(group)) {
      params.push(group);
      conds.push(`o."group" = $${params.length}`);
    }
    const byName = wordsCondition(
      normText('p."firstName"', 'p."lastName"'),
      (typeof query.q === 'string' ? query.q : '').slice(0, 60),
      numberedParams(params),
    );
    if (byName) conds.push(byName);
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const offset = Math.max(0, Math.min(Number(query.offset) || 0, 1_000_000));
    const [[{ total }], rows] = await Promise.all([
      this.ownRepository.query(
        `SELECT count(*)::int AS total FROM required_field_overrides o LEFT JOIN persons p ON p.cedula = o."personCedula" ${where}`,
        params,
      ) as Promise<Array<{ total: number }>>,
      this.ownRepository.query(
        `SELECT o."group", o."personCedula" AS cedula, o.fields, p."firstName", p."lastName"
           FROM required_field_overrides o LEFT JOIN persons p ON p.cedula = o."personCedula" ${where}
          ORDER BY p."firstName", p."lastName", o."personCedula", o."group" LIMIT ${PAGE} OFFSET ${offset}`,
        params,
      ) as Promise<Array<Record<string, any>>>,
    ]);
    return {
      total,
      rows: rows.map((r) => {
        const own = readOwnFields(r.fields);
        return {
          group: r.group,
          cedula: r.cedula,
          name: fullName(r.firstName, r.lastName) || r.cedula,
          own,
          text: ownFieldsText(own),
        };
      }),
    };
  }

  // Ponerles sus campos a los marcados (de a 1.000; la ruta pide el código de seguridad), o con todo
  // «como todos», volver a lo de todos. Solo quienes de verdad son de ese grupo.
  async setOwn(body: unknown): Promise<{
    updated: number;
    cleared: number;
    skipped: number;
    group: RequiredGroup;
    own: OwnFields;
  }> {
    const clean = cleanOwnFieldsChange(body);
    if ('error' in clean) throw new BadRequestException(clean.error);
    const members: Array<{ cedula: string }> = await this.ownRepository.query(
      MEMBERS[clean.group],
      [clean.cedulas],
    );
    const cedulas = members.map((m) => m.cedula);
    let updated = 0;
    let cleared = 0;
    if (cedulas.length > 0 && hasOwnFields(clean.own)) {
      const rows = await this.ownRepository.query(
        `INSERT INTO required_field_overrides ("group", "personCedula", fields, "updatedAt")
         SELECT $1, x, $3::jsonb, now() FROM unnest($2::text[]) AS x
         ON CONFLICT ("group", "personCedula") DO UPDATE SET fields = EXCLUDED.fields, "updatedAt" = now()
         RETURNING id`,
        [clean.group, cedulas, JSON.stringify(clean.own)],
      );
      updated = returned(rows).length;
    } else if (cedulas.length > 0) {
      const rows = await this.ownRepository.query(
        `DELETE FROM required_field_overrides WHERE "group" = $1 AND "personCedula" = ANY($2) RETURNING id`,
        [clean.group, cedulas],
      );
      cleared = returned(rows).length;
    }
    return {
      updated,
      cleared,
      skipped: clean.cedulas.length - cedulas.length,
      group: clean.group,
      own: clean.own,
    };
  }
}
