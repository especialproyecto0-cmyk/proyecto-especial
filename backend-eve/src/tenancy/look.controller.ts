import { BadRequestException, Controller, Get, Headers, NotFoundException, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { TenancyService } from './tenancy.service.js';
import { DEFAULT_DISCREET_NAME, cleanDiscreetName, discreetManifest, iconFileSize, lookAnswer } from './look.js';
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

  // GET /look/manifest.webmanifest?name=…&from=… — la app instalada con el nombre
  // propio de una campaña discreta (la de «Registro» es un archivo fijo de las
  // pantallas). La pide el navegador desde la dirección de las pantallas: lo dice
  // él (origin) o la app en la dirección del archivo (from). Tiene que ser una
  // dirección de la app; si no se sabe, no se arma, y así no le cuenta a nadie
  // cuál es la dirección neutra (antes la ponía de respaldo; hallazgo n.º 39).
  @Get('manifest.webmanifest')
  manifest(
    @Query('name') name: unknown,
    @Query('from') fromQuery: unknown,
    @Headers('origin') origin: string | undefined,
    @Res() res: Response,
  ) {
    const iconV = this.tenancy.look().discreet ? (this.tenancy.look().icon?.v ?? null) : null;
    const neutralHost = this.tenancy.neutralHost();
    const ours = (value: unknown): value is string =>
      typeof value === 'string' && value !== 'null' && originAllowed(value, corsOrigins(process.env.CORS_ORIGIN), neutralHost);
    const from = ours(origin) ? origin : ours(fromQuery) ? fromQuery : null;
    if (!from) throw new BadRequestException('No se sabe desde qué dirección se pidió');
    const body = discreetManifest(from, cleanDiscreetName(name) ?? DEFAULT_DISCREET_NAME, iconV);
    res.type('application/manifest+json').set('Cache-Control', 'public, max-age=3600').send(JSON.stringify(body));
  }

  // GET /look/icon/192.png?v=… — una imagen del ícono que escogió el Super Admin (punto 63). Con la
  // versión de hoy se guarda para siempre en el navegador (la versión cambia con cada ícono nuevo).
  @Get('icon/:file')
  async icon(@Param('file') file: string, @Query('v') v: unknown, @Res() res: Response) {
    const size = iconFileSize(file);
    const png = size ? await this.tenancy.iconPng(size) : null;
    if (!png) throw new NotFoundException('No hay ícono');
    const current = String(this.tenancy.look().icon?.v ?? '') === String(v ?? '');
    res
      .type('image/png')
      .set('X-Content-Type-Options', 'nosniff')
      .set('Cache-Control', current ? 'public, max-age=31536000, immutable' : 'public, max-age=60')
      .send(png);
  }
}
