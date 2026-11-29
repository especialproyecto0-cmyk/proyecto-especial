import { ConflictException, Injectable, Logger, Optional } from '@nestjs/common';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { CensusService } from './census.service.js';
import { DataVersions } from '../tenancy/data-versions.js';

// Campañas Edil: no tienen la pantalla de Censo (el censo lo maneja el Super
// Admin), así que lo que cargan se cruza SOLO, apenas termina cada carga — en
// segundo plano, sin hacer esperar la respuesta. Si llegan varias cargas
// seguidas, se cruza una vez más al terminar (nunca dos cruces a la vez en la
// misma campaña).
@Injectable()
export class AutoCrossService {
  private readonly logger = new Logger('Cruce automático');
  private readonly running = new Set<number>();
  private readonly again = new Set<number>();

  constructor(
    private readonly tenancy: TenancyService,
    private readonly census: CensusService,
    @Optional() private readonly dataVersions?: DataVersions,
  ) {}

  // Llamar dentro de la petición (con su campaña activa).
  scheduleForCurrentCampaign(): void {
    const campaignId = this.tenancy.currentCampaignId();
    if (campaignId !== undefined) this.schedule(campaignId);
  }

  // Desde fuera de una petición de la campaña (ej. el Super Admin integró
  // gente en ella). Solo las Edil: las demás cruzan desde su pantalla.
  schedule(campaignId: number): void {
    const campaign = this.tenancy.findCampaign(campaignId);
    if (campaign?.type !== 'edil') return;
    // Sin censo (el Super Admin se lo quitó, punto 67): no se cruza
    if (campaign.censusEnabled === false) return;
    if (this.running.has(campaignId)) {
      this.again.add(campaignId);
      return;
    }
    setImmediate(() => void this.runLoop(campaignId));
  }

  private async runLoop(campaignId: number): Promise<void> {
    this.running.add(campaignId);
    try {
      do {
        this.again.delete(campaignId);
        try {
          const result = await this.tenancy.run(campaignId, () => this.census.crossAffiliates({ skipVoterCounts: true }));
          this.logger.log(`Campaña ${campaignId}: ${result.found} en censo, ${result.notFound} no encontrados`);
          // Corre después de la petición: lo anota él (ver data-versions.ts)
          await this.dataVersions?.bump([campaignId]);
        } catch (err) {
          if (err instanceof ConflictException) {
            // Ya la está cruzando el Admin o el Super Admin (n.º 61): al terminar ese, se cruza otra
            // vez, porque ese pudo empezar antes de esta carga.
            this.again.add(campaignId);
            await this.census.crossDone(campaignId);
            continue;
          }
          // Sin censo cargado todavía (o sin divipol): queda "sin cruzar"
          // hasta que el Super Admin lo cargue y se vuelva a cruzar.
          this.logger.warn(`Campaña ${campaignId}: no se pudo cruzar — ${(err as Error).message}`);
        }
      } while (this.again.has(campaignId));
    } finally {
      this.running.delete(campaignId);
    }
  }
}
