import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { schemaFor } from '../tenancy/entities.js';
import { CensusService } from '../census/census.service.js';
import { CLEAR_CROSS, STILL_CROSSED, censusOnSql } from '../census/census-switch.js';
import { InMemoryJobs, Jobs, PlatformJobs, STALE_SECONDS } from '../jobs/platform-jobs.service.js';
import { SensitiveLogService } from '../sensitive-log/sensitive-log.service.js';
import { DataVersions } from '../tenancy/data-versions.js';
import { errorText } from '../backups/backup-format.js';
import { PlatformService } from './platform.service.js';
import type { DeviceDescription } from '../auth/session-device.js';

// Quitarle o devolverle el cruce con el censo a una campaña (docs/contexto.md, punto 67; ADR 0018),
// desde Super Admin › Censo. Una corrida por campaña a la vez (anotada en la base, ver PlatformJobs):
// quitar y devolver no se pisan.

// De a cuántos afiliados se les quita el cruce por vez: cada parte es corta, así la campaña y las
// demás siguen trabajando mientras tanto (medido con la base grande, ver el punto 67)
export const OFF_PART = 5000;
// Un cruce que ya iba cuando se le quitó el censo alcanza a guardar, a lo sumo, el lote que estaba
// guardando (ver CensusService.saveBatch): se espera esto y se repasa una vez más
export const LATE_BATCH_MS = 3000;

const OFF = 1;
const ON = 2;
const RUNNING = 1;
const DONE = 2;
const FAILED = 3;

export const switchKey = (campaignId: number) => `census-switch:${campaignId}`;

export type SwitchState = 'running' | 'done' | 'failed' | 'interrupted' | null;
type SuperAdmin = { username: string; device?: DeviceDescription };

const count = (n: number) => n.toLocaleString('es-CO');
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

@Injectable()
export class CensusSwitchService {
  private readonly jobs: Jobs;
  // Cuánto esperar el último lote de un cruce que ya iba (las pruebas lo bajan a 0)
  lateBatchMs = LATE_BATCH_MS;

  constructor(
    private readonly tenancy: TenancyService,
    private readonly main: DataSource,
    private readonly census: CensusService,
    private readonly platform: PlatformService,
    @Optional() platformJobs?: PlatformJobs,
    @Optional() private readonly sensitive?: SensitiveLogService,
    @Optional() private readonly dataVersions?: DataVersions,
  ) {
    this.jobs = platformJobs ?? new InMemoryJobs();
  }

  // La lista de Super Admin › Censo, con cuál está sin censo y a cuál se le está quitando
  async crossStats() {
    const [rows, removing] = await Promise.all([this.platform.censusCrossStats(), this.removals()]);
    return rows.map((r) => ({ ...r, removing: (r.id === undefined ? undefined : removing.get(r.id)) ?? null }));
  }

  // «Quitarle el censo». Primero la marca: desde ese momento nadie la cruza (ver
  // CensusService.assertCensusOn y saveBatch). Después, en segundo plano y por partes, les quita
  // el cruce a sus afiliados, con el avance anotado (ver status). Si ya estaba sin censo, termina
  // de quitar lo que haya quedado (por ejemplo, un servidor que se cayó a mitad).
  async turnOff(campaignId: number, superadmin: SuperAdmin) {
    const campaign = await this.tenancy.findCampaignFresh(campaignId);
    if (!campaign) throw new NotFoundException('Esa campaña no existe');
    const key = switchKey(campaignId);
    if (!(await this.jobs.tryStart(key))) throw this.busy(campaign.name);
    const jobs = this.jobs;
    const wasOn = campaign.censusEnabled !== false;
    const base = { kind: OFF, state: RUNNING, startedAt: Date.now() };
    let total = 0;
    try {
      if (wasOn) await this.tenancy.updateCampaign(campaignId, { censusEnabled: false, censusOffAt: new Date() });
      total = await this.countCrossed(campaignId);
      await jobs.progress(key, { ...base, done: 0, total });
      if (wasOn)
        await this.sensitive?.record(
          {
            kind: 'config',
            title: 'Le quitó el cruce con el censo',
            tags: ['Solo lo ves tú'],
            facts: [['Afiliados que quedan sin puesto', count(total)]],
          },
          { campaignId, superadmin },
        );
    } catch (err) {
      await jobs.finish(key).catch(() => undefined);
      throw err;
    }
    jobs.runApart(key, `Quitarle el censo a «${campaign.name}»`, async () => {
      let done = 0;
      try {
        done = await this.clearAll(campaignId, (d) => jobs.progress(key, { ...base, done: Math.min(d, total), total }));
        await sleep(this.lateBatchMs);
        done += await this.clearAll(campaignId);
        await this.dataVersions?.bump([campaignId]);
        await jobs.progress(key, { ...base, state: DONE, done, total, finishedAt: Date.now() });
      } catch (err) {
        await jobs.progress(key, { ...base, state: FAILED, done, total, finishedAt: Date.now() }).catch(() => undefined);
        throw new Error(errorText(err));
      }
    });
    return { started: true, total };
  }

  // Cómo va el «Quitarle el censo» de una campaña (la ventana lo pregunta mientras está abierta)
  async status(campaignId: number): Promise<{ state: SwitchState; done: number; total: number }> {
    const job = await this.jobs.status(switchKey(campaignId));
    const p = job.progress;
    if (!p || p.kind !== OFF) return { state: null, done: 0, total: 0 };
    const state: SwitchState = p.state === DONE ? 'done' : p.state === FAILED ? 'failed' : job.running ? 'running' : 'interrupted';
    return { state, done: p.done ?? 0, total: p.total ?? 0 };
  }

  // «Devolverle el censo»: la habilita y la cruza de una vez (con el censo y los registros a mano
  // de ese día). Si el cruce no se puede (ej. falta un archivo), igual queda con el censo y se dice
  // por qué: se cruza después con «Cruzar solo esta».
  async turnOn(campaignId: number, superadmin: SuperAdmin) {
    const campaign = await this.tenancy.findCampaignFresh(campaignId);
    if (!campaign) throw new NotFoundException('Esa campaña no existe');
    if (campaign.censusEnabled !== false) throw new BadRequestException(`«${campaign.name}» ya tiene el censo.`);
    const key = switchKey(campaignId);
    if (!(await this.jobs.tryStart(key))) throw this.busy(campaign.name);
    try {
      await this.jobs.progress(key, { kind: ON, state: RUNNING, startedAt: Date.now() });
      await this.tenancy.updateCampaign(campaignId, { censusEnabled: true, censusOffAt: null });
      let result: { found: number; notFound: number; total: number } | null = null;
      let error: string | null = null;
      try {
        result = await this.tenancy.run(campaignId, () => this.census.crossAffiliates());
      } catch (err) {
        error = errorText(err);
      }
      await this.dataVersions?.bump([campaignId]);
      await this.sensitive?.record(
        {
          kind: 'config',
          title: 'Le devolvió el cruce con el censo',
          tags: ['Solo lo ves tú'],
          facts: result
            ? [
                ['En censo', count(result.found)],
                ['No encontrados', count(result.notFound)],
              ]
            : [['El cruce', `No se pudo: ${error ?? ''}`]],
        },
        { campaignId, superadmin },
      );
      await this.jobs.progress(key, { kind: ON, state: DONE, finishedAt: Date.now() });
      return result
        ? { id: campaign.id, name: campaign.name, crossed: true, found: result.found, notFound: result.notFound, total: result.total }
        : { id: campaign.id, name: campaign.name, crossed: false, error };
    } finally {
      await this.jobs.finish(key).catch(() => undefined);
    }
  }

  private busy(name: string) {
    return new ConflictException(`Ya se le está quitando o devolviendo el censo a «${name}». Espera a que termine.`);
  }

  private async countCrossed(campaignId: number): Promise<number> {
    const rows = (await this.main.query(
      `SELECT count(*)::int AS n FROM "${schemaFor(campaignId)}".affiliates WHERE ${STILL_CROSSED}`,
    )) as Array<{ n: number }>;
    return rows[0]?.n ?? 0;
  }

  // Les quita el cruce, de a OFF_PART, hasta que no quede nadie (y solo si sigue sin censo).
  // Devuelve a cuántos.
  private async clearAll(campaignId: number, onPart?: (done: number) => Promise<void>): Promise<number> {
    const schema = `"${schemaFor(campaignId)}"`;
    let done = 0;
    for (;;) {
      const rows = (await this.main.query(
        `WITH part AS (SELECT "personCedula" FROM ${schema}.affiliates WHERE ${STILL_CROSSED} LIMIT ${OFF_PART}),
              cleared AS (
                UPDATE ${schema}.affiliates a SET ${CLEAR_CROSS}
                  FROM part WHERE a."personCedula" = part."personCedula" AND NOT ${censusOnSql('$1')}
                RETURNING 1)
         SELECT count(*)::int AS n FROM cleared`,
        [campaignId],
      )) as Array<{ n: number }>;
      const n = rows[0]?.n ?? 0;
      if (n === 0) return done;
      done += n;
      await onPart?.(done);
    }
  }

  // Las campañas a las que se les está quitando el censo ahora: id → { done, total }
  private async removals(): Promise<Map<number, { done: number; total: number }>> {
    const rows = (await this.main
      .query(
        `SELECT key, progress FROM public.platform_jobs
          WHERE key LIKE 'census-switch:%' AND running AND "updatedAt" >= now() - make_interval(secs => $1)`,
        [STALE_SECONDS],
      )
      .catch(() => [])) as Array<{ key: string; progress: Record<string, number> | null }>;
    const out = new Map<number, { done: number; total: number }>();
    for (const r of rows) {
      if (r.progress?.kind !== OFF || r.progress.state !== RUNNING) continue;
      out.set(Number(r.key.split(':')[1]), { done: r.progress.done ?? 0, total: r.progress.total ?? 0 });
    }
    return out;
  }
}
