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
import { SecurityCodeService } from './security-code.service.js';

// @RequireSecurityCode() en una ruta que borra algo que no se puede deshacer:
// pide el código de seguridad de la campaña en el cuerpo ({ specialCode }),
// igual que Borrar TODO. Corre después de JwtAuthGuard + RolesGuard y antes
// del respaldo de @BackupBefore: con el código equivocado no se guarda
// respaldo ni se borra nada.
// Una ruta que recibe un archivo (multipart) todavía no tiene el cuerpo leído
// cuando corre esto, así que ahí el código va en el encabezado X-Security-Code.
// Los intentos se cuentan con el resto de lugares que piden el código (SecurityCodeService):
// 5 malos seguidos y 15 minutos de espera (hallazgo n.º 15 de docs/seguridad/hallazgos.md).
@Injectable()
export class SecurityCodeGuard implements CanActivate {
  constructor(
    @Optional() private readonly tenancy?: TenancyService,
    @Optional() private readonly codes?: SecurityCodeService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<{
      body?: { specialCode?: unknown };
      headers?: Record<string, string | string[] | undefined>;
    }>();
    const given = req.body?.specialCode ?? req.headers?.['x-security-code'];
    if (this.codes) {
      await this.codes.assert(given);
      return true;
    }
    const expected =
      this.tenancy?.currentSecurityCode() ?? LEGACY_SECURITY_CODE;
    // BadRequestException para que el mensaje le llegue a la pantalla
    if ((typeof given === 'string' ? given : '') !== expected)
      throw new BadRequestException('Código de seguridad incorrecto');
    return true;
  }
}

export const RequireSecurityCode = () => UseGuards(SecurityCodeGuard);
