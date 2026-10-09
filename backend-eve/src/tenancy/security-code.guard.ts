import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
  Optional,
  UseGuards,
} from '@nestjs/common';
import { LEGACY_SECURITY_CODE } from './campaign.entity.js';
import { TenancyService } from './tenancy.service.js';

// @RequireSecurityCode() en una ruta que borra algo que no se puede deshacer:
// pide el código de seguridad de la campaña en el cuerpo ({ specialCode }),
// igual que Borrar TODO. Corre después de JwtAuthGuard + RolesGuard y antes
// del respaldo de @BackupBefore: con el código equivocado no se guarda
// respaldo ni se borra nada.
@Injectable()
export class SecurityCodeGuard implements CanActivate {
  constructor(@Optional() private readonly tenancy?: TenancyService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context
      .switchToHttp()
      .getRequest<{ body?: { specialCode?: unknown } }>();
    const expected =
      this.tenancy?.currentSecurityCode() ?? LEGACY_SECURITY_CODE;
    // BadRequestException para que el mensaje le llegue a la pantalla
    if (String(req.body?.specialCode ?? '') !== expected)
      throw new BadRequestException('Código de seguridad incorrecto');
    return true;
  }
}

export const RequireSecurityCode = () => UseGuards(SecurityCodeGuard);
