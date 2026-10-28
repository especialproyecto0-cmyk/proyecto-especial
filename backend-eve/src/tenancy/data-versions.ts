import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { concatMap } from 'rxjs';
import { TenancyService } from './tenancy.service.js';
import { tenantStorage } from './tenant-context.js';

// Peticiones que nunca cambian lo que se guarda armado: no suben la versión
// (el latido llega a cada rato; registrar una llamada no toca a nadie; revisar
// el Excel de un digitador no guarda nada).
const DOES_NOT_CHANGE_DATA =
  /^\/(auth\/|users\/heartbeat$|calls(\/|$)|report-formats(\/|$)|map\/|digitizers?\/([^/]+\/)?excel\/check$)/;

export function changesData(method: string, path: string): boolean {
  return (
    !['GET', 'HEAD', 'OPTIONS'].includes(method) &&
    !DOES_NOT_CHANGE_DATA.test(path)
  );
}

// La "versión" de los datos de cada campaña: un número que sube cada vez que
// una petición que cambia algo (subir un Excel, editar, borrar, una foto…)
// sale bien. Lo que se guarda armado para varios (ej. los datos de Informes,
// ver SharedJsonCache) sabe así que quedó viejo, en todos los servidores. Lo
// que corre solo en segundo plano (ej. una restauración) no pasa por aquí: lo
// guardado dura poco (30 s) justamente por eso.
@Injectable()
export class DataVersions {
  private readonly logger = new Logger('Versión de datos');

  constructor(
    private readonly main: DataSource,
    private readonly tenancy: TenancyService,
  ) {}

  async current(campaignId: number): Promise<string> {
    const rows: Array<{ version: string }> = await this.main.query(
      'SELECT version::text AS version FROM public.campaign_data_versions WHERE "campaignId" = $1',
      [campaignId],
    );
    return rows[0]?.version ?? '0';
  }

  // Nunca falla: si no se pudo anotar, lo guardado igual vence en 30 s
  async bump(campaignIds: number[]): Promise<void> {
    if (campaignIds.length === 0) return;
    try {
      await this.main.query(
        `INSERT INTO public.campaign_data_versions ("campaignId", version)
         SELECT id, 1 FROM unnest($1::int[]) AS id
         ON CONFLICT ("campaignId") DO UPDATE SET version = public.campaign_data_versions.version + 1`,
        [campaignIds],
      );
    } catch (err) {
      this.logger.warn(
        `No se pudo anotar el cambio: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  allCampaignIds(): number[] {
    return this.tenancy.listCampaigns().map((c) => c.id);
  }
}

// Después de cada petición que cambia algo y salió bien, y ANTES de
// responder: así lo siguiente que pida esa persona (ej. abrir Informes justo
// después de editar) ya ve el cambio. El Super Admin (sin campaña) puede
// tocar cualquiera (integrar, restaurar, borrar…): sube todas.
@Injectable()
export class DataVersionInterceptor implements NestInterceptor {
  constructor(private readonly versions: DataVersions) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const req = context
      .switchToHttp()
      .getRequest<{
        method?: string;
        path?: string;
        user?: { role?: string };
      }>();
    if (!req?.method || !changesData(req.method, req.path ?? ''))
      return next.handle();
    const campaignId = tenantStorage.getStore()?.campaignId;
    const ids = () =>
      campaignId !== undefined
        ? [campaignId]
        : req.user?.role === 'superadmin'
          ? this.versions.allCampaignIds()
          : [];
    return next.handle().pipe(
      concatMap(async (result: unknown) => {
        await this.versions.bump(ids());
        return result;
      }),
    );
  }
}
