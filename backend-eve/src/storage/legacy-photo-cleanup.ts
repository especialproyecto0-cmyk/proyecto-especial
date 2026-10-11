import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { BackupsService } from '../backups/backups.service.js';
import {
  clearLegacyPhotoPaths,
  countLegacyPhotoPaths,
  legacyTotal,
} from './legacy-photo-paths.js';

// Al arrancar, en cada campaña: si quedan rutas viejas, respaldo y limpieza.
// En segundo plano (no demora el arranque); si el respaldo falla, no se
// borra nada y se vuelve a intentar en el próximo arranque.
@Injectable()
export class LegacyPhotoCleanupService implements OnApplicationBootstrap {
  private readonly logger = new Logger('Fotos');

  constructor(
    private readonly tenancy: TenancyService,
    private readonly backups: BackupsService,
  ) {}

  onApplicationBootstrap(): void {
    if (process.env.LEGACY_PHOTO_CLEANUP === 'off') return;
    void this.run().catch((err) =>
      this.logger.error(
        `Limpieza de rutas de Cloudinary: ${err instanceof Error ? err.message : String(err)}`,
      ),
    );
  }

  async run(): Promise<void> {
    await this.tenancy.forEachCampaign(async (campaign) => {
      const manager = this.tenancy.currentDataSource().manager;
      const counts = await countLegacyPhotoPaths(manager);
      if (legacyTotal(counts) === 0) return;
      try {
        await this.backups.beforeAction(
          campaign.id,
          'Borrar las rutas de fotos de Cloudinary (paso a Amazon)',
          'sistema',
        );
      } catch (err) {
        this.logger.error(
          `Campaña ${campaign.id}: no se guardó el respaldo, no se borraron las rutas de Cloudinary (${err instanceof Error ? err.message : String(err)})`,
        );
        return;
      }
      const cleared = await clearLegacyPhotoPaths(manager);
      this.logger.log(
        `Campaña ${campaign.id}: rutas de Cloudinary borradas — ${cleared.affiliates} fotos de afiliado, ${cleared.visits} visitas, ${cleared.rounds} fotos de ronda`,
      );
    });
  }
}
