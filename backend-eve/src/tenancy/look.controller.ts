import { BadRequestException, Controller, Get, Headers, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { TenancyService } from './tenancy.service.js';
import { DEFAULT_DISCREET_NAME, cleanDiscreetName, discreetManifest, lookAnswer } from './look.js';
import { corsOrigins, originAllowed } from '../shared/cors-origins.js';

// Lo que necesita la app ANTES de que alguien entre, para verse discreta (ver
// docs/adr/0011). Sin sesión a propósito: la entrada todavía no sabe quién es.
@Controller('look')
export class LookController {
  constructor(private readonly tenancy: TenancyService) {}

  // GET /look?host=… — ¿la entrada sale neutra? Sí, con el modo discreto de toda la
  // app prendido (con su nombre) o si se abrió desde la dirección neutra (sin nombre).
  // No le cuenta a nadie cuál es la dirección neutra. La app lo pregunta cada vez que
  // abre, antes de mostrar EVE (ver docs/adr/0015).
  @Get()
  look(@Query('host') host: unknown) {
    return lookAnswer(host, this.tenancy.look());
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
