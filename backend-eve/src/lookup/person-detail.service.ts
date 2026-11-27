import { Injectable, NotFoundException } from '@nestjs/common';
import { SUPPORT_NAME } from '../shared/support-name.js';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { Person } from '../people/person.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import type { PedagogyStatus } from '../leaders/leader.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import type { CrossStatus, PhotoStatus, PedagogyFlagReason } from '../affiliates/affiliate.entity.js';
import { CallLog } from '../calls/call-log.entity.js';
import type { CallResult } from '../calls/call-log.entity.js';

interface PersonRef {
  cedula: string;
  name: string;
}

interface GroupRef {
  code: string;
  name: string;
}

interface AffiliateCounts {
  affiliates: number;
  inCensus: number;
  notFound: number;
  notCrossed: number;
  photoApproved: number;
  photoPending: number;
}

export interface PersonDetail {
  // "Digitado por …": quién lo digitó, si fue un Digitador (como afiliado,
  // líder o coordinador — el primero que tenga), y cuándo.
  enteredBy: null | { name: string; as: 'Afiliado' | 'Líder' | 'Coordinador'; at: Date };
  // Si se trajo de un respaldo: de cuál y quién (ver backups/person-restore.service.ts)
  restored: null | { at: Date; from: string | null; by: string | null };
  person: Pick<
    Person,
    'cedula' | 'firstName' | 'lastName' | 'phone' | 'phone2' | 'email' | 'address' | 'neighborhood' | 'municipality' | 'birthDate' | 'sex'
  >;
  coordinator: null | {
    group: GroupRef | null;
    totals: AffiliateCounts & { leaders: number };
    leaders: Array<PersonRef & { phone: string | null; pedagogyStatus: PedagogyStatus | null; counts: AffiliateCounts }>;
  };
  leader: null | {
    coordinator: PersonRef | null;
    group: GroupRef | null;
    pedagogyStatus: PedagogyStatus | null;
    totals: AffiliateCounts;
    affiliates: Array<
      PersonRef & {
        phone: string | null;
        isSelf: boolean;
        crossStatus: CrossStatus;
        photoStatus: PhotoStatus;
        votingPlace: string | null;
        votingTable: string | null;
      }
    >;
  };
  affiliate: null | {
    leader: PersonRef | null;
    coordinator: PersonRef | null;
    group: GroupRef | null;
    isSelf: boolean;
    crossStatus: CrossStatus;
    votingDepartment: string | null;
    votingMunicipality: string | null;
    votingZone: string | null;
    votingLocality: string | null;
    votingPlace: string | null;
    votingAddress: string | null;
    votingTable: string | null;
    photoStatus: PhotoStatus;
    registeredAt: Date;
    pedagogyFlagReason: PedagogyFlagReason | null;
    calls: { total: number; last: { result: CallResult; calledAt: Date; callerName: string } | null };
  };
}

function fullName(person: { firstName: string; lastName: string } | null | undefined): string {
  return person ? `${person.firstName} ${person.lastName}`.trim() : '';
}

function personRef(cedula: string | null | undefined, person: { firstName: string; lastName: string } | null | undefined): PersonRef | null {
  return cedula ? { cedula, name: fullName(person) || cedula } : null;
}

function groupRef(group: { code: string; name: string } | null | undefined): GroupRef | null {
  return group ? { code: group.code, name: group.name } : null;
}

function emptyCounts(): AffiliateCounts {
  return { affiliates: 0, inCensus: 0, notFound: 0, notCrossed: 0, photoApproved: 0, photoPending: 0 };
}

export function countAffiliates(rows: Array<{ crossStatus: CrossStatus; photoStatus: PhotoStatus }>): AffiliateCounts {
  const counts = emptyCounts();
  for (const a of rows) {
    counts.affiliates++;
    if (a.crossStatus === 'found') counts.inCensus++;
    else if (a.crossStatus === 'not_found') counts.notFound++;
    else counts.notCrossed++;
    if (a.photoStatus === 'approved') counts.photoApproved++;
    if (a.photoStatus === 'uploaded') counts.photoPending++;
  }
  return counts;
}

// Ficha de consulta de una cédula — una misma persona puede ser Coordinador,
// Líder y Afiliado a la vez (ej. el Líder siempre es su propio afiliado), así
// que se devuelven las tres secciones y el frontend pinta las que vengan.
// Hacia abajo trae lo justo para navegar en cascada (los líderes del
// coordinador, los afiliados del líder); el detalle de cada uno se pide al
// abrirlo, no todo de una vez.
@Injectable()
export class PersonDetailService {
  constructor(
    @InjectRepository(Person)
    private readonly peopleRepository: Repository<Person>,
    @InjectRepository(Coordinator)
    private readonly coordinatorsRepository: Repository<Coordinator>,
    @InjectRepository(Leader)
    private readonly leadersRepository: Repository<Leader>,
    @InjectRepository(Affiliate)
    private readonly affiliatesRepository: Repository<Affiliate>,
    @InjectRepository(CallLog)
    private readonly callsRepository: Repository<CallLog>,
  ) {}

  async getDetail(cedula: string): Promise<PersonDetail> {
    const person = await this.peopleRepository.findOneBy({ cedula });
    if (!person) {
      throw new NotFoundException(`No hay nadie con la cédula "${cedula}"`);
    }

    const [coordinator, leader, affiliate] = await Promise.all([
      this.coordinatorsRepository.findOne({ where: { personCedula: cedula }, relations: ['group'] }),
      this.leadersRepository.findOne({ where: { personCedula: cedula }, relations: ['coordinator', 'coordinator.person', 'coordinator.group'] }),
      this.affiliatesRepository.findOne({
        where: { personCedula: cedula },
        relations: ['leader', 'leader.person', 'leader.coordinator', 'leader.coordinator.person', 'leader.coordinator.group'],
      }),
    ]);

    const entered = [
      { row: affiliate, as: 'Afiliado' as const },
      { row: leader, as: 'Líder' as const },
      { row: coordinator, as: 'Coordinador' as const },
    ].find((e) => e.row?.enteredByName);

    return {
      enteredBy: entered?.row ? { name: entered.row.enteredByName as string, as: entered.as, at: entered.row.registeredAt } : null,
      // Quién: solo el Super Admin restaura personas; la campaña lo ve como «Soporte de EVE», también en lo restaurado
      // antes, que guardaba su usuario (hallazgo n.º 37)
      restored: person.restoredAt ? { at: person.restoredAt, from: person.restoredFrom ?? null, by: SUPPORT_NAME } : null,
      person: {
        cedula: person.cedula,
        firstName: person.firstName,
        lastName: person.lastName,
        phone: person.phone,
        phone2: person.phone2,
        email: person.email,
        address: person.address,
        neighborhood: person.neighborhood,
        municipality: person.municipality,
        birthDate: person.birthDate,
        sex: person.sex,
      },
      coordinator: coordinator ? await this.coordinatorSection(coordinator) : null,
      leader: leader ? await this.leaderSection(leader) : null,
      affiliate: affiliate ? await this.affiliateSection(affiliate) : null,
    };
  }

  private async coordinatorSection(coordinator: Coordinator): Promise<NonNullable<PersonDetail['coordinator']>> {
    const leaders = await this.leadersRepository.find({ where: { coordinatorCedula: coordinator.personCedula }, relations: ['person'] });
    const affiliates = leaders.length
      ? await this.affiliatesRepository.find({
          where: { leaderCedula: In(leaders.map((l) => l.personCedula)) },
          select: { personCedula: true, leaderCedula: true, crossStatus: true, photoStatus: true },
        })
      : [];

    const byLeader = new Map<string, Affiliate[]>();
    for (const a of affiliates) {
      if (!byLeader.has(a.leaderCedula)) byLeader.set(a.leaderCedula, []);
      byLeader.get(a.leaderCedula)!.push(a);
    }

    return {
      group: groupRef(coordinator.group),
      totals: { leaders: leaders.length, ...countAffiliates(affiliates) },
      leaders: leaders
        .map((l) => ({
          cedula: l.personCedula,
          name: fullName(l.person) || l.personCedula,
          phone: l.person?.phone ?? null,
          pedagogyStatus: l.pedagogyStatus,
          counts: countAffiliates(byLeader.get(l.personCedula) ?? []),
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    };
  }

  private async leaderSection(leader: Leader): Promise<NonNullable<PersonDetail['leader']>> {
    const affiliates = await this.affiliatesRepository.find({ where: { leaderCedula: leader.personCedula }, relations: ['person'] });

    return {
      coordinator: personRef(leader.coordinatorCedula, leader.coordinator?.person),
      group: groupRef(leader.coordinator?.group),
      pedagogyStatus: leader.pedagogyStatus,
      totals: countAffiliates(affiliates),
      affiliates: affiliates
        .map((a) => ({
          cedula: a.personCedula,
          name: fullName(a.person) || a.personCedula,
          phone: a.person?.phone ?? null,
          isSelf: a.personCedula === leader.personCedula,
          crossStatus: a.crossStatus,
          photoStatus: a.photoStatus,
          votingPlace: a.votingPlace,
          votingTable: a.votingTable,
        }))
        // Él mismo primero (su auto-registro), el resto por nombre.
        .sort((a, b) => Number(b.isSelf) - Number(a.isSelf) || a.name.localeCompare(b.name, 'es')),
    };
  }

  private async affiliateSection(affiliate: Affiliate): Promise<NonNullable<PersonDetail['affiliate']>> {
    const [total, lastCall] = await Promise.all([
      this.callsRepository.count({ where: { personCedula: affiliate.personCedula } }),
      this.callsRepository.findOne({ where: { personCedula: affiliate.personCedula }, relations: ['caller'], order: { calledAt: 'DESC' } }),
    ]);

    return {
      leader: personRef(affiliate.leaderCedula, affiliate.leader?.person),
      coordinator: personRef(affiliate.leader?.coordinatorCedula, affiliate.leader?.coordinator?.person),
      group: groupRef(affiliate.leader?.coordinator?.group),
      isSelf: affiliate.leaderCedula === affiliate.personCedula,
      crossStatus: affiliate.crossStatus,
      votingDepartment: affiliate.votingDepartment,
      votingMunicipality: affiliate.votingMunicipality,
      votingZone: affiliate.votingZone,
      votingLocality: affiliate.votingLocality,
      votingPlace: affiliate.votingPlace,
      votingAddress: affiliate.votingAddress,
      votingTable: affiliate.votingTable,
      photoStatus: affiliate.photoStatus,
      registeredAt: affiliate.registeredAt,
      pedagogyFlagReason: affiliate.pedagogyFlagReason,
      calls: {
        total,
        last: lastCall ? { result: lastCall.result, calledAt: lastCall.calledAt, callerName: fullName(lastCall.caller) } : null,
      },
    };
  }
}
