import { BadRequestException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { TransportCarRequest, TransportCoordinatorCars, TransportDelivery, TransportPointPlan, TransportTrustedCar } from './transport.entities.js';
import { TransportPlanService } from './transport-plan.service.js';
import { TransportPointsService } from './transport-points.service.js';
import { TransportEventsService, TransportEvent } from './transport-events.service.js';
import { TransportPushService } from './transport-push.service.js';
import {
  QUIET_MINUTES,
  cleanClientId,
  cleanDateTime,
  cleanHowMany,
  cleanName,
  cleanNote,
  cleanPhone,
  colombiaDayStart,
  dayStart,
  isErr,
  isPractice,
  normalizePlate,
  plateLabel,
  plateTakenText,
  pointDayCounts,
  quietFor,
} from './transport.rules.js';
import { Leader } from '../leaders/leader.entity.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { deletePhoto, isTransportPhotoKey, photoThumbUrl, photoUploadTicket, photoViewUrl, thumbKeyOf, transportPhotoKey } from '../storage/photo-storage.js';
import { normText, numberedParams, wordsCondition } from '../people/person-search.js';
import { RateLimiter } from '../digitizers/digitizer-rate.js';

// Hallazgos n.º 153 y 159 (ver emit, limit y requestCars)
export const EMIT_GAP_MS = 2_000;
export const PUSH_GAP_MS = 2 * 60_000;
export const POINT_LIMITS = {
  photo: { max: 30, windowMs: 60_000, message: 'Van muchas fotos seguidas: espera un minuto y vuelve a intentar.' },
  request: {
    max: 5,
    windowMs: 10 * 60_000,
    message: 'Ya avisaron varias veces en estos minutos: el Admin ya lo sabe. Si es urgente, llámalo.',
  },
} as const;

// El día de elecciones (ver docs/adr/0002 a 0004). El encargado del punto (y
// quien esté con él, con el mismo usuario en otro celular) anota los carros que
// llegan y se los entrega a los líderes de los coordinadores del punto, con una
// foto; si le faltan, pide carros. El admin lo ve todo en vivo y responde.
// Antes del día de elecciones todo esto es de práctica (practice) y no cuenta.

export interface PointUser {
  userId: number;
  username: string;
  transportPointId?: number | null;
}

// «Corregir» una entrega: hasta 30 minutos después
const UNDO_MINUTES = 30;
// Un aviso resuelto se sigue viendo un rato en el panel del admin
const RESOLVED_SHOWN_HOURS = 3;
const PAGE = 30;

const bad = (value: unknown) => {
  if (isErr(value)) throw new BadRequestException(value.error);
};
const fullName = (p?: { firstName?: string | null; lastName?: string | null } | null) => (p?.firstName ? `${p.firstName} ${p.lastName ?? ''}`.trim() : '');

@Injectable()
export class TransportDayService {
  constructor(
    @InjectRepository(TransportPointPlan) private readonly plans: Repository<TransportPointPlan>,
    @InjectRepository(TransportCoordinatorCars) private readonly carsRepo: Repository<TransportCoordinatorCars>,
    @InjectRepository(TransportTrustedCar) private readonly trustedRepo: Repository<TransportTrustedCar>,
    @InjectRepository(TransportDelivery) private readonly deliveries: Repository<TransportDelivery>,
    @InjectRepository(TransportCarRequest) private readonly requests: Repository<TransportCarRequest>,
    @InjectRepository(Leader) private readonly leaders: Repository<Leader>,
    private readonly plan: TransportPlanService,
    private readonly points: TransportPointsService,
    private readonly events: TransportEventsService,
    private readonly tenancy: TenancyService,
    @Optional() private readonly push?: TransportPushService,
  ) {}

  // Hallazgo n.º 153: la cuenta de un punto podía mandar avisos sin tope (guardando la misma foto una y otra vez) y
  // dejar quieta o recalculando sin parar la pantalla «El día» del Admin y los Visores. Ahora los avisos de un mismo
  // punto se juntan: el primero sale enseguida y los que lleguen en los EMIT_GAP_MS siguientes, en uno solo al final.
  private readonly emitted = new Map<string, { at: number; kinds: Set<TransportEvent['kind']>; timer: NodeJS.Timeout | null }>();

  private emit(pointId: number | null, kind: TransportEvent['kind']) {
    const campaignId = this.tenancy.currentCampaignId();
    if (campaignId === undefined) return;
    const key = `${campaignId}:${pointId ?? 'todos'}`;
    const now = Date.now();
    const last = this.emitted.get(key);
    if (!last || (now - last.at >= EMIT_GAP_MS && !last.timer)) {
      this.emitted.set(key, { at: now, kinds: new Set(), timer: null });
      this.events.emit({ campaignId, pointId, kind });
      return;
    }
    last.kinds.add(kind);
    last.timer ??= setTimeout(
      () => {
        last.timer = null;
        last.at = Date.now();
        for (const k of last.kinds) this.events.emit({ campaignId, pointId, kind: k });
        last.kinds.clear();
      },
      Math.max(0, EMIT_GAP_MS - (now - last.at)),
    );
    last.timer.unref?.();
  }

  // Hallazgos n.º 153 y 159: lo que la cuenta de un punto puede hacer seguido (por campaña y punto)
  private readonly rate = new RateLimiter();
  private limit(pointId: number, kind: 'photo' | 'request') {
    const rule = POINT_LIMITS[kind];
    if (!this.rate.hit(`${this.tenancy.currentCampaignId() ?? 0}:${pointId}:${kind}`, rule).ok)
      throw new HttpException(rule.message, HttpStatus.TOO_MANY_REQUESTS);
  }
  // El aviso urgente al celular de los Admin: como mucho uno cada PUSH_GAP_MS por punto (el pedido igual queda)
  private readonly pushedAt = new Map<string, number>();

  // El punto de esta cuenta, y si hoy es práctica
  private async ctx(user: PointUser, now: Date) {
    const pointId = Number(user.transportPointId);
    const plan = Number.isInteger(pointId) && pointId > 0 ? await this.plans.findOneBy({ pointId }) : null;
    if (!plan || plan.userId !== user.userId) throw new ForbiddenException('Este usuario ya no tiene punto. Habla con el admin.');
    const settings = await this.plan.rawSettings();
    return { pointId, plan, settings, practice: isPractice(settings.electionDay, now) };
  }

  private async coordinatorsOf(pointId: number) {
    const rows = await this.carsRepo.find({ where: { pointId }, order: { id: 'ASC' } });
    const names = await this.namesOf(rows.map((r) => r.coordinatorCedula));
    return rows.map((r) => ({ cedula: r.coordinatorCedula, name: names.get(r.coordinatorCedula) ?? r.coordinatorCedula, cars: r.cars }));
  }

  private async namesOf(cedulas: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(cedulas.filter(Boolean))];
    if (unique.length === 0) return new Map();
    const rows: Array<{ cedula: string; firstName: string; lastName: string }> = await this.leaders.query(
      `SELECT cedula, "firstName", "lastName" FROM persons WHERE cedula = ANY($1)`,
      [unique],
    );
    return new Map(rows.map((r) => [r.cedula, fullName(r) || r.cedula]));
  }

  private async deliveredBy(pointId: number, practice: boolean): Promise<Map<string, number>> {
    const rows: Array<{ cedula: string; count: number }> = await this.deliveries.query(
      `SELECT "coordinatorCedula" AS cedula, count(*)::int AS count FROM transport_deliveries
        WHERE "pointId" = $1 AND practice = $2 AND "deliveredAt" IS NOT NULL AND "coordinatorCedula" IS NOT NULL GROUP BY 1`,
      [pointId, practice],
    );
    return new Map(rows.map((r) => [r.cedula, r.count]));
  }

  // Los carros que esperan líder en un punto. El mismo carro puede llegar a varios puntos; cuando se
  // entrega en uno, sale solo de los demás (punto 82): no se muestra si su placa ya se entregó hoy.
  private waitingAt(pointId: number, practice: boolean, now: Date, take: number) {
    return this.deliveries
      .createQueryBuilder('d')
      .where('d.pointId = :pointId AND d.practice = :practice AND d.deliveredAt IS NULL', { pointId, practice })
      .andWhere(
        `NOT EXISTS (SELECT 1 FROM transport_deliveries o WHERE o.plate = d.plate AND o.practice = d.practice
           AND o."deliveredAt" IS NOT NULL AND o."deliveredAt" >= :since AND o.id <> d.id)`,
        { since: colombiaDayStart(now) },
      )
      .orderBy('d.arrivedAt', 'ASC')
      .take(take)
      .getMany();
  }

  // ¿Esta placa ya salió hoy con un líder, en cualquier punto? (una placa, un solo líder en el día; punto 82)
  private async plateTaken(plate: string, practice: boolean, pointId: number, now: Date, exceptId?: number): Promise<string | null> {
    const q = this.deliveries
      .createQueryBuilder('d')
      .where('d.plate = :plate AND d.practice = :practice AND d.deliveredAt IS NOT NULL AND d.deliveredAt >= :since', {
        plate,
        practice,
        since: colombiaDayStart(now),
      });
    if (exceptId !== undefined) q.andWhere('d.id <> :exceptId', { exceptId });
    const taken = await q.orderBy('d.deliveredAt', 'ASC').getOne();
    if (!taken) return null;
    const pointName = taken.pointId === pointId ? '' : ((await this.points.byIds([taken.pointId])).get(taken.pointId)?.name ?? 'otro punto');
    return plateTakenText({ plate, leaderName: taken.leaderName, deliveredAt: new Date(taken.deliveredAt!), pointName, here: taken.pointId === pointId });
  }

  private async deliveryView(d: TransportDelivery, coordinatorNames?: Map<string, string>) {
    return {
      id: d.id,
      clientId: d.clientId,
      deliverClientId: d.deliverClientId,
      plate: d.plate,
      plateLabel: plateLabel(d.plate),
      trusted: !!d.trustedCarId,
      driverName: d.driverName,
      driverPhone: d.driverPhone,
      leaderCedula: d.leaderCedula,
      leaderName: d.leaderName,
      coordinatorCedula: d.coordinatorCedula,
      coordinatorName: d.coordinatorCedula ? (coordinatorNames?.get(d.coordinatorCedula) ?? null) : null,
      extra: d.extra,
      note: d.note,
      arrivedAt: d.arrivedAt,
      arrivedBy: d.arrivedBy,
      deliveredAt: d.deliveredAt,
      deliveredBy: d.deliveredBy,
      hasPhoto: !!d.photoPath,
      thumbUrl: d.photoPath ? await photoThumbUrl(d.photoPath, d.updatedAt).catch(() => null) : null,
    };
  }

  private requestView(r: TransportCarRequest | null, names?: Map<string, string>) {
    if (!r) return null;
    return {
      id: r.id,
      clientId: r.clientId,
      pointId: r.pointId,
      howMany: r.howMany,
      coordinatorCedula: r.coordinatorCedula,
      coordinatorName: r.coordinatorCedula ? (names?.get(r.coordinatorCedula) ?? null) : null,
      note: r.note,
      requestedBy: r.requestedBy,
      createdAt: r.createdAt,
      reply: r.reply,
      repliedAt: r.repliedAt,
      resolvedAt: r.resolvedAt,
      resolvedBy: r.resolvedBy,
    };
  }

  // ---- El encargado: su punto ----

  async state(user: PointUser, now = new Date()) {
    const { pointId, plan, settings, practice } = await this.ctx(user, now);
    const [point, coords, delivered, waiting, recent, request, people] = await Promise.all([
      this.points.one(pointId),
      this.coordinatorsOf(pointId),
      this.deliveredBy(pointId, practice),
      this.waitingAt(pointId, practice, now, 100),
      this.deliveries
        .createQueryBuilder('d')
        .where('d.pointId = :pointId AND d.practice = :practice AND d.deliveredAt IS NOT NULL', { pointId, practice })
        .orderBy('d.deliveredAt', 'DESC')
        .take(5)
        .getMany(),
      this.requests.findOne({ where: { pointId, practice, resolvedAt: IsNull() }, order: { createdAt: 'DESC' } }),
      this.deliveries.query(
        `SELECT name, max(at) AS at FROM (
           SELECT "arrivedBy" AS name, "arrivedAt" AS at FROM transport_deliveries WHERE "pointId" = $1 AND practice = $2
           UNION ALL SELECT "deliveredBy", "deliveredAt" FROM transport_deliveries WHERE "pointId" = $1 AND practice = $2 AND "deliveredBy" IS NOT NULL
         ) x GROUP BY name ORDER BY max(at) DESC LIMIT 20`,
        [pointId, practice],
      ) as Promise<Array<{ name: string; at: Date }>>,
    ]);
    const names = new Map(coords.map((c) => [c.cedula, c.name]));
    const need = coords.reduce((s, c) => s + c.cars, 0);
    const deliveredTotal = [...delivered.values()].reduce((s, n) => s + n, 0);
    const otherDelivered: Array<{ count: number }> = await this.deliveries.query(
      `SELECT count(*)::int AS count FROM transport_deliveries WHERE "pointId" = $1 AND practice = $2 AND "deliveredAt" IS NOT NULL AND ("coordinatorCedula" IS NULL OR NOT ("coordinatorCedula" = ANY($3)))`,
      [pointId, practice, coords.map((c) => c.cedula)],
    );
    return {
      point: { id: point.id, name: point.name, address: point.address, zone: point.zone, deadline: plan.deadline, managerName: plan.managerName, managerPhone: plan.managerPhone },
      settings: { electionDay: settings.electionDay, practice, dayStart: settings.electionDay ? dayStart(settings.electionDay) : null },
      counts: pointDayCounts(need, deliveredTotal + (otherDelivered[0]?.count ?? 0), waiting.length),
      coordinators: coords.map((c) => ({ ...c, delivered: delivered.get(c.cedula) ?? 0, remaining: Math.max(0, c.cars - (delivered.get(c.cedula) ?? 0)) })),
      waiting: await Promise.all(waiting.map((d) => this.deliveryView(d, names))),
      recent: await Promise.all(recent.map((d) => this.deliveryView(d, names))),
      request: this.requestView(request, names),
      people: people.map((p) => ({ name: p.name, at: p.at })),
      now,
    };
  }

  // Lo que el celular guarda para buscar sin señal: los líderes de los
  // coordinadores del punto y las placas recomendadas (para reconocerlas, con el
  // conductor y quién lo recomendó; sin la cédula del conductor, que en el punto
  // no hace falta)
  async offlineData(user: PointUser, now = new Date()) {
    const { pointId } = await this.ctx(user, now);
    const coords = await this.coordinatorsOf(pointId);
    const cedulas = coords.map((c) => c.cedula);
    const [leaders, trusted] = await Promise.all([
      cedulas.length
        ? (this.leaders.query(
            `SELECT l."personCedula" AS cedula, p."firstName", p."lastName", l."coordinatorCedula" AS coordinator
               FROM leaders l JOIN persons p ON p.cedula = l."personCedula"
              WHERE l."coordinatorCedula" = ANY($1) ORDER BY p."firstName", p."lastName"`,
            [cedulas],
          ) as Promise<Array<{ cedula: string; firstName: string; lastName: string; coordinator: string }>>)
        : [],
      this.trustedRepo.query(
        `SELECT DISTINCT ON (t.plate) t.plate, t."driverName", t."driverPhone", t."coordinatorCedula", p."firstName", p."lastName"
           FROM transport_trusted_cars t LEFT JOIN persons p ON p.cedula = t."coordinatorCedula"
          ORDER BY t.plate, t.id`,
      ) as Promise<Array<{ plate: string; driverName: string; driverPhone: string | null; coordinatorCedula: string | null; firstName: string | null; lastName: string | null }>>,
    ]);
    return {
      coordinators: coords,
      leaders: leaders.map((l) => [l.cedula, fullName(l), l.coordinator]),
      // [placa, conductor, celular, quién lo recomendó ('' = la campaña)]
      trusted: trusted.map((t) => [t.plate, t.driverName, t.driverPhone ?? '', t.coordinatorCedula ? fullName(t) || t.coordinatorCedula : '']),
      at: now,
    };
  }

  // Un líder de otro coordinador (que no tiene carros en este punto): solo con señal
  async searchOtherLeaders(user: PointUser, qInput: unknown, now = new Date()) {
    await this.ctx(user, now);
    const q = typeof qInput === 'string' ? qInput.trim() : '';
    if (q.length < 3) return { leaders: [] };
    // Palabra por palabra y sin tildes (ver person-search.ts)
    const params: string[] = [];
    const rows: Array<{ cedula: string; firstName: string; lastName: string; coordinator: string }> = await this.leaders.query(
      `SELECT l."personCedula" AS cedula, p."firstName", p."lastName", l."coordinatorCedula" AS coordinator
         FROM leaders l JOIN persons p ON p.cedula = l."personCedula"
        WHERE ${wordsCondition(normText('p."firstName"', 'p."lastName"', 'l."personCedula"'), q, numberedParams(params))}
        ORDER BY p."firstName", p."lastName" LIMIT 20`,
      params,
    );
    const names = await this.namesOf(rows.map((r) => r.coordinator));
    return { leaders: rows.map((r) => ({ cedula: r.cedula, name: fullName(r), coordinatorCedula: r.coordinator, coordinatorName: names.get(r.coordinator) ?? null })) };
  }

  // ¿Esta placa la conocemos? (recomendada, esperando aquí, o ya entregada hoy)
  async checkPlate(user: PointUser, plateInput: unknown, now = new Date()) {
    const { pointId, practice } = await this.ctx(user, now);
    const plate = normalizePlate(plateInput);
    bad(plate);
    const p = plate as string;
    const [trusted, waiting, delivered] = await Promise.all([
      this.trustedRepo.findOne({ where: { plate: p }, order: { id: 'ASC' } }),
      this.deliveries.findOne({ where: { pointId, plate: p, practice, deliveredAt: IsNull() } }),
      // Solo las de hoy: una placa es para un solo líder en el día (punto 82)
      this.deliveries
        .createQueryBuilder('d')
        .where('d.plate = :p AND d.practice = :practice AND d.deliveredAt IS NOT NULL AND d.deliveredAt >= :since', { p, practice, since: colombiaDayStart(now) })
        .orderBy('d.deliveredAt', 'DESC')
        .take(3)
        .getMany(),
    ]);
    return {
      plate: p,
      plateLabel: plateLabel(p),
      trusted: trusted
        ? {
            driverName: trusted.driverName,
            driverPhone: trusted.driverPhone,
            recommendedBy: trusted.coordinatorCedula ? ((await this.namesOf([trusted.coordinatorCedula])).get(trusted.coordinatorCedula) ?? trusted.coordinatorCedula) : null,
          }
        : null,
      waiting: waiting ? { clientId: waiting.clientId, arrivedAt: waiting.arrivedAt } : null,
      delivered: await Promise.all(
        delivered.map(async (d) => ({
          leaderName: d.leaderName,
          deliveredAt: d.deliveredAt,
          here: d.pointId === pointId,
          pointName: d.pointId === pointId ? null : ((await this.points.byIds([d.pointId])).get(d.pointId)?.name ?? null),
        })),
      ),
    };
  }

  private whenDone(input: unknown, now: Date): Date {
    const at = cleanDateTime(input);
    if (isErr(at) || !at) return now;
    // Lo hecho sin señal trae su hora; nunca del futuro ni de hace más de 2 días
    if (at.getTime() > now.getTime() + 60_000 || at.getTime() < now.getTime() - 2 * 24 * 3600 * 1000) return now;
    // Ni de antes de hoy: con la hora del celular de ayer, la entrega contaba en los totales pero no bloqueaba la placa
    // («una placa, un solo líder en el día» mira desde las 12 de la noche; hallazgo n.º 92)
    const today = colombiaDayStart(now);
    return at.getTime() < today.getTime() ? today : at;
  }

  private async findByClientId(pointId: number, clientId: string) {
    return this.deliveries
      .createQueryBuilder('d')
      .where('d.pointId = :pointId AND (d.clientId = :clientId OR d.deliverClientId = :clientId)', { pointId, clientId })
      .getOne();
  }

  // Anotar un carro: con líder (entregado) o sin líder (esperando). Si la placa
  // ya esperaba en el punto, se entrega ese mismo. Si el coordinador ya completó
  // sus carros, o el líder es de otro coordinador, primero pregunta (confirm).
  async record(user: PointUser, input: Record<string, unknown>, now = new Date()) {
    const { pointId, practice } = await this.ctx(user, now);
    const clientId = cleanClientId(input.clientId);
    bad(clientId);
    const cid = clientId as string;
    const already = await this.findByClientId(pointId, cid);
    if (already) return { saved: true, delivery: await this.deliveryView(already) };

    const by = cleanName(input.by, 'quién lo anota', { max: 60 });
    bad(by);
    const at = this.whenDone(input.at, now);
    const plate = normalizePlate(input.plate);
    bad(plate);
    const note = cleanNote(input.note);
    bad(note);
    const driverName = cleanName(input.driverName, 'el conductor', { required: false, max: 60 });
    bad(driverName);
    const driverPhone = cleanPhone(input.driverPhone);
    bad(driverPhone);

    // El líder: de EVE (cédula) o, si no lo encuentran, su nombre y su coordinador
    const coords = await this.coordinatorsOf(pointId);
    let leader: { cedula: string | null; name: string; coordinatorCedula: string } | null = null;
    const leaderCedula = typeof input.leaderCedula === 'string' ? input.leaderCedula.trim() : '';
    if (leaderCedula) {
      const row = await this.leaders.findOne({ where: { personCedula: leaderCedula }, relations: ['person'] });
      if (!row) throw new BadRequestException('Ese líder no está en la campaña');
      leader = { cedula: row.personCedula, name: fullName(row.person) || row.personCedula, coordinatorCedula: row.coordinatorCedula };
    } else if (input.leaderName !== undefined && input.leaderName !== null && input.leaderName !== '') {
      const name = cleanName(input.leaderName, 'el nombre del líder', { max: 60 });
      bad(name);
      const coordinatorCedula = typeof input.coordinatorCedula === 'string' ? input.coordinatorCedula.trim() : '';
      if (!coords.some((c) => c.cedula === coordinatorCedula)) throw new BadRequestException('Escoge de qué coordinador es el líder');
      leader = { cedula: null, name: (name as string).toUpperCase(), coordinatorCedula };
    }

    // Un carro que ya esperaba aquí con esa placa: se le entrega ese
    const waitingClientId = typeof input.waitingClientId === 'string' ? input.waitingClientId : '';
    const waiting = leader
      ? waitingClientId
        ? await this.deliveries.findOne({ where: { pointId, clientId: waitingClientId } })
        : await this.deliveries.findOne({ where: { pointId, plate: plate as string, practice, deliveredAt: IsNull() }, order: { arrivedAt: 'ASC' } })
      : null;
    // El carro que esperaba es de esta placa y de este modo (práctica o de verdad): si no, la regla de la placa se
    // revisaba con la placa equivocada y la misma placa salía dos veces en el día (hallazgo n.º 93)
    if (waiting && (waiting.plate !== plate || waiting.practice !== practice))
      throw new BadRequestException('Ese carro llegó con otra placa: escoge el de esa placa o escríbela de nuevo');
    if (waiting?.deliveredAt && leader) {
      if (waiting.leaderCedula === leader.cedula && waiting.leaderName === leader.name) return { saved: true, delivery: await this.deliveryView(waiting) };
      throw new BadRequestException(`Ese carro ya se entregó a ${waiting.leaderName ?? 'otro líder'}`);
    }
    const trusted = await this.trustedRepo.findOne({ where: { plate: plate as string }, order: { id: 'ASC' } });
    if (leader) {
      // Una placa, un solo líder en el día, en todos los puntos (punto 82)
      const taken = await this.plateTaken(plate as string, practice, pointId, now, waiting?.id);
      if (taken) throw new BadRequestException(taken);
      // Para entregar, el conductor y su celular siempre (los de la llegada o los de la lista de recomendados sirven)
      if (!((driverName as string | null) ?? waiting?.driverName ?? trusted?.driverName)) {
        throw new BadRequestException('Escribe el nombre del conductor para entregar el carro');
      }
      if (!((driverPhone as string | null) ?? waiting?.driverPhone ?? trusted?.driverPhone)) {
        throw new BadRequestException('Escribe el celular del conductor para entregar el carro');
      }
    }

    let extra = false;
    if (leader) {
      const mine = coords.find((c) => c.cedula === leader.coordinatorCedula);
      const confirm = input.confirm === true;
      if (!mine) {
        const names = await this.namesOf([leader.coordinatorCedula]);
        if (!confirm) return { needsConfirm: 'otherPoint', coordinatorName: names.get(leader.coordinatorCedula) ?? null };
        extra = true;
      } else {
        const done = (await this.deliveredBy(pointId, practice)).get(mine.cedula) ?? 0;
        if (done >= mine.cars) {
          if (!confirm) return { needsConfirm: 'full', coordinatorName: mine.name, cars: mine.cars };
          extra = true;
        }
      }
    }

    if (waiting && leader) {
      Object.assign(waiting, {
        deliverClientId: cid,
        leaderCedula: leader.cedula,
        leaderName: leader.name,
        coordinatorCedula: leader.coordinatorCedula,
        extra,
        note: (note as string | null) ?? waiting.note,
        deliveredAt: at,
        deliveredBy: by as string,
        driverName: (driverName as string | null)?.toUpperCase() ?? waiting.driverName ?? trusted?.driverName ?? null,
        driverPhone: (driverPhone as string | null) ?? waiting.driverPhone ?? trusted?.driverPhone ?? null,
      });
      const saved = await this.deliveries.save(waiting);
      this.emit(pointId, 'delivery');
      return { saved: true, delivery: await this.deliveryView(saved) };
    }

    const saved = await this.deliveries.save(
      this.deliveries.create({
        clientId: cid,
        pointId,
        plate: plate as string,
        trustedCarId: trusted?.id ?? null,
        driverName: (driverName as string | null)?.toUpperCase() ?? trusted?.driverName ?? null,
        driverPhone: (driverPhone as string | null) ?? trusted?.driverPhone ?? null,
        leaderCedula: leader?.cedula ?? null,
        leaderName: leader?.name ?? null,
        coordinatorCedula: leader?.coordinatorCedula ?? null,
        extra,
        note: note as string | null,
        arrivedAt: at,
        arrivedBy: by as string,
        deliveredAt: leader ? at : null,
        deliveredBy: leader ? (by as string) : null,
        practice,
      }),
    );
    this.emit(pointId, 'delivery');
    return { saved: true, delivery: await this.deliveryView(saved) };
  }

  // «Corregir»: hasta 30 minutos después. Un carro que esperaba vuelve a esperar;
  // uno anotado de una vez se borra (con su foto).
  async undo(user: PointUser, clientIdInput: string, now = new Date()) {
    const { pointId } = await this.ctx(user, now);
    const d = await this.findByClientId(pointId, clientIdInput);
    if (!d) return { removed: true };
    const when = d.deliverClientId === clientIdInput ? d.deliveredAt : d.arrivedAt;
    if (when && now.getTime() - new Date(when).getTime() > UNDO_MINUTES * 60_000) {
      throw new BadRequestException(`Solo se corrige en los primeros ${UNDO_MINUTES} minutos. Habla con el admin.`);
    }
    if (d.deliverClientId === clientIdInput) {
      Object.assign(d, { deliverClientId: null, leaderCedula: null, leaderName: null, coordinatorCedula: null, extra: false, deliveredAt: null, deliveredBy: null });
      await this.deliveries.save(d);
    } else {
      await this.deliveries.delete({ id: d.id });
      if (d.photoPath) await Promise.all([deletePhoto(d.photoPath), deletePhoto(thumbKeyOf(d.photoPath))]).catch(() => undefined);
    }
    this.emit(pointId, 'delivery');
    return { removed: true };
  }

  // ---- La foto (una, normalmente del carro) ----

  async photoTicket(user: PointUser, clientIdInput: string, now = new Date()) {
    const { pointId } = await this.ctx(user, now);
    const clientId = cleanClientId(clientIdInput);
    bad(clientId);
    const d = await this.findByClientId(pointId, clientId as string);
    if (!d) throw new NotFoundException('Ese carro no está anotado');
    return photoUploadTicket(transportPhotoKey(pointId, clientId as string));
  }

  async savePhoto(user: PointUser, clientIdInput: string, photoPath: unknown, now = new Date()) {
    const { pointId } = await this.ctx(user, now);
    const clientId = cleanClientId(clientIdInput);
    bad(clientId);
    if (!isTransportPhotoKey(photoPath, pointId, clientId as string)) throw new BadRequestException('Foto inválida');
    this.limit(pointId, 'photo');
    const d = await this.findByClientId(pointId, clientId as string);
    if (!d) throw new NotFoundException('Ese carro no está anotado');
    const before = d.photoPath;
    d.photoPath = photoPath;
    await this.deliveries.save(d);
    if (before && before !== photoPath) await Promise.all([deletePhoto(before), deletePhoto(thumbKeyOf(before))]).catch(() => undefined);
    this.emit(pointId, 'delivery');
    return { saved: true };
  }

  // ---- «Necesito más carros» y «Ya se solucionó» ----

  async requestCars(user: PointUser, input: Record<string, unknown>, now = new Date()) {
    const { pointId, practice } = await this.ctx(user, now);
    const clientId = cleanClientId(input.clientId);
    bad(clientId);
    const same = await this.requests.findOneBy({ clientId: clientId as string });
    if (same) return { saved: true, request: this.requestView(same) };
    this.limit(pointId, 'request');
    const by = cleanName(input.by, 'quién lo pide', { max: 60 });
    bad(by);
    const howMany = cleanHowMany(input.howMany);
    bad(howMany);
    const note = cleanNote(input.note);
    bad(note);
    const coordinatorCedula = typeof input.coordinatorCedula === 'string' && input.coordinatorCedula ? input.coordinatorCedula : null;
    if (coordinatorCedula && !(await this.carsRepo.findOneBy({ pointId, coordinatorCedula }))) throw new BadRequestException('Ese coordinador no tiene carros en este punto');
    // «Avisar otra vez»: el pedido de antes queda cerrado y sale el nuevo
    await this.requests
      .createQueryBuilder()
      .update()
      .set({ resolvedAt: now, resolvedBy: 'Avisó otra vez' })
      .where('"pointId" = :pointId AND practice = :practice AND "resolvedAt" IS NULL', { pointId, practice })
      .execute();
    const saved = await this.requests.save(
      this.requests.create({ clientId: clientId as string, pointId, howMany: howMany as number | null, coordinatorCedula, note: note as string | null, requestedBy: by as string, practice }),
    );
    this.emit(pointId, 'request');
    const pushKey = `${this.tenancy.currentCampaignId() ?? 0}:${pointId}`;
    if (Date.now() - (this.pushedAt.get(pushKey) ?? 0) < PUSH_GAP_MS) return { saved: true, request: this.requestView(saved) };
    this.pushedAt.set(pushKey, Date.now());
    const point = await this.points.one(pointId);
    await this.push?.notifyAdmins({
      title: `${point.name} pide ${typeof howMany === 'number' ? `${howMany} carros` : 'carros'}`,
      body: (note as string | null) ?? `Lo pidió ${by as string}`,
      tag: `transporte-punto-${pointId}`,
    });
    return { saved: true, request: this.requestView(saved) };
  }

  async resolve(user: PointUser, requestId: number, byInput: unknown, now = new Date()) {
    const { pointId } = await this.ctx(user, now);
    const r = await this.requests.findOneBy({ id: requestId, pointId });
    if (!r) throw new NotFoundException('Ese aviso ya no está');
    if (!r.resolvedAt) {
      const by = cleanName(byInput, 'quién lo cierra', { max: 60 });
      bad(by);
      r.resolvedAt = now;
      r.resolvedBy = by as string;
      await this.requests.save(r);
      this.emit(pointId, 'resolved');
    }
    return { saved: true, request: this.requestView(r) };
  }

  // ---- El admin: el día en vivo ----

  async live(now = new Date()) {
    const settings = await this.plan.rawSettings();
    const practice = isPractice(settings.electionDay, now);
    const [plans, carRows, counts, open, resolved] = await Promise.all([
      this.plans.find(),
      this.carsRepo.find(),
      this.deliveries.query(
        `SELECT d."pointId", (count(*) FILTER (WHERE d."deliveredAt" IS NOT NULL))::int AS delivered,
                (count(*) FILTER (WHERE d."deliveredAt" IS NULL AND NOT EXISTS (
                   SELECT 1 FROM transport_deliveries o WHERE o.plate = d.plate AND o.practice = d.practice
                      AND o."deliveredAt" IS NOT NULL AND o."deliveredAt" >= $2 AND o.id <> d.id)))::int AS waiting,
                (count(*) FILTER (WHERE d.extra))::int AS extra,
                (count(*) FILTER (WHERE d."deliveredAt" IS NOT NULL AND d."photoPath" IS NULL))::int AS "noPhoto",
                max(d."deliveredAt") AS last
           FROM transport_deliveries d WHERE d.practice = $1 GROUP BY 1`,
        [practice, colombiaDayStart(now)],
      ) as Promise<Array<{ pointId: number; delivered: number; waiting: number; extra: number; noPhoto: number; last: Date | null }>>,
      this.requests.find({ where: { practice, resolvedAt: IsNull() }, order: { createdAt: 'DESC' } }),
      this.requests
        .createQueryBuilder('r')
        .where('r.practice = :practice AND r.resolvedAt IS NOT NULL AND r.resolvedAt > :since', { practice, since: new Date(now.getTime() - RESOLVED_SHOWN_HOURS * 3600_000) })
        .orderBy('r.resolvedAt', 'DESC')
        .take(10)
        .getMany(),
    ]);
    const info = await this.points.byIds(plans.map((p) => p.pointId));
    const byPoint = new Map(counts.map((c) => [c.pointId, c]));
    const openBy = new Map<number, TransportCarRequest>();
    for (const r of open) if (!openBy.has(r.pointId)) openBy.set(r.pointId, r);
    const names = await this.namesOf([...open, ...resolved].map((r) => r.coordinatorCedula ?? ''));
    const startsAt = settings.electionDay ? dayStart(settings.electionDay) : now;
    const watchQuiet = !practice && now.getTime() > startsAt.getTime() + QUIET_MINUTES * 60_000;

    const rows = plans.map((plan) => {
      const need = carRows.filter((r) => r.pointId === plan.pointId).reduce((s, r) => s + r.cars, 0);
      const c = byPoint.get(plan.pointId);
      const day = pointDayCounts(need, c?.delivered ?? 0, c?.waiting ?? 0);
      const quiet = quietFor(c?.last ? new Date(c.last) : null, startsAt, now);
      const request = openBy.get(plan.pointId) ?? null;
      const state: 'request' | 'quiet' | 'ok' | 'complete' = request ? 'request' : need > 0 && day.delivered >= need ? 'complete' : watchQuiet && day.missing > 0 && quiet >= QUIET_MINUTES ? 'quiet' : 'ok';
      return {
        pointId: plan.pointId,
        name: info.get(plan.pointId)?.name ?? 'Punto',
        zone: info.get(plan.pointId)?.zone ?? null,
        address: info.get(plan.pointId)?.address ?? null,
        managerName: plan.managerName,
        managerPhone: plan.managerPhone,
        ...day,
        extra: c?.extra ?? 0,
        noPhoto: c?.noPhoto ?? 0,
        lastDeliveryAt: c?.last ?? null,
        quietMinutes: quiet,
        state,
        request: this.requestView(request, names),
      };
    });
    const order = { request: 0, quiet: 1, ok: 2, complete: 3 } as const;
    rows.sort((a, b) => order[a.state] - order[b.state] || a.delivered / Math.max(1, a.need) - b.delivered / Math.max(1, b.need) || a.name.localeCompare(b.name));
    const totals = rows.reduce((t, r) => ({ need: t.need + r.need, delivered: t.delivered + r.delivered, waiting: t.waiting + r.waiting, missing: t.missing + r.missing }), {
      need: 0,
      delivered: 0,
      waiting: 0,
      missing: 0,
    });
    return {
      settings: { electionDay: settings.electionDay, practice },
      totals,
      points: rows,
      resolved: resolved.map((r) => ({ ...this.requestView(r, names)!, pointName: info.get(r.pointId)?.name ?? 'Punto' })),
      now,
    };
  }

  async livePoint(pointId: number, now = new Date()) {
    const plan = await this.plans.findOneBy({ pointId });
    if (!plan) throw new NotFoundException('La campaña no usa ese punto');
    const settings = await this.plan.rawSettings();
    const practice = isPractice(settings.electionDay, now);
    const [coords, delivered, waiting, people, request] = await Promise.all([
      this.coordinatorsOf(pointId),
      this.deliveredBy(pointId, practice),
      this.waitingAt(pointId, practice, now, 50),
      this.deliveries.query(
        `SELECT name FROM (SELECT "arrivedBy" AS name FROM transport_deliveries WHERE "pointId" = $1 AND practice = $2
           UNION SELECT "deliveredBy" FROM transport_deliveries WHERE "pointId" = $1 AND practice = $2 AND "deliveredBy" IS NOT NULL) x ORDER BY name LIMIT 20`,
        [pointId, practice],
      ) as Promise<Array<{ name: string }>>,
      this.requests.findOne({ where: { pointId, practice, resolvedAt: IsNull() }, order: { createdAt: 'DESC' } }),
    ]);
    const names = new Map(coords.map((c) => [c.cedula, c.name]));
    return {
      point: { ...(await this.points.one(pointId).then((p) => ({ id: p.id, name: p.name, address: p.address, zone: p.zone }))), deadline: plan.deadline, managerName: plan.managerName, managerPhone: plan.managerPhone },
      coordinators: coords.map((c) => ({ ...c, delivered: delivered.get(c.cedula) ?? 0 })),
      waiting: await Promise.all(waiting.map((d) => this.deliveryView(d, names))),
      people: people.map((p) => p.name),
      request: this.requestView(request, names),
      deliveries: await this.deliveriesPage(pointId, 0, now),
    };
  }

  async deliveriesPage(pointId: number, offsetInput: unknown, now = new Date()) {
    const settings = await this.plan.rawSettings();
    const practice = isPractice(settings.electionDay, now);
    const offset = Math.max(0, Number(offsetInput) || 0);
    const [rows, total] = await this.deliveries
      .createQueryBuilder('d')
      .where('d.pointId = :pointId AND d.practice = :practice AND d.deliveredAt IS NOT NULL', { pointId, practice })
      .orderBy('d.deliveredAt', 'DESC')
      .skip(offset)
      .take(PAGE)
      .getManyAndCount();
    const names = await this.namesOf(rows.map((r) => r.coordinatorCedula ?? ''));
    return {
      total,
      offset,
      pageSize: PAGE,
      rows: await Promise.all(
        rows.map(async (d) => ({ ...(await this.deliveryView(d, names)), photoUrl: d.photoPath ? await photoViewUrl(d.photoPath, d.updatedAt).catch(() => null) : null })),
      ),
    };
  }

  // El admin deshace una entrega, a cualquier hora (el punto solo la corrige en los primeros 30 minutos; punto 82):
  // el carro vuelve a «Esperando líder» en su punto, con su placa, su conductor y su foto, y la placa queda libre para
  // entregarla al líder que era. Con el motivo, para el Historial.
  async adminUndo(deliveryId: number, reasonInput: unknown, by: string) {
    const d = await this.deliveries.findOneBy({ id: deliveryId });
    if (!d) throw new NotFoundException('Esa entrega ya no está');
    if (!d.deliveredAt) throw new BadRequestException('Ese carro todavía no se ha entregado');
    const reason = cleanNote(reasonInput, 200);
    bad(reason);
    if (!reason || (reason as string).length < 3) throw new BadRequestException('Escribe por qué se deshace la entrega');
    const before = { plate: d.plate, leaderName: d.leaderName, pointId: d.pointId };
    Object.assign(d, { deliverClientId: null, leaderCedula: null, leaderName: null, coordinatorCedula: null, extra: false, deliveredAt: null, deliveredBy: null });
    await this.deliveries.save(d);
    this.emit(d.pointId, 'delivery');
    const pointName = (await this.points.byIds([before.pointId])).get(before.pointId)?.name ?? 'Punto';
    return { undone: true, plate: before.plate, plateLabel: plateLabel(before.plate), leaderName: before.leaderName, pointName, reason, by };
  }

  async reply(requestId: number, textInput: unknown, by: string) {
    const r = await this.requests.findOneBy({ id: requestId });
    if (!r) throw new NotFoundException('Ese aviso ya no está');
    const text = cleanNote(textInput, 200);
    bad(text);
    if (!text) throw new BadRequestException('Escribe la respuesta');
    r.reply = text as string;
    r.repliedAt = new Date();
    r.repliedBy = by;
    await this.requests.save(r);
    this.emit(r.pointId, 'reply');
    await this.push?.notifyPoint(r.pointId, { title: 'El admin respondió', body: text as string, tag: `transporte-respuesta-${r.id}` });
    return { saved: true, request: this.requestView(r) };
  }
}
