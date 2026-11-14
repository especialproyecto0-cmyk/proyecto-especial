import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { schemaFor } from '../tenancy/entities.js';
import { GoogleUsageService } from './google-usage.service.js';
import { costUsd, monthOf } from './google-maps.rules.js';
import { runGoogleCheck } from './google-check.js';

// Super Admin › Google Maps: cómo se gasta (solo lo gratis o con tope), lo
// usado del mes, cada campaña (prendida, cada noche) y lo que se calculó.
@Controller('platform/google')
@UseGuards(JwtAuthGuard, RolesGuard)
export class GoogleMapsController {
  constructor(
    private readonly google: GoogleUsageService,
    private readonly tenancy: TenancyService,
    private readonly main: DataSource,
  ) {}

  @Get()
  @Roles('superadmin')
  async view() {
    const month = monthOf(new Date());
    const [settings, usage, byCampaign, runs] = await Promise.all([
      this.google.settings(),
      this.google.usage(month),
      this.google.usedByCampaign(month),
      this.google.runs(30),
    ]);
    await this.tenancy.refreshCampaigns();
    const campaigns = [];
    for (const c of this.tenancy.listCampaigns()) {
      const setting = await this.google.campaign(c.id);
      const measured: Array<{ n: number }> = await this.main
        .query(`SELECT count(*)::int AS n FROM ${schemaFor(c.id)}.affiliates WHERE "walkAt" IS NOT NULL`)
        .catch(() => [{ n: 0 }]);
      const used = byCampaign.get(c.id) ?? { geocodes: 0, routes: 0, costUsd: 0 };
      campaigns.push({ id: c.id, name: c.name, enabled: setting.enabled, nightly: setting.nightly, measured: Number(measured[0]?.n ?? 0), ...used });
    }
    return {
      month,
      mode: settings.mode,
      budgetUsd: settings.budgetUsd,
      free: this.google.limits.free,
      price: this.google.limits.price,
      used: { geocode: usage.geocode ?? 0, route: usage.route ?? 0 },
      spentUsd: costUsd(usage, this.google.limits),
      campaigns,
      runs,
    };
  }

  // PATCH /platform/google   body: { mode: 'free' | 'budget', budgetUsd }
  @Patch()
  @Roles('superadmin')
  async save(@Body() body: { mode?: unknown; budgetUsd?: unknown }) {
    await this.google.saveSettings(body ?? {});
    return this.view();
  }

  // POST /platform/google/test — «Probar Google» (punto 44): una consulta de cada
  // servicio (ubicar y medir el camino) y dice cuál funciona. Cuenta en lo usado
  // del mes como cualquier otra y queda en «Lo que se calculó».
  @Post('test')
  @HttpCode(200)
  @Roles('superadmin')
  async test(@Req() req: { user?: { username?: string } }) {
    const before = await this.google.spentUsd();
    const result = await runGoogleCheck({
      hasKey: Boolean(process.env.GOOGLE_MAPS_API_KEY),
      take: (kind, n) => this.google.take(kind, n),
      giveBack: (kind, n) => this.google.giveBack(kind, n),
    });
    const after = await this.google.spentUsd().catch(() => before);
    await this.google
      .record({
        campaignId: null,
        who: req.user?.username ?? 'Super Admin',
        kind: 'test',
        what: `Probar Google: ${result.lines.map((l) => `${l.service === 'geocode' ? 'ubicar' : 'camino'} ${l.ok ? 'funciona' : 'no funciona'}`).join(', ')}`,
        geocodes: result.geocodes,
        routes: result.routes,
        costUsd: Math.max(0, after - before),
      })
      .catch(() => undefined);
    return { lines: result.lines, testedAt: new Date().toISOString() };
  }

  // PATCH /platform/google/campaigns/:id   body: { enabled?, nightly? }
  @Patch('campaigns/:id')
  @Roles('superadmin')
  async saveCampaign(@Param('id', ParseIntPipe) id: number, @Body() body: { enabled?: unknown; nightly?: unknown }) {
    await this.google.saveCampaign(id, { enabled: body?.enabled, nightly: body?.nightly });
    return this.view();
  }
}
