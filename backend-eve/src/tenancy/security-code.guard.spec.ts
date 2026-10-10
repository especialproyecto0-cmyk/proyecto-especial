import { describe, it, expect } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { SecurityCodeGuard } from './security-code.guard.js';
import { LEGACY_SECURITY_CODE } from './campaign.entity.js';
import type { TenancyService } from './tenancy.service.js';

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
} as unknown as TenancyService;

describe('SecurityCodeGuard', () => {
  it('deja pasar con el código de la campaña', () => {
    expect(
      new SecurityCodeGuard(tenancy).canActivate(
        context({ specialCode: '445566' }),
      ),
    ).toBe(true);
  });

  it('rechaza sin código, con uno equivocado o con el de otra campaña', () => {
    const guard = new SecurityCodeGuard(tenancy);
    for (const body of [
      undefined,
      {},
      { specialCode: '' },
      { specialCode: '111111' },
      { specialCode: LEGACY_SECURITY_CODE },
    ]) {
      expect(() => guard.canActivate(context(body))).toThrow(
        'Código de seguridad incorrecto',
      );
    }
  });

  it('en una subida de archivo lo lee del encabezado X-Security-Code', () => {
    const guard = new SecurityCodeGuard(tenancy);
    expect(
      guard.canActivate(context(undefined, { 'x-security-code': '445566' })),
    ).toBe(true);
    expect(() =>
      guard.canActivate(context(undefined, { 'x-security-code': '111111' })),
    ).toThrow('Código de seguridad incorrecto');
  });

  it('sin campañas usa el código de siempre', () => {
    const guard = new SecurityCodeGuard();
    expect(
      guard.canActivate(context({ specialCode: LEGACY_SECURITY_CODE })),
    ).toBe(true);
    expect(() =>
      guard.canActivate(context({ specialCode: '445566' })),
    ).toThrow();
  });
});
