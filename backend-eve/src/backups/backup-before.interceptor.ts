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
import { SensitiveLogService } from '../sensitive-log/sensitive-log.service.js';

const BACKUP_BEFORE = 'eve:backup-before';

// @BackupBefore('Borrar TODO') en una ruta que borra datos de una campaña:
// antes de hacerlo, se guarda un respaldo de esa campaña. Si el respaldo no
// se puede guardar, la ruta no corre (no se borra nada sin copia). Cuando
// termina bien, queda en «Movimientos» de la campaña (ver ADR 0010) y en el
// «Historial» de lo delicado (ver ADR 0012).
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
    @Optional() private readonly sensitive?: SensitiveLogService,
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
    // Lo que se borró, en «Movimientos» y en el «Historial» del Admin (ninguno lanza errores)
    const movements = this.movements;
    const sensitive = this.sensitive;
    const run = () =>
      next.handle().pipe(
        switchMap((res) =>
          from(
            Promise.all([
              movements?.recordDeletion(campaignId, reason, res, req),
              sensitive?.recordDeletion(campaignId, reason, res, req),
            ]),
          ).pipe(map(() => res)),
        ),
      );
    // El código de seguridad ya lo revisó @RequireSecurityCode (con su contador
    // de intentos), que corre antes: sin el código no se llega aquí y no se
    // guarda un respaldo para nada (hallazgo n.º 41). Si se llega, la acción va
    // a correr y el respaldo se guarda siempre (antes se saltaba si el código
    // venía escrito distinto, por ejemplo con espacios; hallazgo n.º 40).
    const user = req.user;
    const by = user?.impersonatedBy
      ? `${user.impersonatedBy} (como ${user.username})`
      : (user?.username ?? null);
    return from(this.backups.beforeAction(campaignId, reason, by)).pipe(
      switchMap(() => run()),
    );
  }
}
