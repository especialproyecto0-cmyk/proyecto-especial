import { applyDecorators, CallHandler, ExecutionContext, Injectable, NestInterceptor, Optional, SetMetadata, UseInterceptors } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { from, map, Observable, switchMap } from 'rxjs';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { MovementsService } from './movements.service.js';
import type { UploadWhat } from './movement-rules.js';

const RECORD_UPLOAD = 'eve:record-upload';

// @RecordUpload('affiliates') en una ruta bulk-upload: cuando termina bien,
// queda en «Movimientos» quién subió qué archivo y cuántos entraron (ver ADR 0010).
export const RecordUpload = (what: UploadWhat) => applyDecorators(SetMetadata(RECORD_UPLOAD, what), UseInterceptors(RecordUploadInterceptor));

@Injectable()
export class RecordUploadInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly tenancy: TenancyService,
    @Optional() private readonly movements?: MovementsService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const what = this.reflector.get<UploadWhat | undefined>(RECORD_UPLOAD, context.getHandler());
    const campaignId = this.tenancy.currentCampaignId();
    if (!what || campaignId === undefined || !this.movements) return next.handle();
    const req = context.switchToHttp().getRequest();
    const movements = this.movements;
    // Si anotar falla, la respuesta sale igual (recordUpload no lanza errores)
    return next.handle().pipe(switchMap((res) => from(movements.recordUpload(campaignId, what, res, req)).pipe(map(() => res))));
  }
}
