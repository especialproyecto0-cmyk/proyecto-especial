import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import {
  normText,
  numberedParams,
  wordsCondition,
} from '../people/person-search.js';
import { findInParts } from '../shared/in-parts.js';
import {
  cleanCedulas,
  cleanFilter,
  cleanLeaderDigitChange,
  cleanTrustChange,
  LEADER_ENABLED_SQL,
  LEADER_SOURCE_SQL,
  LEADER_UNTIL_SQL,
  leaderStateSql,
  untilParam,
  untilSql,
} from './leader-digit.rules.js';
import { ownFieldsText, readOwnFields } from './required-fields.rules.js';

// Digitadores › «Líderes que digitan» (punto 91): a qué líderes les deja el Admin digitar su
// propia gente, y los coordinadores de confianza (todos sus líderes, también los nuevos). Lo que
// digitan va por CoordinatorDigitService, como lo del ayudante. Las listas van de a 50 y se marcan
// en bloque (los del filtro, de a partes desde la pantalla).

const PAGE = 50;
// Cuántas cédulas trae «Marcar todos los de este filtro»
const MAX_CEDULAS = 20_000;
// Cuántas personas devuelve un cambio para armar sus mensajes (la pantalla manda de a 1.000)
const MAX_PEOPLE = 5_000;

const text = (value: unknown) =>
  typeof value === 'string' ? value.trim() : '';
const fullName = (first?: string | null, last?: string | null) =>
  [first, last]
    .map((v) => (v ?? '').trim())
    .filter(Boolean)
    .join(' ');
// UPDATE … RETURNING: TypeORM devuelve [filas, cuántas]
const returned = <T>(out: unknown): T[] =>
  Array.isArray(out) && Array.isArray(out[0])
    ? (out[0] as T[])
    : Array.isArray(out)
      ? (out as T[])
      : [];

// $1 es siempre la hora de ahora (ver filters): con ella, si la cuenta de su coordinador está vencida
const FROM = `FROM leaders l
  JOIN coordinators c ON c."personCedula" = l."coordinatorCedula"
  LEFT JOIN persons p ON p.cedula = l."personCedula"
  LEFT JOIN LATERAL (SELECT u.username FROM users u WHERE u."personCedula" = l."personCedula" ORDER BY u.id LIMIT 1) u ON true`;
// La lista y sus filtros (punto 92): además, sus campos a la medida y si su coordinador ya no puede entrar.
// Usa $1 como «ahora»: solo con los parámetros de filters()
const FROM_LIST = `${FROM}
  LEFT JOIN required_field_overrides rf ON rf."group" = 'leader' AND rf."personCedula" = l."personCedula"
  LEFT JOIN LATERAL (SELECT bool_or(cu."suspendedAt" IS NOT NULL) AS suspended,
                            bool_and(cu."accessUntil" IS NOT NULL AND cu."accessUntil" <= $1::timestamptz) AS expired
                       FROM users cu WHERE cu."personCedula" = l."coordinatorCedula" AND cu.role = 'coordinator') ca ON true`;
// Su coordinador ya no puede entrar (suspendido o con la cuenta vencida): el líder sigue si tiene permiso (punto 92)
const COORD_BLOCKED_SQL = `(coalesce(ca.suspended, false) OR coalesce(ca.expired, false))`;

@Injectable()
export class LeaderDigitService {
  constructor(
    @InjectRepository(Coordinator)
    private readonly coordinatorsRepository: Repository<Coordinator>,
  ) {}

  // El coordinador y lo que se buscó ($1 es la hora de ahora, para el plazo)
  private filters(query: Record<string, unknown>, now: Date) {
    const params: unknown[] = [now];
    const conds: string[] = [];
    const coordinator = text(query.coordinator);
    if (coordinator) {
      params.push(coordinator);
      conds.push(`l."coordinatorCedula" = $${params.length}`);
    }
    const q = text(query.q).replace(/\s+/g, ' ').slice(0, 60);
    if (q) {
      const parts: string[] = [];
      const byName = wordsCondition(
        normText('p."firstName"', 'p."lastName"'),
        q,
        numberedParams(params),
      );
      if (byName) parts.push(byName);
      const digits = q.replace(/[.\s-]/g, '');
      if (/^\d{3,}$/.test(digits)) {
        params.push(`${digits}%`);
        parts.push(`l."personCedula" LIKE $${params.length}`);
      }
      if (/^[a-z0-9._-]{3,}$/i.test(q)) {
        params.push(`${q.toLowerCase()}%`);
        parts.push(`u.username LIKE $${params.length}`);
      }
      conds.push(parts.length ? `(${parts.join(' OR ')})` : 'false');
    }
    const state = cleanFilter(query.state);
    const stateCond =
      state === 'noAccount'
        ? `u.username IS NULL`
        : state === 'all'
          ? null
          : state === 'custom'
            ? `rf.id IS NOT NULL`
            : state === 'coordinatorBlocked'
              ? `${leaderStateSql('$1::timestamptz')} = 'open' AND ${COORD_BLOCKED_SQL}`
              : `${leaderStateSql('$1::timestamptz')} = '${state}'`;
    return { params, conds, stateCond, state };
  }

  // La lista, de a 50, con los números de arriba (Todos · Pueden · Se cerró · No pueden · Sin cuenta)
  async list(query: Record<string, unknown>, now = new Date()) {
    const { params, conds, stateCond, state } = this.filters(query, now);
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const offset = Math.max(0, Math.min(Number(query.offset) || 0, 1_000_000));
    const pageConds = [...conds, ...(stateCond ? [stateCond] : [])];
    const pageWhere = pageConds.length
      ? `WHERE ${pageConds.join(' AND ')}`
      : '';
    const STATE = leaderStateSql('$1::timestamptz');
    const [[counts], rows] = await Promise.all([
      this.coordinatorsRepository.query(
        `SELECT count(*)::int AS "all",
                (count(*) FILTER (WHERE ${STATE} = 'open'))::int AS open,
                (count(*) FILTER (WHERE ${STATE} = 'closed'))::int AS closed,
                (count(*) FILTER (WHERE ${STATE} = 'off'))::int AS off,
                (count(*) FILTER (WHERE u.username IS NULL))::int AS "noAccount",
                (count(*) FILTER (WHERE rf.id IS NOT NULL))::int AS custom,
                (count(*) FILTER (WHERE ${STATE} = 'open' AND ${COORD_BLOCKED_SQL}))::int AS "coordinatorBlocked"
           ${FROM_LIST} ${where}`,
        params,
      ) as Promise<Array<Record<string, number>>>,
      this.coordinatorsRepository.query(
        `SELECT l."personCedula" AS cedula, p."firstName", p."lastName", l."coordinatorCedula",
                cp."firstName" AS "coordFirst", cp."lastName" AS "coordLast",
                ${STATE} AS state, ${LEADER_UNTIL_SQL} AS until, ${LEADER_SOURCE_SQL} AS source, u.username,
                rf.fields AS "ownFields", ca.suspended AS "coordSuspended", ca.expired AS "coordExpired"
           ${FROM_LIST} LEFT JOIN persons cp ON cp.cedula = l."coordinatorCedula"
           ${pageWhere}
          ORDER BY p."firstName", p."lastName", l."personCedula"
          LIMIT ${PAGE} OFFSET ${offset}`,
        params,
      ) as Promise<Array<Record<string, any>>>,
    ]);
    // Lo que digitó cada uno él mismo (no lo que le digitaron el coordinador o su ayudante)
    const usernames = rows.map((r) => r.username).filter(Boolean);
    const typed: Array<Record<string, any>> = usernames.length
      ? await this.coordinatorsRepository.query(
          `SELECT d."enteredBy" AS username,
                  (count(*) FILTER (WHERE d.result IN ('new', 'existing')))::int AS "inBase",
                  (count(*) FILTER (WHERE d.pending AND d."verifyStatus" IN ('pending', 'returned')))::int AS "toVerify",
                  (count(*) FILTER (WHERE NOT d.pending AND (d.result IS NULL OR d.result IN ('rejected', 'cross', 'error'))))::int AS "notIn"
             FROM digitizer_drafts d
            WHERE d."leaderCedula" = ANY($1) AND d."enteredBy" = ANY($2)
            GROUP BY 1`,
          [rows.map((r) => r.cedula), usernames],
        )
      : [];
    const byUser = new Map(typed.map((t) => [t.username, t]));
    const total = state === 'all' ? counts.all : (counts[state] ?? 0);
    return {
      counts,
      total,
      offset,
      page: PAGE,
      coordinator: text(query.coordinator)
        ? await this.coordinatorInfo(text(query.coordinator))
        : null,
      rows: rows.map((r) => ({
        cedula: r.cedula,
        name: fullName(r.firstName, r.lastName) || r.cedula,
        coordinator: {
          cedula: r.coordinatorCedula,
          name: fullName(r.coordFirst, r.coordLast) || r.coordinatorCedula,
          // Si ya no puede entrar: 'suspended' o 'expired' (su cuenta se venció)
          blocked: r.coordSuspended
            ? 'suspended'
            : r.coordExpired
              ? 'expired'
              : null,
        },
        // Los campos obligatorios a su medida (punto 92): { neighborhood: 'skip', … } y en palabras
        own: readOwnFields(r.ownFields),
        ownText: ownFieldsText(readOwnFields(r.ownFields)),
        username: r.username ?? null,
        state: r.state as 'open' | 'closed' | 'off',
        until: r.state === 'off' ? null : (r.until ?? null),
        source: r.source ?? null,
        typed: {
          inBase: byUser.get(r.username)?.inBase ?? 0,
          toVerify: byUser.get(r.username)?.toVerify ?? 0,
          notIn: byUser.get(r.username)?.notIn ?? 0,
        },
      })),
    };
  }

  // Lo de su coordinador que la pantalla dice arriba: su verificador y su plazo
  private async coordinatorInfo(cedula: string) {
    const [c]: Array<Record<string, any>> =
      await this.coordinatorsRepository.query(
        `SELECT c."personCedula" AS cedula, p."firstName", p."lastName", c."digitEnabled", c."digitUntil", c."leadersDigit", c."leadersDigitUntil",
              vp."firstName" AS "verifierFirst", vp."lastName" AS "verifierLast", (vu.username IS NOT NULL) AS "hasVerifier"
         FROM coordinators c
         LEFT JOIN persons p ON p.cedula = c."personCedula"
         LEFT JOIN users vu ON vu.username = c.verifier
         LEFT JOIN persons vp ON vp.cedula = vu."personCedula"
        WHERE c."personCedula" = $1`,
        [cedula],
      );
    if (!c) return null;
    return {
      cedula: c.cedula,
      name: fullName(c.firstName, c.lastName) || c.cedula,
      digitEnabled: c.digitEnabled,
      digitUntil: c.digitUntil ?? null,
      trusted: c.leadersDigit,
      trustedUntil: c.leadersDigitUntil ?? null,
      // Sin verificador, lo verifica el Admin
      verifierName: c.hasVerifier
        ? fullName(c.verifierFirst, c.verifierLast) || 'Un digitador'
        : null,
    };
  }

  // «Marcar los N de este filtro»: las cédulas de todos (para mandarlas de a partes)
  async cedulas(query: Record<string, unknown>, now = new Date()) {
    const { params, conds, stateCond } = this.filters(query, now);
    // $1 (la hora) va siempre en la consulta, aunque el filtro no lo use («Le falta la cuenta» no lo usa)
    const all = [
      ...conds,
      ...(stateCond ? [stateCond] : []),
      `$1::timestamptz IS NOT NULL`,
    ];
    const rows: Array<{ cedula: string }> =
      await this.coordinatorsRepository.query(
        `SELECT l."personCedula" AS cedula ${FROM_LIST} WHERE ${all.join(' AND ')}
        ORDER BY p."firstName", p."lastName", l."personCedula" LIMIT ${MAX_CEDULAS + 1}`,
        params,
      );
    return {
      cedulas: rows.slice(0, MAX_CEDULAS).map((r) => r.cedula),
      more: rows.length > MAX_CEDULAS,
    };
  }

  // Prender (con su plazo), apagar o cambiar el plazo a los marcados
  async update(input: unknown, now = new Date()) {
    const clean = cleanLeaderDigitChange(input, now);
    if ('error' in clean) throw new BadRequestException(clean.error);
    // La fecha va como $2 solo si se escogió una (si no, la consulta no lleva $2)
    const date = untilParam(clean.until);
    const until = untilSql(clean.until, 'c."digitUntil"', '$2');
    const withDate = (params: unknown[]) => (date ? [...params, date] : params);
    let changed: Array<{ cedula: string; until: Date | null }>;
    if (clean.action === 'off') {
      // A uno de un coordinador de confianza queda «apagado a mano»; a los demás se les quita lo suyo
      changed = returned(
        await this.coordinatorsRepository.query(
          `UPDATE leaders l
              SET "digitSetting" = CASE WHEN c."leadersDigit" THEN 'off' ELSE NULL END,
                  "digitFor" = CASE WHEN c."leadersDigit" THEN l."coordinatorCedula" ELSE NULL END,
                  "digitUntil" = NULL
             FROM coordinators c
            WHERE c."personCedula" = l."coordinatorCedula" AND l."personCedula" = ANY($1)
        RETURNING l."personCedula" AS cedula, NULL::timestamptz AS until`,
          [clean.cedulas],
        ),
      );
    } else {
      // «Cambiar plazo» solo a los que ya pueden (a uno de confianza le queda un plazo propio)
      const onlyEnabled =
        clean.action === 'until' ? `AND ${LEADER_ENABLED_SQL}` : '';
      changed = returned(
        await this.coordinatorsRepository.query(
          `UPDATE leaders l
              SET "digitSetting" = 'on', "digitFor" = l."coordinatorCedula", "digitUntil" = ${until}
             FROM coordinators c
            WHERE c."personCedula" = l."coordinatorCedula" AND l."personCedula" = ANY($1) ${onlyEnabled}
        RETURNING l."personCedula" AS cedula, l."digitUntil" AS until`,
          withDate([clean.cedulas]),
        ),
      );
    }
    const cedulas = changed.map((r) => r.cedula);
    // «Si a alguno se le vence la cuenta antes, alargarla hasta esa fecha» (sin fecha límite: se le quita el plazo)
    let accounts = 0;
    if (clean.extendAccount && clean.action !== 'off' && cedulas.length > 0) {
      accounts = returned(
        await this.coordinatorsRepository.query(
          `UPDATE users u SET "accessUntil" = l."digitUntil"
             FROM leaders l
            WHERE u."personCedula" = l."personCedula" AND l."personCedula" = ANY($1) AND u.role <> 'admin'
              AND u."accessUntil" IS NOT NULL AND (l."digitUntil" IS NULL OR u."accessUntil" < l."digitUntil")
        RETURNING u."personCedula"`,
          [cedulas],
        ),
      ).length;
    }
    return {
      updated: cedulas.length,
      // Los que no se cambiaron («Cambiar plazo» a uno que no podía digitar)
      skipped: clean.cedulas.length - cedulas.length,
      accounts,
      // Quedaron con el plazo de su coordinador, que ya se cerró
      closed: changed.filter(
        (r) => r.until && new Date(r.until).getTime() <= now.getTime(),
      ).length,
      // Para armar sus mensajes y generar las cuentas que falten (solo al prender)
      people: clean.action === 'on' ? await this.peopleOf(cedulas) : [],
    };
  }

  // Nombre, celular y usuario (null: le falta la cuenta) de cada uno, para sus mensajes
  private async peopleOf(cedulas: string[]) {
    const rows: Array<Record<string, any>> = await findInParts(
      cedulas.slice(0, MAX_PEOPLE),
      (part) =>
        this.coordinatorsRepository.query(
          `SELECT l."personCedula" AS cedula, p."firstName", p."lastName", p.phone, u.username, ${LEADER_UNTIL_SQL} AS until
           ${FROM} WHERE l."personCedula" = ANY($1)
          ORDER BY p."firstName", p."lastName"`,
          [part],
        ),
    );
    return rows.map((r) => ({
      cedula: r.cedula,
      name: fullName(r.firstName, r.lastName) || r.cedula,
      phone: r.phone ?? null,
      username: r.username ?? null,
      until: r.until ?? null,
    }));
  }

  // Al suspender o eliminar la cuenta de coordinadores (Credenciales, punto 92): cuántos de sus
  // líderes pueden digitar hoy (para preguntar «¿Qué hacemos con ellos?»)
  async ofCoordinators(input: unknown, now = new Date()) {
    const cedulas = cleanCedulas(
      (input as { cedulas?: unknown })?.cedulas,
      'coordinadores',
    );
    if ('error' in cedulas) return { leaders: 0 };
    const [{ leaders }]: Array<{ leaders: number }> =
      await this.coordinatorsRepository.query(
        `SELECT count(*)::int AS leaders FROM leaders l JOIN coordinators c ON c."personCedula" = l."coordinatorCedula"
          WHERE l."coordinatorCedula" = ANY($2) AND ${leaderStateSql('$1::timestamptz')} = 'open'`,
        [now, cedulas],
      );
    return { leaders };
  }

  // «Apagarles digitar también»: a los líderes de esos coordinadores, lo que se les prendió uno
  // por uno y la confianza de su coordinador. Al reactivarlo, no se vuelve a prender solo.
  async offForCoordinators(input: unknown, now = new Date()) {
    const cedulas = cleanCedulas(
      (input as { cedulas?: unknown })?.cedulas,
      'coordinadores',
    );
    if ('error' in cedulas) throw new BadRequestException(cedulas.error);
    const { leaders } = await this.ofCoordinators({ cedulas }, now);
    await this.coordinatorsRepository.query(
      `UPDATE leaders l SET "digitSetting" = NULL, "digitUntil" = NULL, "digitFor" = NULL
        WHERE l."coordinatorCedula" = ANY($1) AND l."digitSetting" = 'on' AND l."digitFor" = l."coordinatorCedula"`,
      [cedulas],
    );
    const untrusted = returned<{ cedula: string }>(
      await this.coordinatorsRepository.query(
        `UPDATE coordinators SET "leadersDigit" = false, "leadersDigitUntil" = NULL
          WHERE "personCedula" = ANY($1) AND "leadersDigit" RETURNING "personCedula" AS cedula`,
        [cedulas],
      ),
    ).length;
    return { leaders, coordinators: cedulas.length, untrusted };
  }

  // Los coordinadores de confianza (arriba de la lista)
  async trusted() {
    const rows: Array<Record<string, any>> =
      await this.coordinatorsRepository.query(
        `SELECT c."personCedula" AS cedula, p."firstName", p."lastName", c."leadersDigitUntil" AS until,
              coalesce(ld.leaders, 0) AS leaders, coalesce(ld."manualOff", 0) AS "manualOff"
         FROM coordinators c
         LEFT JOIN persons p ON p.cedula = c."personCedula"
         LEFT JOIN (SELECT l."coordinatorCedula", count(*)::int AS leaders,
                           (count(*) FILTER (WHERE l."digitSetting" = 'off' AND l."digitFor" = l."coordinatorCedula"))::int AS "manualOff"
                      FROM leaders l GROUP BY 1) ld ON ld."coordinatorCedula" = c."personCedula"
        WHERE c."leadersDigit"
        ORDER BY p."firstName", p."lastName"`,
      );
    return rows.map((r) => ({
      cedula: r.cedula,
      name: fullName(r.firstName, r.lastName) || r.cedula,
      until: r.until ?? null,
      leaders: r.leaders,
      manualOff: r.manualOff,
    }));
  }

  // Todos los coordinadores, para la ventana «Coordinadores de confianza» (con buscador)
  async coordinators(query: Record<string, unknown>) {
    const params: unknown[] = [];
    const byName = wordsCondition(
      normText('p."firstName"', 'p."lastName"'),
      text(query.q).slice(0, 60),
      numberedParams(params),
    );
    const rows: Array<Record<string, any>> =
      await this.coordinatorsRepository.query(
        `SELECT c."personCedula" AS cedula, p."firstName", p."lastName", c."digitEnabled", c."digitUntil", c."leadersDigit", c."leadersDigitUntil",
              coalesce(ld.leaders, 0) AS leaders, coalesce(ld."ownOn", 0) AS "ownOn"
         FROM coordinators c
         LEFT JOIN persons p ON p.cedula = c."personCedula"
         LEFT JOIN (SELECT l."coordinatorCedula", count(*)::int AS leaders,
                           (count(*) FILTER (WHERE l."digitSetting" = 'on' AND l."digitFor" = l."coordinatorCedula"))::int AS "ownOn"
                      FROM leaders l GROUP BY 1) ld ON ld."coordinatorCedula" = c."personCedula"
        ${byName ? `WHERE ${byName}` : ''}
        ORDER BY p."firstName", p."lastName"`,
        params,
      );
    return rows.map((r) => ({
      cedula: r.cedula,
      name: fullName(r.firstName, r.lastName) || r.cedula,
      leaders: r.leaders,
      // Los que ya digitan porque se los prendieron a ellos
      ownOn: r.ownOn,
      digitUntil: r.digitEnabled ? (r.digitUntil ?? null) : null,
      trusted: r.leadersDigit,
      trustedUntil: r.leadersDigitUntil ?? null,
    }));
  }

  // Hacer o quitar de confianza a uno o a varios coordinadores
  async updateTrust(input: unknown, now = new Date()) {
    const clean = cleanTrustChange(input, now);
    if ('error' in clean) throw new BadRequestException(clean.error);
    const changed = returned<{ cedula: string }>(
      clean.trusted
        ? await this.coordinatorsRepository.query(
            `UPDATE coordinators c SET "leadersDigit" = true, "leadersDigitUntil" = ${untilSql(clean.until, 'c."digitUntil"', '$2')}
              WHERE c."personCedula" = ANY($1) RETURNING c."personCedula" AS cedula`,
            untilParam(clean.until)
              ? [clean.cedulas, untilParam(clean.until)]
              : [clean.cedulas],
          )
        : await this.coordinatorsRepository.query(
            `UPDATE coordinators c SET "leadersDigit" = false, "leadersDigitUntil" = NULL
              WHERE c."personCedula" = ANY($1) RETURNING c."personCedula" AS cedula`,
            [clean.cedulas],
          ),
    ).map((r) => r.cedula);
    const leaders: Array<{ cedula: string }> = changed.length
      ? await this.coordinatorsRepository.query(
          `SELECT l."personCedula" AS cedula FROM leaders l JOIN coordinators c ON c."personCedula" = l."coordinatorCedula"
            WHERE l."coordinatorCedula" = ANY($1) ${clean.trusted ? `AND ${LEADER_ENABLED_SQL}` : ''}`,
          [changed],
        )
      : [];
    return {
      updated: changed.length,
      // Los líderes que ahora pueden digitar (o, al quitar la confianza, los que tenía)
      leaders: leaders.length,
      people: clean.trusted
        ? await this.peopleOf(leaders.map((l) => l.cedula))
        : [],
    };
  }
}
