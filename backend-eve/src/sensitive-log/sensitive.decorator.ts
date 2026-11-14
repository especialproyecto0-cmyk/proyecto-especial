import { applyDecorators, CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor, SetMetadata, UseInterceptors } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { from, map, Observable, switchMap } from 'rxjs';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { SensitiveLogService, userOf } from './sensitive-log.service.js';
import type { SensitiveInput } from './sensitive-rules.js';

const SENSITIVE = 'eve:sensitive';

export interface SensitiveRequest {
  body?: any;
  params?: Record<string, string>;
  query?: Record<string, unknown>;
  user?: any;
}

export interface SensitiveContext {
  campaignId: number;
  req: SensitiveRequest;
  log: SensitiveLogService;
}

export type SensitiveOut = SensitiveInput | SensitiveInput[] | null | undefined;

// before: lo de antes del cambio (ej. cómo estaba la Configuración, o el nombre de alguien que se va a borrar)
// after: qué se anota, con lo que respondió la ruta
export interface SensitiveSpec<P = unknown> {
  before?: (ctx: SensitiveContext) => Promise<P> | P;
  after: (ctx: SensitiveContext & { res: any; prior: P }) => Promise<SensitiveOut> | SensitiveOut;
}

// @Sensitive(spec) en una ruta de una campaña: cuando termina bien, queda en el «Historial» de lo
// delicado (ver sensitive-log.service.ts y ADR 0012). Si la ruta falla, no se anota nada; si anotar
// falla, la ruta responde igual.
export const Sensitive = <P>(spec: SensitiveSpec<P>) => applyDecorators(SetMetadata(SENSITIVE, spec), UseInterceptors(SensitiveInterceptor));

@Injectable()
export class SensitiveInterceptor implements NestInterceptor {
  private readonly logger = new Logger('Historial');

  constructor(
    private readonly reflector: Reflector,
    private readonly log: SensitiveLogService,
    private readonly tenancy: TenancyService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const spec = this.reflector.get<SensitiveSpec | undefined>(SENSITIVE, context.getHandler());
    const campaignId = this.tenancy.currentCampaignId();
    if (!spec || campaignId === undefined) return next.handle();
    const req = context.switchToHttp().getRequest<SensitiveRequest>();
    const ctx: SensitiveContext = { campaignId, req, log: this.log };
    const user = userOf(req.user);
    const prior = from(
      Promise.resolve()
        .then(() => spec.before?.(ctx))
        .catch((err: unknown) => {
          this.logger.warn(`No se pudo ver lo de antes: ${err instanceof Error ? err.message : String(err)}`);
          return undefined;
        }),
    );
    return prior.pipe(
      switchMap((before) =>
        next.handle().pipe(
          switchMap((res) =>
            from(
              (async () => {
                try {
                  const out = await spec.after({ ...ctx, res, prior: before });
                  for (const item of Array.isArray(out) ? out : out ? [out] : []) await this.log.record(item, { campaignId, user });
                } catch (err) {
                  this.logger.warn(`No se pudo anotar en el historial: ${err instanceof Error ? err.message : String(err)}`);
                }
              })(),
            ).pipe(map(() => res)),
          ),
        ),
      ),
    );
  }
}
