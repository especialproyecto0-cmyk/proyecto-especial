import { Body, Controller, Get, Optional, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { ContactsService } from './contacts.service.js';
import { AffiliateRemovalsService } from '../affiliates/affiliate-removals.service.js';

// «Del Visor» (Validación del Admin): las personas que el Visor mandó desde sus Contactos para que
// entren como afiliados. El Admin agrega o no agrega, uno o varios a la vez (ver ADR 0009). Solo ve
// lo que el Visor le mandó; nada más de su libreta.
@Controller('visor-contacts')
// El RolesGuard mira el permiso de cada ruta (no el de la clase)
@UseGuards(JwtAuthGuard, RolesGuard)
export class VisorContactsController {
  constructor(
    private readonly contacts: ContactsService,
    @Optional() private readonly removals?: AffiliateRemovalsService,
  ) {}

  private who(req: any): Promise<string> {
    return this.removals?.whoName(req?.user) ?? Promise.resolve(String(req?.user?.username ?? 'Admin'));
  }

  // El número del menú (la opción solo sale con alguno)
  @Roles('admin')
  @Get('count')
  async count() {
    return { pending: await this.contacts.pendingCount() };
  }

  @Roles('admin')
  @Get()
  list(@Query() query: Record<string, unknown>) {
    return this.contacts.pending(query);
  }

  // body: { items: [{ id, leaderCedula }] } — cada uno con su líder (el del Visor o el que cambió el Admin)
  @Roles('admin')
  @Post('add')
  async add(@Body() body: Record<string, unknown>, @Req() req: any) {
    return this.contacts.add(body, await this.who(req));
  }

  // body: { ids, reason, note }
  @Roles('admin')
  @Post('reject')
  async reject(@Body() body: Record<string, unknown>, @Req() req: any) {
    return this.contacts.reject(body, await this.who(req));
  }
}
