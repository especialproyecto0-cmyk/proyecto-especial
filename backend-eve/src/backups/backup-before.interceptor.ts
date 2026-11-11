import {
  applyDecorators,
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  Optional,
  SetMetadata,
  UseInterceptors,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { from, map, Observable, switchMap } from 'rxjs';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { BackupsService } from './backups.service.js';
import { MovementsService } from '../movements/movements.service.js';

const BACKUP_BEFORE = 'eve:backup-before';

// @BackupBefore('Borrar TODO') en una ruta que borra datos de una campaña:
// antes de hacerlo, se guarda un respaldo de esa campaña. Si el respaldo no
// se puede guardar, la ruta no corre (no se borra nada sin copia). Cuando
// termina bien, queda en «Movimientos» de la campaña (ver ADR 0010).
export const BackupBefore = (reason: string) =>
  applyDecorators(
    SetMetadata(BACKUP_BEFORE, reason),
    UseInterceptors(BackupBeforeInterceptor),
  );

@Injectable()
export class BackupBeforeInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly backups: BackupsService,
    private readonly tenancy: TenancyService,
    @Optional() private readonly movements?: MovementsService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const reason = this.reflector.get<string | undefined>(
      BACKUP_BEFORE,
      context.getHandler(),
    );
    const campaignId = this.tenancy.currentCampaignId();
    if (!reason || campaignId === undefined) return next.handle();

    const req = context.switchToHttp().getRequest<{
      body?: { specialCode?: unknown };
      file?: { originalname?: string };
      user?: { username?: string; role?: string; impersonatedBy?: string | null };
    }>();
    // Lo que se borró, en «Movimientos» (recordDeletion no lanza errores)
    const movements = this.movements;
    const run = () =>
      movements
        ? next.handle().pipe(
            switchMap((res) =>
              from(movements.recordDeletion(campaignId, reason, res, req)).pipe(map(() => res)),
            ),
          )
        : next.handle();
    // Con el código de seguridad equivocado la acción igual se rechaza: no
    // vale la pena guardar un respaldo para nada.
    const code = req.body?.specialCode;
    if (code !== undefined && code !== this.tenancy.currentSecurityCode())
      return run();

    const user = req.user;
    const by = user?.impersonatedBy
      ? `${user.impersonatedBy} (como ${user.username})`
      : (user?.username ?? null);
    return from(this.backups.beforeAction(campaignId, reason, by)).pipe(
      switchMap(() => run()),
    );
  }
}
