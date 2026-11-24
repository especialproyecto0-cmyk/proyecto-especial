import { describe, it, expect } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { SecurityCodeGuard } from './security-code.guard.js';
import { SecurityCodeService } from './security-code.service.js';
import { LEGACY_SECURITY_CODE } from './campaign.entity.js';
import type { TenancyService } from './tenancy.service.js';
import { tenantStorage } from './tenant-context.js';

// Borrar historial (notas, asignaciones, decisiones de fotos, personas sin
// uso) pide el código de seguridad de la campaña, como los demás borrados.

function context(
  body: unknown,
  headers: Record<string, string> = {},
): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ body, headers }) }),
  } as unknown as ExecutionContext;
}

const tenancy = {
  currentSecurityCode: () => '445566',
  currentCampaignId: () => 7,
} as unknown as TenancyService;

describe('SecurityCodeGuard', () => {
  it('deja pasar con el código de la campaña', async () => {
    await expect(
      new SecurityCodeGuard(tenancy).canActivate(
        context({ specialCode: '445566' }),
      ),
    ).resolves.toBe(true);
  });

  it('rechaza sin código, con uno equivocado o con el de otra campaña', async () => {
    const guard = new SecurityCodeGuard(tenancy);
    for (const body of [
      undefined,
      {},
      { specialCode: '' },
      { specialCode: '111111' },
      { specialCode: LEGACY_SECURITY_CODE },
    ]) {
      await expect(guard.canActivate(context(body))).rejects.toThrow(
        'Código de seguridad incorrecto',
      );
    }
  });

  it('en una subida de archivo lo lee del encabezado X-Security-Code', async () => {
    const guard = new SecurityCodeGuard(tenancy);
    await expect(
      guard.canActivate(context(undefined, { 'x-security-code': '445566' })),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(context(undefined, { 'x-security-code': '111111' })),
    ).rejects.toThrow('Código de seguridad incorrecto');
  });

  it('sin campañas usa el código de siempre', async () => {
    const guard = new SecurityCodeGuard();
    await expect(
      guard.canActivate(context({ specialCode: LEGACY_SECURITY_CODE })),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(context({ specialCode: '445566' })),
    ).rejects.toThrow();
  });

  it('con el servicio del código: cuenta los intentos y al 5.º malo hace esperar (hallazgo n.º 15)', async () => {
    const guard = new SecurityCodeGuard(tenancy, new SecurityCodeService(tenancy));
    const asAdmin = <T>(fn: () => Promise<T>) =>
      tenantStorage.run({ campaignId: 7, dataSource: {} as never, user: { username: 'admin.guardia', role: 'admin' } }, fn);
    for (let i = 0; i < 4; i++) {
      await expect(asAdmin(() => guard.canActivate(context({ specialCode: '111111' })))).rejects.toMatchObject({ status: 400 });
    }
    await expect(asAdmin(() => guard.canActivate(context({ specialCode: '111111' })))).rejects.toMatchObject({ status: 429 });
    // En espera, ni el bueno pasa
    await expect(asAdmin(() => guard.canActivate(context({ specialCode: '445566' })))).rejects.toMatchObject({ status: 429 });
  });
});
