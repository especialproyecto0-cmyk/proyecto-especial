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
@Controller('transport')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class TransportController {
  constructor(private readonly service: TransportService) {}

  @Get('report')
  getReport(@Query('scope') scope: string, @Query('cedula') cedula: string) {
    return this.service.getTransportReport(parseScope(scope), parseCedula(cedula));
  }

  @Get('geocode-status')
  getGeocodeStatus(@Query('scope') scope: string, @Query('cedula') cedula: string) {
    return this.service.getGeocodeStatus(parseScope(scope), parseCedula(cedula));
  }

  // POST /transport/geocode   body: { scope, cedula }
  @Post('geocode')
  startGeocoding(@Body() body: { scope?: string; cedula?: string }) {
    return this.service.startGeocoding(parseScope(body?.scope), parseCedula(body?.cedula));
  }

  @Post('geocode-retry-failed')
  retryFailed(@Body() body: { scope?: string; cedula?: string }) {
    return this.service.retryFailedGeocodes(parseScope(body?.scope), parseCedula(body?.cedula));
  }
}
