import { BadRequestException, Controller, Get, Headers, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { TenancyService } from './tenancy.service.js';
import { DEFAULT_DISCREET_NAME, cleanDiscreetName, discreetManifest, isNeutralHost } from './look.js';
import { corsOrigins, originAllowed } from '../shared/cors-origins.js';

// Lo que necesita la app ANTES de que alguien entre, para verse discreta (ver
// docs/adr/0011). Sin sesión a propósito: la entrada todavía no sabe quién es.
@Controller('look')
export class LookController {
  constructor(private readonly tenancy: TenancyService) {}

  // GET /look?host=… — ¿la app se abrió desde la dirección neutra? Solo dice sí
  // o no: no le cuenta a nadie cuál es la dirección neutra.
  @Get()
  look(@Query('host') host: unknown) {
    return { neutral: isNeutralHost(host, this.tenancy.neutralHost()) };
  }

  // GET /look/manifest.webmanifest?name=… — la app instalada con el nombre
  // propio de una campaña discreta (la de «Registro» es un archivo fijo de las
  // pantallas). La pide el navegador desde la dirección de las pantallas.
  @Get('manifest.webmanifest')
  manifest(@Query('name') name: unknown, @Headers('origin') origin: string | undefined, @Res() res: Response) {
    const neutralHost = this.tenancy.neutralHost();
    const from =
      origin && origin !== 'null' && originAllowed(origin, corsOrigins(process.env.CORS_ORIGIN), neutralHost)
        ? origin
        : neutralHost
          ? `https://${neutralHost}`
          : null;
    if (!from) throw new BadRequestException('No se sabe desde qué dirección se pidió');
    const body = discreetManifest(from, cleanDiscreetName(name) ?? DEFAULT_DISCREET_NAME);
    res.type('application/manifest+json').set('Cache-Control', 'public, max-age=3600').send(JSON.stringify(body));
  }
}
