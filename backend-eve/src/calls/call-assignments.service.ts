import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { CallAssignment } from './call-assignment.entity.js';
import { User } from '../users/user.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';

// Asignaciones de Llamadas (ver call-assignment.entity.ts): el Admin le da a
// cada Llamador varios coordinadores completos o líderes sueltos de una vez.

const fullName = (first?: string | null, last?: string | null) =>
  first ? `${first} ${last ?? ''}`.trim() : '—';

export interface CallAssignmentRow {
  id: number;
  callerCedula: string;
  callerName: string;
  kind: 'coordinator' | 'leader';
  coordinatorCedula: string | null;
  coordinatorName: string;
  leaderCedula: string | null;
  leaderName: string | null;
  // Coordinador completo: cuántos líderes tiene hoy (null en un líder suelto)
  leaders: number | null;
  affiliates: number;
}

export interface SkippedAssignment {
  cedula: string;
  name: string;
  reason: string;
}

@Injectable()
export class CallAssignmentsService {
  constructor(
    @InjectRepository(CallAssignment)
    private readonly assignmentsRepository: Repository<CallAssignment>,
    @InjectRepository(User) private readonly usersRepository: Repository<User>,
    @InjectRepository(Leader)
    private readonly leadersRepository: Repository<Leader>,
    @InjectRepository(Coordinator)
    private readonly coordinatorsRepository: Repository<Coordinator>,
  ) {}

  // Los Llamadores, para elegir a quién asignar.
  async llamadores(): Promise<
    Array<{ personCedula: string; username: string; name: string }>
  > {
    const users = await this.usersRepository.find({
      where: { role: 'llamador' },
      relations: ['person'],
    });
    return users
      .map((u) => ({
        personCedula: u.personCedula,
        username: u.username,
        name: fullName(u.person?.firstName, u.person?.lastName),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  // Todas las asignaciones, con nombres y cuántos afiliados trae cada una.
  async list(): Promise<CallAssignmentRow[]> {
    const rows: Array<Record<string, any>> = await this.assignmentsRepository
      .query(`
      SELECT ca.id, ca."callerCedula", cp."firstName" AS "callerFirst", cp."lastName" AS "callerLast",
             ca."coordinatorCedula", ca."leaderCedula", lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast",
             coalesce(ca."coordinatorCedula", l."coordinatorCedula") AS "ownerCoordinatorCedula",
             op."firstName" AS "coordFirst", op."lastName" AS "coordLast",
             (CASE WHEN ca."coordinatorCedula" IS NOT NULL
                   THEN (SELECT count(*) FROM affiliates a JOIN leaders l3 ON l3."personCedula" = a."leaderCedula"
                          WHERE l3."coordinatorCedula" = ca."coordinatorCedula")
                   ELSE (SELECT count(*) FROM affiliates a WHERE a."leaderCedula" = ca."leaderCedula") END)::int AS affiliates,
             (CASE WHEN ca."coordinatorCedula" IS NOT NULL
                   THEN (SELECT count(*) FROM leaders l4 WHERE l4."coordinatorCedula" = ca."coordinatorCedula") END)::int AS leaders
        FROM call_assignments ca
        LEFT JOIN persons cp ON cp.cedula = ca."callerCedula"
        LEFT JOIN leaders l ON l."personCedula" = ca."leaderCedula"
        LEFT JOIN persons lp ON lp.cedula = ca."leaderCedula"
        LEFT JOIN persons op ON op.cedula = coalesce(ca."coordinatorCedula", l."coordinatorCedula")
       ORDER BY ca."createdAt" DESC, ca.id DESC`);
    return rows.map((r) => ({
      id: r.id,
      callerCedula: r.callerCedula,
      callerName: fullName(r.callerFirst, r.callerLast),
      kind: r.coordinatorCedula ? 'coordinator' : 'leader',
      coordinatorCedula: r.ownerCoordinatorCedula ?? null,
      coordinatorName: fullName(r.coordFirst, r.coordLast),
      leaderCedula: r.leaderCedula ?? null,
      leaderName: r.leaderCedula ? fullName(r.leaderFirst, r.leaderLast) : null,
      leaders: r.leaders ?? null,
      affiliates: r.affiliates,
    }));
  }

  // Asigna de una vez varios coordinadores completos y/o líderes sueltos a un
  // Llamador. Cada coordinador o líder queda con UN solo llamador, así que se
  // salta (y se dice por qué) lo que ya está con alguien, y un líder cuyo
  // coordinador ya está asignado. Un coordinador con líderes repartidos entre
  // otros llamadores tampoco se puede dar completo.
  async assign(
    callerCedula: string,
    coordinatorCedulas: unknown,
    leaderCedulas: unknown,
  ): Promise<{ assigned: number; skipped: SkippedAssignment[] }> {
    const clean = (v: unknown) => [
      ...new Set(
        (Array.isArray(v) ? v : [])
          .map((c) => String(c).trim())
          .filter(Boolean),
      ),
    ];
    const coords = clean(coordinatorCedulas);
    const leaders = clean(leaderCedulas);
    if (!callerCedula || coords.length + leaders.length === 0) {
      throw new BadRequestException('Falta el llamador o a quién asignarle');
    }
    const caller = await this.usersRepository.findOne({
      where: { personCedula: callerCedula, role: 'llamador' },
    });
    if (!caller) {
      throw new BadRequestException('Ese usuario no es Llamador');
    }

    const [existing, coordinatorRows, leaderRows, llamadores] =
      await Promise.all([
        this.assignmentsRepository.find(),
        coords.length
          ? this.coordinatorsRepository.find({
              where: { personCedula: In(coords) },
              relations: ['person'],
            })
          : [],
        leaders.length
          ? this.leadersRepository.find({
              where: { personCedula: In(leaders) },
              relations: ['person'],
            })
          : [],
        this.llamadores(),
      ]);
    const callerName = new Map(llamadores.map((l) => [l.personCedula, l.name]));
    const nameOfCaller = (cedula: string) =>
      callerName.get(cedula) ?? 'otro llamador';

    // Quién tiene qué hoy (se va poniendo al día con lo que se asigna aquí)
    const coordinatorOwner = new Map<string, string>();
    const leaderOwner = new Map<string, string>();
    for (const a of existing) {
      if (a.coordinatorCedula)
        coordinatorOwner.set(a.coordinatorCedula, a.callerCedula);
      if (a.leaderCedula) leaderOwner.set(a.leaderCedula, a.callerCedula);
    }
    // Coordinador de cada líder suelto ya asignado, para saber si un coordinador tiene líderes repartidos
    const looseLeaders = existing
      .filter((a) => a.leaderCedula)
      .map((a) => a.leaderCedula as string);
    const looseLeaderRows = looseLeaders.length
      ? await this.leadersRepository.find({
          where: { personCedula: In(looseLeaders) },
        })
      : [];
    const looseOwnersByCoordinator = new Map<string, Set<string>>();
    for (const l of looseLeaderRows) {
      const owner = leaderOwner.get(l.personCedula) as string;
      if (!looseOwnersByCoordinator.has(l.coordinatorCedula))
        looseOwnersByCoordinator.set(l.coordinatorCedula, new Set());
      looseOwnersByCoordinator.get(l.coordinatorCedula)!.add(owner);
    }

    const skipped: SkippedAssignment[] = [];
    const toCreate: Array<Partial<CallAssignment>> = [];

    const coordinatorByCedula = new Map(
      coordinatorRows.map((c) => [c.personCedula, c]),
    );
    for (const cedula of coords) {
      const c = coordinatorByCedula.get(cedula);
      const name = c
        ? fullName(c.person?.firstName, c.person?.lastName)
        : cedula;
      const owner = coordinatorOwner.get(cedula);
      const others = [...(looseOwnersByCoordinator.get(cedula) ?? [])].filter(
        (o) => o !== callerCedula,
      );
      if (!c) skipped.push({ cedula, name, reason: 'no es coordinador' });
      else if (owner === callerCedula)
        skipped.push({ cedula, name, reason: 'ya lo tiene' });
      else if (owner)
        skipped.push({
          cedula,
          name,
          reason: `ya está con ${nameOfCaller(owner)}`,
        });
      else if (others.length)
        skipped.push({
          cedula,
          name,
          reason: `tiene líderes repartidos con ${others.map(nameOfCaller).join(', ')}`,
        });
      else {
        coordinatorOwner.set(cedula, callerCedula);
        toCreate.push({
          callerCedula,
          coordinatorCedula: cedula,
          leaderCedula: null,
        });
      }
    }

    const leaderByCedula = new Map(leaderRows.map((l) => [l.personCedula, l]));
    for (const cedula of leaders) {
      const l = leaderByCedula.get(cedula);
      const name = l
        ? fullName(l.person?.firstName, l.person?.lastName)
        : cedula;
      const owner = leaderOwner.get(cedula);
      const coordinatorWith = l
        ? coordinatorOwner.get(l.coordinatorCedula)
        : undefined;
      if (!l) skipped.push({ cedula, name, reason: 'no es líder' });
      else if (owner === callerCedula)
        skipped.push({ cedula, name, reason: 'ya lo tiene' });
      else if (owner)
        skipped.push({
          cedula,
          name,
          reason: `ya está con ${nameOfCaller(owner)}`,
        });
      else if (coordinatorWith === callerCedula)
        skipped.push({
          cedula,
          name,
          reason: 'ya tiene a su coordinador completo',
        });
      else if (coordinatorWith)
        skipped.push({
          cedula,
          name,
          reason: `su coordinador está con ${nameOfCaller(coordinatorWith)}`,
        });
      else {
        leaderOwner.set(cedula, callerCedula);
        toCreate.push({
          callerCedula,
          coordinatorCedula: null,
          leaderCedula: cedula,
        });
      }
    }

    if (toCreate.length > 0) {
      await this.assignmentsRepository.save(
        toCreate.map((row) => this.assignmentsRepository.create(row)),
      );
    }
    return { assigned: toCreate.length, skipped };
  }

  async unassign(id: number): Promise<{ deleted: boolean }> {
    const result = await this.assignmentsRepository.delete(id);
    return { deleted: (result.affected ?? 0) > 0 };
  }

  // Quitar varias de una vez (las marcadas en «Asignados»)
  async unassignMany(idsInput: unknown): Promise<{ removed: number }> {
    const ids = [
      ...new Set(
        (Array.isArray(idsInput) ? idsInput : [])
          .map(Number)
          .filter((n) => Number.isInteger(n) && n > 0),
      ),
    ];
    if (ids.length === 0)
      throw new BadRequestException('No hay nada marcado para quitar');
    const result = await this.assignmentsRepository.delete({ id: In(ids) });
    return { removed: result.affected ?? 0 };
  }

  // Para el panel del Llamador: si no tiene nada asignado, se lo dice.
  async summaryFor(
    callerCedula: string,
  ): Promise<{ coordinators: number; leaders: number }> {
    const rows = await this.assignmentsRepository.find({
      where: { callerCedula },
    });
    return {
      coordinators: rows.filter((r) => r.coordinatorCedula).length,
      leaders: rows.filter((r) => r.leaderCedula).length,
    };
  }
}
