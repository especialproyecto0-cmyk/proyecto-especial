import { Controller, Get, Post, Body, Query, UseGuards, BadRequestException } from '@nestjs/common';
import { TransportService, TransportScope } from './transport.service.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';

function parseScope(raw: string | undefined): TransportScope {
  if (raw !== 'leader' && raw !== 'coordinator') {
    throw new BadRequestException('scope debe ser "leader" o "coordinator"');
  }
  return raw;
}

function parseCedula(raw: string | undefined): string {
  if (!raw) {
    throw new BadRequestException('Falta la cédula del líder o coordinador');
  }
  return raw;
}

// Piloto de "¿necesita transporte?" — solo Admin por ahora, mientras se prueba
// con un Líder/Coordinador puntual antes de pensar en hacerlo para todos.
// Visor SÍ puede consultar (ver el reporte y el estado), pero nunca disparar
// un cálculo de distancias — eso cuesta dinero real (API de Google Maps) y lo
// dispara Jorge a propósito, por eso esos dos POST se quedan admin-only.
@Controller('transport')
@UseGuards(JwtAuthGuard, RolesGuard)
export class TransportController {
  constructor(private readonly service: TransportService) {}

  @Get('report')
  @Roles('admin', 'viewer')
  getReport(@Query('scope') scope: string, @Query('cedula') cedula: string) {
    return this.service.getTransportReport(parseScope(scope), parseCedula(cedula));
  }

  @Get('geocode-status')
  @Roles('admin', 'viewer')
  getGeocodeStatus(@Query('scope') scope: string, @Query('cedula') cedula: string) {
    return this.service.getGeocodeStatus(parseScope(scope), parseCedula(cedula));
  }

  // POST /transport/geocode   body: { scope, cedula }
  @Post('geocode')
  @Roles('admin')
  startGeocoding(@Body() body: { scope?: string; cedula?: string }) {
    return this.service.startGeocoding(parseScope(body?.scope), parseCedula(body?.cedula));
  }

  @Post('geocode-retry-failed')
  @Roles('admin')
  retryFailed(@Body() body: { scope?: string; cedula?: string }) {
    return this.service.retryFailedGeocodes(parseScope(body?.scope), parseCedula(body?.cedula));
  }
}
