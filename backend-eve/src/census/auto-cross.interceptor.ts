import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { tap } from 'rxjs';
import { AutoCrossService } from './auto-cross.service.js';

// Las cargas que meten afiliados nuevos (uno por uno, por Excel, lo que
// digita un Digitador o una planilla suya que el Admin integra; un Líder
// también queda como afiliado de sí mismo). Ver AutoCrossService.
const LOADS_AFFILIATES = /^\/((digitizer\/)?(affiliates|leaders|coordinators)(\/bulk-upload)?|digitizers\/sheets\/\d+\/integrate)$/;

@Injectable()
export class AutoCrossInterceptor implements NestInterceptor {
  constructor(private readonly autoCross: AutoCrossService) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const req = context.switchToHttp().getRequest();
    if (req?.method !== 'POST' || !LOADS_AFFILIATES.test(req.path ?? '')) return next.handle();
    return next.handle().pipe(tap(() => this.autoCross.scheduleForCurrentCampaign()));
  }
}
