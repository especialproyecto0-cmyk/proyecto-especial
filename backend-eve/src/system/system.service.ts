import { AffiliateRemovalsService, cleanReason } from '../affiliates/affiliate-removals.service.js';
import type { RemovalReason } from '../affiliates/affiliate-removal.entity.js';
import { Injectable, BadRequestException, ForbiddenException, Optional } from '@nestjs/common';
import { tenantStorage } from '../tenancy/tenant-context.js';
import { CLIENT_MODE_DENIED, CLIENT_MODE_SETTINGS, clientMode } from '../tenancy/client-mode.js';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { AffiliateClaimAttempt } from '../affiliates/affiliate-claim-attempt.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { Group } from '../groups/group.entity.js';
import { Person } from '../people/person.entity.js';
import { SystemSetting } from './system-setting.entity.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { sumInParts } from '../shared/in-parts.js';
import { deletePhoto, isRegistryPhotoKey } from '../storage/photo-storage.js';
import { LEGACY_SECURITY_CODE, type CampaignType } from '../tenancy/campaign.entity.js';
import { cleanAlertFrom, DEFAULT_ALERT_FROM } from '../sensitive-log/sensitive-rules.js';
import { SecurityCodeService } from '../tenancy/security-code.service.js';

export interface SettingsPatch {
  hideNotFoundFromLeaders?: unknown;
  leadersOnlyNameAndCedula?: unknown;
  requireLocation?: unknown;
  leadersMunicipality?: unknown;
  pedagogosSeeHistory?: unknown;
  bigDownloadAlert?: unknown;
}

export interface SystemSettingsResponse {
  hideNotFoundFromLeaders: boolean;
  // Los Líderes solo ven nombre y cédula de sus afiliados (ver SystemSetting)
  leadersOnlyNameAndCedula: boolean;
  // Municipio (según el censo) al que se limita lo que ven los Líderes; null = todos
  leadersMunicipality: string | null;
  requireLocation: boolean;
  // El Pedagogo de Líderes ve el historial de visitas de cada líder (ver SystemSetting)
  pedagogosSeeHistory: boolean;
  // El aviso de descargas grandes: de más de cuántas personas (0 = no avisar, ver SystemSetting)
  bigDownloadAlert: number;
  clientMode: boolean;
  // Tipo de la campaña de quien pregunta (decide su menú, ver campaign-features.ts).
  campaignType: CampaignType;
}

// Mismo código para todas las acciones de borrado (todo, un Coordinador, un
// Líder, listas de cédulas) — pedirlo solo en "wipe-all" dejaba los borrados
// puntuales sin esa segunda traba, aunque también son irreversibles. Es el
// código de la campaña de quien borra (lo pone el Super Admin).
function assertSecurityCode(specialCode: string, expected: string): void {
  if (specialCode !== expected) {
    // BadRequestException (no Error) para que el mensaje de verdad le llegue
    // al frontend — un Error normal, Nest lo esconde como "Internal server error".
    throw new BadRequestException('Código de seguridad incorrecto');
  }
}

@Injectable()
export class SystemService {
  constructor(
    @InjectRepository(Affiliate) private readonly affiliatesRepository: Repository<Affiliate>,
    @InjectRepository(AffiliateClaimAttempt) private readonly claimAttemptsRepository: Repository<AffiliateClaimAttempt>,
    @InjectRepository(Leader) private readonly leadersRepository: Repository<Leader>,
    @InjectRepository(Coordinator) private readonly coordinatorsRepository: Repository<Coordinator>,
    @InjectRepository(Group) private readonly groupsRepository: Repository<Group>,
    @InjectRepository(Person) private readonly peopleRepository: Repository<Person>,
    @InjectRepository(SystemSetting) private readonly settingsRepository: Repository<SystemSetting>,
    @Optional() private readonly tenancy?: TenancyService,
    // El rastro de los afiliados eliminados (ver affiliate-removals.service.ts)
    @Optional() private readonly removals?: AffiliateRemovalsService,
    // Un solo contador de intentos del código para todos los borrados (hallazgo n.º 15)
    @Optional() private readonly securityCodes?: SecurityCodeService,
  ) { }

  // El motivo opcional (de la lista de motivos) y quién borra, para el rastro de eliminados
  removalReason(reason: unknown, note: unknown) {
    return cleanReason(reason, note);
  }

  removalBy(user: { username?: string; personCedula?: string | null; impersonatedBy?: string | null } | undefined): Promise<string> {
    return this.removals?.whoName(user) ?? Promise.resolve(user?.username ?? 'Admin');
  }

  private securityCode(): string {
    return this.tenancy?.currentSecurityCode() ?? LEGACY_SECURITY_CODE;
  }

  // El código de seguridad, con el contador de intentos (5 malos: 15 minutos de espera)
  private async assertCode(specialCode: unknown): Promise<void> {
    if (this.securityCodes) return this.securityCodes.assert(specialCode);
    assertSecurityCode(typeof specialCode === 'string' ? specialCode : '', this.securityCode());
  }

  // Borra TODA la jerarquía (Grupos, Coordinadores, Líderes, Afiliados), el
  // historial de cruces de afiliados, y las Personas que no tengan credencial.
  // Los Usuarios (credenciales) NUNCA se tocan — la gente sigue pudiendo iniciar
  // sesión, aunque no vea datos hasta que se recargue todo de nuevo. Las notas
  // de Pedagogía de Líderes (y sus fotos), y las asignaciones Pedagogo-Coordinador,
  // TAMPOCO se tocan — sobreviven y se reconectan solas por cédula cuando se
  // vuelve a subir el Excel.
  async wipeAll(specialCode: string) {
    await this.assertCode(specialCode);

    // Orden importante: primero lo que depende de otras tablas, al final lo más "base"
    const affiliatesCount = await this.affiliatesRepository.count();
    const leadersCount = await this.leadersRepository.count();
    const coordinatorsCount = await this.coordinatorsRepository.count();
    const groupsCount = await this.groupsRepository.count();
    const claimAttemptsCount = await this.claimAttemptsRepository.count();

    // Usamos DELETE (no TRUNCATE / .clear()) porque en Postgres, TRUNCATE exige
    // que TODAS las tablas relacionadas se vacíen juntas en la misma instrucción,
    // aunque ya estén vacías — DELETE sí respeta el orden fila por fila, tabla por tabla.
    //
    // Las notas de Pedagogía de Líderes (y sus fotos), y las asignaciones
    // Pedagogo-Coordinador, NO se tocan acá a propósito — sobreviven a
    // "Borrar TODO" (van sueltas, sin llave foránea, ver pedagogy-note.entity.ts
    // y pedagogy-assignment.entity.ts) y se reconectan solas si se vuelve a
    // subir el Excel con la misma cédula. Para borrarlas de verdad existen
    // acciones aparte en Configuración.
    await this.affiliatesRepository.createQueryBuilder().delete().from(Affiliate).execute();
    await this.leadersRepository.createQueryBuilder().delete().from(Leader).execute();
    await this.coordinatorsRepository.createQueryBuilder().delete().from(Coordinator).execute();
    await this.groupsRepository.createQueryBuilder().delete().from(Group).execute();

    // affiliate_claim_attempts es de solo inserción — nunca se limpia sola, así
    // que sin este borrado una carga de prueba nueva se mezcla con el rastro de
    // pruebas anteriores en el reporte de Cruces (se confirmó con Jorge: 675
    // "cruces" acumulados de varias cargas, cuando la carga actual solo tenía
    // unas pocas decenas — hacía la comparación contra Elector inservible).
    await this.claimAttemptsRepository.createQueryBuilder().delete().from(AffiliateClaimAttempt).execute();

    // El rastro de los afiliados eliminados también: si se borra la base y se
    // sube otra vez, no hay nada que avisar (ver ADR 0008)
    const removalsCount = (await this.removals?.clearAll()) ?? 0;

    // Personas: se borran TODAS menos las que tienen una credencial de acceso
    // (users.personCedula) — un Usuario apunta a su Persona con llave foránea,
    // así que borrar esa fila rompería el login; además esas personas SÍ deben
    // seguir existiendo para poder mostrar su nombre.
    //
    // TAMBIÉN hay que excluir a cualquier Persona que las tablas de historial
    // "que sobrevive" (notas de Pedagogía, asignaciones Pedagogo-Coordinador,
    // decisiones de Revisión de Fotos, las de Pedagogía de Afiliados, y las
    // marcas "para eliminar" de Pedagogía de Afiliados) sigan
    // referenciando como "quién lo hizo" — esas SÍ tienen llave foránea real a
    // persons (a propósito, para que ese dato quede permanente), así que borrar
    // esa Persona reventaría con una violación de llave foránea si su Usuario ya
    // no existe (ej. se le quitó el acceso a un Pedagogo, pero sus notas y
    // asignaciones de antes se conservan). Bug real reportado por Jorge.
    //
    // Y a quien YA se geocodificó (Transporte/Pedagogía) — pedido explícito
    // de Jorge: cada geocodificación cuesta dinero real (API de Google Maps),
    // así que esa Persona sobrevive a "Borrar TODO" con sus coordenadas
    // intactas, y si se vuelve a subir la misma cédula con la MISMA
    // dirección, el upsert de la carga masiva se reconecta solo (no toca
    // lat/lng/geocodedAt/geocodedAddress) — no hace falta volver a pagar por
    // consultarla. Si la dirección sí cambió, el chequeo de
    // NEEDS_GEOCODING_SQL ya la vuelve a tomar en el próximo "Calcular".
    const personsCountBefore = await this.peopleRepository.count();
    await this.peopleRepository
      .createQueryBuilder()
      .delete()
      .from(Person)
      .where(`cedula NOT IN (SELECT "personCedula" FROM users)`)
      // Las cuentas de staff eliminadas (punto 49): su persona sigue para poder recuperarlas
      .andWhere(`cedula NOT IN (SELECT "personCedula" FROM removed_users)`)
      .andWhere(`cedula NOT IN (SELECT "reviewedByCedula" FROM pedagogy_notes)`)
      .andWhere(`cedula NOT IN (SELECT "pedagogoCedula" FROM pedagogy_assignments)`)
      .andWhere(`cedula NOT IN (SELECT "reviewedByCedula" FROM affiliate_photo_reviews)`)
      .andWhere(`cedula NOT IN (SELECT "pedagogoCedula" FROM affiliate_pedagogy_assignments)`)
      .andWhere(`cedula NOT IN (SELECT "pedagogoCedula" FROM affiliate_pedagogy_photos)`)
      .andWhere(`cedula NOT IN (SELECT "flaggedByCedula" FROM affiliate_pedagogy_flags)`)
      // El historial de llamadas también sobrevive (ver call-log.entity.ts):
      // sin esto, con llamadas registradas "Borrar TODO" fallaba a la mitad.
      .andWhere(`cedula NOT IN (SELECT "personCedula" FROM call_logs)`)
      .andWhere(`cedula NOT IN (SELECT "callerCedula" FROM call_logs)`)
      .andWhere(`"geocodedAt" IS NULL`)
      // Y a quien tiene foto de la persona: si se vuelve a subir la misma
      // cédula, la foto sigue ahí (ver person-photo.service.ts)
      .andWhere(`"photoPath" IS NULL`)
      .execute();
    const personsCountAfter = await this.peopleRepository.count();

    return {
      deleted: {
        affiliates: affiliatesCount,
        leaders: leadersCount,
        coordinators: coordinatorsCount,
        groups: groupsCount,
        claimAttempts: claimAttemptsCount,
        removals: removalsCount,
        persons: personsCountBefore - personsCountAfter,
      },
    };
  }

  // Borra un Coordinador puntual, en cascada: sus Líderes, y los Afiliados de esos Líderes.
  // Tampoco toca Personas ni Usuarios — si quieres quitarle también el acceso, usa el panel de Credenciales.
  async wipeCoordinator(coordinatorCedula: string, specialCode: string) {
    await this.assertCode(specialCode);

    const leaderCedulas = await this.leaderCedulasOf(coordinatorCedula);

    // Todos sus afiliados de una vez (antes, un borrado por cada líder, en fila)
    const affiliatesResult = leaderCedulas.length > 0 ? await this.affiliatesRepository.delete({ leaderCedula: In(leaderCedulas) }) : null;
    const affiliatesDeleted = affiliatesResult?.affected || 0;
    // Las asignaciones Pedagogo-Coordinador de este coordinador (y las notas de
    // Pedagogía de sus líderes) NO se tocan — sobreviven a propósito (ver wipeAll).
    const leadersResult = await this.leadersRepository.delete({ coordinatorCedula });
    const coordinatorResult = await this.coordinatorsRepository.delete({ personCedula: coordinatorCedula });

    return {
      deleted: {
        affiliates: affiliatesDeleted,
        leaders: leadersResult.affected || 0,
        coordinators: coordinatorResult.affected || 0,
      },
    };
  }

  // Cuánto se borraría de un coordinador, para mostrarlo ANTES de confirmar
  async previewCoordinatorWipe(coordinatorCedula: string) {
    const leaderCedulas = await this.leaderCedulasOf(coordinatorCedula);
    const affiliatesCount = leaderCedulas.length > 0 ? await this.affiliatesRepository.count({ where: { leaderCedula: In(leaderCedulas) } }) : 0;
    return { leaders: leaderCedulas.length, affiliates: affiliatesCount };
  }

  private async leaderCedulasOf(coordinatorCedula: string): Promise<string[]> {
    const leaders = await this.leadersRepository.find({ select: ['personCedula'], where: { coordinatorCedula } });
    return leaders.map((l) => l.personCedula);
  }

  // Borra un Líder puntual y todos sus Afiliados — mismo patrón que
  // wipeCoordinator, un nivel más abajo. Tampoco toca Personas, Usuarios, ni
  // sus notas de Pedagogía (ver wipeAll).
  async wipeLeader(leaderCedula: string, specialCode: string) {
    await this.assertCode(specialCode);

    const affiliatesResult = await this.affiliatesRepository.delete({ leaderCedula });
    const leaderResult = await this.leadersRepository.delete({ personCedula: leaderCedula });

    return {
      deleted: {
        affiliates: affiliatesResult.affected || 0,
        leaders: leaderResult.affected || 0,
      },
    };
  }

  // Cuánto se borraría de un líder, para mostrarlo ANTES de confirmar
  async previewLeaderWipe(leaderCedula: string) {
    const affiliatesCount = await this.affiliatesRepository.count({ where: { leaderCedula } });
    return { affiliates: affiliatesCount };
  }

  // Borra EXACTAMENTE las cédulas de Afiliado que mandes — alternativa
  // quirúrgica a wipeAll/wipeCoordinator/wipeLeader para cuando solo quieres
  // sacar a un grupo puntual (ej. la lista de "marcados para eliminar" de
  // Pedagogía de Afiliados), sin tocar al resto de la base. Mismo código de
  // seguridad que las demás acciones de borrado.
  async previewWipeAffiliatesByCedulas(cedulas: string[]): Promise<{ found: number; notFound: number }> {
    if (cedulas.length === 0) return { found: 0, notFound: 0 };
    // Por partes: la lista puede pasar del tope de datos por consulta (ver in-parts.ts)
    const found = await sumInParts(cedulas, (part) => this.affiliatesRepository.count({ where: { personCedula: In(part) } }));
    return { found, notFound: cedulas.length - found };
  }

  // removal: quién y, si lo pusieron, el motivo (uno para toda la lista): queda en el rastro de eliminados
  async wipeAffiliatesByCedulas(
    cedulas: string[],
    specialCode: string,
    removal: { byName?: string; reason?: RemovalReason | null; reasonNote?: string | null } = {},
  ): Promise<{ deleted: number }> {
    await this.assertCode(specialCode);
    if (cedulas.length === 0) return { deleted: 0 };

    await this.removals?.record(cedulas, 'lista', removal.byName ?? 'Admin', { reason: removal.reason ?? null, reasonNote: removal.reasonNote ?? null });

    const deleted = await sumInParts(cedulas, async (part) => (await this.affiliatesRepository.delete({ personCedula: In(part) }))?.affected);
    // Mismo rastro que deja AffiliatesService.remove() para una sola cédula.
    await sumInParts(cedulas, async (part) => (await this.claimAttemptsRepository.delete({ personCedula: In(part) }))?.affected);
    return { deleted };
  }

  // Mismo patrón, un nivel más arriba: borra los Líderes de esa lista de
  // cédulas Y sus Afiliados (igual que wipeLeader, pero para varios a la vez).
  async previewWipeLeadersByCedulas(cedulas: string[]): Promise<{ leaders: number; affiliates: number }> {
    if (cedulas.length === 0) return { leaders: 0, affiliates: 0 };
    const [leaders, affiliates] = await Promise.all([
      sumInParts(cedulas, (part) => this.leadersRepository.count({ where: { personCedula: In(part) } })),
      sumInParts(cedulas, (part) => this.affiliatesRepository.count({ where: { leaderCedula: In(part) } })),
    ]);
    return { leaders, affiliates };
  }

  async wipeLeadersByCedulas(cedulas: string[], specialCode: string): Promise<{ leaders: number; affiliates: number }> {
    await this.assertCode(specialCode);
    if (cedulas.length === 0) return { leaders: 0, affiliates: 0 };

    const affiliates = await sumInParts(cedulas, async (part) => (await this.affiliatesRepository.delete({ leaderCedula: In(part) }))?.affected);
    const leaders = await sumInParts(cedulas, async (part) => (await this.leadersRepository.delete({ personCedula: In(part) }))?.affected);
    return { leaders, affiliates };
  }

  // Fila única (id 1) con los interruptores globales — se crea sola con sus
  // valores por defecto la primera vez que se pide, para no depender de un seed.
  //
  // clientMode NO vive en esta fila ni se guarda en la base: sale de la
  // variable de entorno CLIENT_MODE de esta instalación (una por cliente).
  // Así, el propio cliente (que entra como admin de su instalación) no puede
  // desactivarlo desde la app — solo tú, cambiando la variable en Railway.
  async getSettings(): Promise<SystemSettingsResponse> {
    let setting = await this.settingsRepository.findOneBy({ id: 1 });
    if (!setting) {
      setting = await this.settingsRepository.save(this.settingsRepository.create({ id: 1 }));
    }
    return this.toResponse(setting);
  }

  // Solo cambia lo que viene (y nada más que estos interruptores)
  async updateSettings(patch: SettingsPatch): Promise<SystemSettingsResponse> {
    // Una instalación vendida: lo que ven los líderes lo maneja el dueño (hallazgo n.º 90; el soporte sí puede)
    if (clientMode() && !tenantStorage.getStore()?.user?.impersonatedBy && CLIENT_MODE_SETTINGS.some((k) => patch[k] !== undefined))
      throw new ForbiddenException(CLIENT_MODE_DENIED);
    let setting = await this.settingsRepository.findOneBy({ id: 1 });
    if (!setting) {
      setting = this.settingsRepository.create({ id: 1 });
    }
    if (typeof patch.hideNotFoundFromLeaders === 'boolean') setting.hideNotFoundFromLeaders = patch.hideNotFoundFromLeaders;
    if (typeof patch.leadersOnlyNameAndCedula === 'boolean') setting.leadersOnlyNameAndCedula = patch.leadersOnlyNameAndCedula;
    if (typeof patch.requireLocation === 'boolean') setting.requireLocation = patch.requireLocation;
    if (typeof patch.pedagogosSeeHistory === 'boolean') setting.pedagogosSeeHistory = patch.pedagogosSeeHistory;
    if (patch.bigDownloadAlert !== undefined) {
      const from = cleanAlertFrom(patch.bigDownloadAlert);
      if (typeof from !== 'number') throw new BadRequestException(from.error);
      setting.bigDownloadAlert = from;
    }
    if (patch.leadersMunicipality !== undefined) {
      const municipality = typeof patch.leadersMunicipality === 'string' ? patch.leadersMunicipality.trim() : '';
      if (municipality.length > 120) throw new BadRequestException('Ese municipio no es válido');
      setting.leadersMunicipality = municipality || null;
    }
    const saved = await this.settingsRepository.save(setting);
    return this.toResponse(saved);
  }

  // Los municipios (según el censo) donde votan los afiliados, con cuántos hay
  // en cada uno — para elegir a cuál limitar lo que ven los Líderes.
  async affiliateMunicipalities(): Promise<Array<{ name: string; affiliates: number }>> {
    return this.affiliatesRepository.manager.query(
      `SELECT "votingMunicipality" AS name, count(*)::int AS affiliates
         FROM affiliates
        WHERE "votingMunicipality" IS NOT NULL AND "votingMunicipality" <> ''
        GROUP BY 1
        ORDER BY 2 DESC, 1`,
    );
  }

  private toResponse(setting: SystemSetting): SystemSettingsResponse {
    return {
      hideNotFoundFromLeaders: setting.hideNotFoundFromLeaders,
      leadersOnlyNameAndCedula: setting.leadersOnlyNameAndCedula ?? false,
      leadersMunicipality: setting.leadersMunicipality ?? null,
      requireLocation: setting.requireLocation,
      pedagogosSeeHistory: setting.pedagogosSeeHistory ?? false,
      bigDownloadAlert: setting.bigDownloadAlert ?? DEFAULT_ALERT_FROM,
      clientMode: process.env.CLIENT_MODE === 'true',
      campaignType: this.tenancy?.findCampaign(this.tenancy.currentCampaignId() ?? -1)?.type ?? 'concejal',
    };
  }

  // Personas geocodificadas (Transporte/Pedagogía) que sobrevivieron a
  // "Borrar TODO" o a un borrado de Coordinador/Líder a propósito (ver
  // wipeAll/wipeCoordinator/wipeLeader), pero que nunca se volvieron a subir
  // — no son Afiliado, Líder ni Coordinador de nadie hoy, ni aparecen en
  // ningún historial que sobreviva. A diferencia de esos borrados, ESTE sí es
  // definitivo: si nadie las está usando, no hay con qué reconectarlas después.
  private orphanedGeocodedPersonsQuery() {
    return this.peopleRepository
      .createQueryBuilder('p')
      .where('(p."geocodedAt" IS NOT NULL OR p."photoPath" IS NOT NULL)')
      .andWhere('p.cedula NOT IN (SELECT "personCedula" FROM users)')
      .andWhere('p.cedula NOT IN (SELECT "reviewedByCedula" FROM pedagogy_notes)')
      .andWhere('p.cedula NOT IN (SELECT "pedagogoCedula" FROM pedagogy_assignments)')
      .andWhere('p.cedula NOT IN (SELECT "reviewedByCedula" FROM affiliate_photo_reviews)')
      .andWhere('p.cedula NOT IN (SELECT "pedagogoCedula" FROM affiliate_pedagogy_assignments)')
      .andWhere('p.cedula NOT IN (SELECT "pedagogoCedula" FROM affiliate_pedagogy_photos)')
      .andWhere('p.cedula NOT IN (SELECT "flaggedByCedula" FROM affiliate_pedagogy_flags)')
      .andWhere('p.cedula NOT IN (SELECT "personCedula" FROM call_logs)')
      .andWhere('p.cedula NOT IN (SELECT "callerCedula" FROM call_logs)')
      .andWhere('p.cedula NOT IN (SELECT "personCedula" FROM affiliates)')
      .andWhere('p.cedula NOT IN (SELECT "personCedula" FROM leaders)')
      .andWhere('p.cedula NOT IN (SELECT "personCedula" FROM coordinators)');
  }

  async previewPurgeOrphanedGeocodedPersons(): Promise<{ persons: number }> {
    const persons = await this.orphanedGeocodedPersonsQuery().getCount();
    return { persons };
  }

  async purgeOrphanedGeocodedPersons(): Promise<{ deleted: number }> {
    const rows = await this.orphanedGeocodedPersonsQuery()
      .select('p.cedula', 'cedula')
      .addSelect('p."photoPath"', 'photoPath')
      .getRawMany<{ cedula: string; photoPath: string | null }>();
    const cedulas = rows.map((r) => r.cedula);
    if (cedulas.length === 0) return { deleted: 0 };

    // Por partes: en una campaña grande pueden ser más de las que caben en una consulta
    await sumInParts(cedulas, async (part) => (await this.peopleRepository.delete({ cedula: In(part) }))?.affected);
    // Sus fotos de la persona (con su miniatura), de a 10. Si Amazon no
    // responde, quedan sueltas sin que nadie las use.
    // (la de registro no: es la del registro del coordinador, que se queda)
    const photos = rows.map((r) => r.photoPath).filter((k): k is string => !!k && !isRegistryPhotoKey(k));
    for (let i = 0; i < photos.length; i += 10) {
      await Promise.all(photos.slice(i, i + 10).map((k) => deletePhoto(k))).catch(() => undefined);
    }
    return { deleted: cedulas.length };
  }
}