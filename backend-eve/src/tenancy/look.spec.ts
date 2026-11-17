import { describe, it, expect, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { campaignLook, cleanDiscreetName, cleanNeutralHost, discreetManifest, isNeutralHost } from './look.js';
import { originAllowed } from '../shared/cors-origins.js';
import { campaignForUser, campaignInfo } from '../auth/auth.service.js';
import { LookController } from './look.controller.js';
import { PlatformService } from '../platform/platform.service.js';
import type { Campaign } from './campaign.entity.js';

// Modo discreto (docs/adr/0011): la gente de fuera no ve el nombre EVE
const campaign = (over: Partial<Campaign> = {}) => ({ id: 3, name: 'Edil Carlos Ruiz', type: 'edil', discreet: false, discreetName: null, ...over }) as Campaign;

describe('el nombre que ve la gente', () => {
  it('vacío es el de siempre; se limpia de espacios de más', () => {
    expect(cleanDiscreetName(undefined)).toBeNull();
    expect(cleanDiscreetName('   ')).toBeNull();
    expect(cleanDiscreetName('  Agenda   Sur ')).toBe('Agenda Sur');
    expect(cleanDiscreetName('Registro (Norte)')).toBe('Registro (Norte)');
  });

  it('no puede decir EVE, ni ser muy largo, ni traer signos raros', () => {
    expect(() => cleanDiscreetName('EVE Sur')).toThrow(BadRequestException);
    expect(() => cleanDiscreetName('mi eve')).toThrow('no puede decir EVE');
    expect(cleanDiscreetName('Eventos Sur')).toBe('Eventos Sur');
    expect(() => cleanDiscreetName('x'.repeat(31))).toThrow('hasta 30');
    expect(() => cleanDiscreetName('<script>')).toThrow('solo puede tener');
  });
});

describe('la dirección neutra', () => {
  it('queda solo el dominio, en minúsculas, sin https, www ni barra', () => {
    expect(cleanNeutralHost('https://www.Registro-Sur.com/entrar')).toBe('registro-sur.com');
    expect(cleanNeutralHost(' registro.co ')).toBe('registro.co');
    expect(cleanNeutralHost('')).toBeNull();
    expect(() => cleanNeutralHost('no es un dominio')).toThrow('Escribe solo el dominio');
    expect(() => cleanNeutralHost('localhost')).toThrow(BadRequestException);
  });

  it('con o sin www., y sin dirección neutra nada es neutro', () => {
    expect(isNeutralHost('registro.com', 'registro.com')).toBe(true);
    expect(isNeutralHost('WWW.registro.com', 'registro.com')).toBe(true);
    expect(isNeutralHost('eve-sigma-five.vercel.app', 'registro.com')).toBe(false);
    expect(isNeutralHost('registro.com', null)).toBe(false);
    expect(isNeutralHost(undefined, 'registro.com')).toBe(false);
  });

  it('puede llamar al servidor, además de las de CORS_ORIGIN', () => {
    const env = ['https://eve-sigma-five.vercel.app'];
    expect(originAllowed('https://eve-sigma-five.vercel.app', env, null)).toBe(true);
    expect(originAllowed('https://registro.com', env, 'registro.com')).toBe(true);
    expect(originAllowed('https://www.registro.com', env, 'registro.com')).toBe(true);
    expect(originAllowed('http://registro.com', env, 'registro.com')).toBe(false);
    expect(originAllowed('https://otra.com', env, 'registro.com')).toBe(false);
    expect(originAllowed('https://registro.com', env, null)).toBe(false);
    expect(originAllowed(undefined, env, null)).toBe(true);
  });
});

describe('lo que recibe la app de la campaña', () => {
  it('sin modo discreto: nada de nombre ni dirección neutra', () => {
    expect(campaignLook(campaign(), 'registro.com')).toEqual({ discreet: false, discreetName: null, neutralHost: null });
    expect(campaignForUser(campaign(), 'registro.com')).toEqual({
      id: 3,
      name: 'Edil Carlos Ruiz',
      type: 'edil',
      discreet: false,
      discreetName: null,
      neutralHost: null,
    });
  });

  it('discreta: el nombre («Registro» si va vacío) y la dirección neutra', () => {
    expect(campaignInfo(campaign({ discreet: true }))).toMatchObject({ discreet: true, discreetName: 'Registro' });
    expect(campaignInfo(campaign({ discreet: true }))).not.toHaveProperty('neutralHost');
    expect(campaignForUser(campaign({ discreet: true, discreetName: 'Agenda Sur' }), 'registro.com')).toMatchObject({
      discreet: true,
      discreetName: 'Agenda Sur',
      neutralHost: 'registro.com',
    });
    // Apagado, el nombre que se escribió se guarda pero no se manda
    expect(campaignLook(campaign({ discreetName: 'Agenda Sur' }), 'registro.com').discreetName).toBeNull();
  });

  it('el manifiesto de la app instalada con nombre propio, todo en la dirección de las pantallas', () => {
    const m = discreetManifest('https://registro.com', 'Agenda Sur');
    expect(m).toMatchObject({ name: 'Agenda Sur', short_name: 'Agenda Sur', start_url: 'https://registro.com/', scope: 'https://registro.com/' });
    expect(m.icons.every((i) => i.src.startsWith('https://registro.com/neutral/'))).toBe(true);
    expect(JSON.stringify(m)).not.toMatch(/EVE/);
  });
});

describe('LookController (sin sesión)', () => {
  const tenancy = { neutralHost: () => 'registro.com' };
  const controller = new LookController(tenancy as never);

  it('solo dice si la dirección es la neutra, sin contar cuál es', () => {
    expect(controller.look('registro.com')).toEqual({ neutral: true });
    expect(controller.look('eve-sigma-five.vercel.app')).toEqual({ neutral: false });
  });

  it('el manifiesto sale para la dirección que lo pide, si puede llamar', () => {
    const res = { type: vi.fn().mockReturnThis(), set: vi.fn().mockReturnThis(), send: vi.fn() };
    controller.manifest('Agenda Sur', 'https://registro.com', res as never);
    expect(res.type).toHaveBeenCalledWith('application/manifest+json');
    expect(JSON.parse(res.send.mock.calls[0][0])).toMatchObject({ name: 'Agenda Sur', start_url: 'https://registro.com/' });
    // Una dirección que no puede llamar: el de la dirección neutra
    controller.manifest(undefined, 'https://otra.com', res as never);
    expect(JSON.parse(res.send.mock.calls[1][0])).toMatchObject({ name: 'Registro', start_url: 'https://registro.com/' });
  });
});

describe('PlatformService: el modo discreto lo maneja el Super Admin', () => {
  function build() {
    const stored = campaign();
    const tenancy = {
      findCampaign: () => stored,
      createCampaign: vi.fn().mockResolvedValue(stored),
      updateCampaign: vi.fn().mockImplementation((_id: number, patch: Partial<Campaign>) => Promise.resolve(Object.assign(stored, patch))),
      securityCodeOf: () => '000000',
      neutralHost: () => 'registro.com',
      setNeutralHost: vi.fn().mockImplementation((h: string | null) => Promise.resolve(h)),
      run: (_id: number, fn: () => unknown) => fn(),
    };
    const users = { createCampaignAdmin: vi.fn().mockResolvedValue({ username: 'a', password: 'b' }) };
    const service = new PlatformService(tenancy as never, {} as never, {} as never, users as never, {} as never, {} as never, {} as never);
    return { service, tenancy };
  }

  it('prenderlo y cambiar el nombre en una campaña', async () => {
    const { service, tenancy } = build();
    const result = await service.updateCampaign(3, { discreet: true, discreetName: ' Agenda Sur ' });
    expect(tenancy.updateCampaign).toHaveBeenCalledWith(3, { discreet: true, discreetName: 'Agenda Sur' });
    expect(result).toMatchObject({ discreet: true, discreetName: 'Agenda Sur' });
    await expect(service.updateCampaign(3, { discreetName: 'EVE' })).rejects.toThrow('no puede decir EVE');
  });

  it('crear la campaña ya discreta', async () => {
    const { service, tenancy } = build();
    await service.createCampaign({ name: 'Edil', type: 'edil', adminFirstName: 'Ana', adminLastName: 'Ruiz', discreet: true, discreetName: '' });
    // La verificación en dos pasos del Admin sale prendida en las campañas nuevas (punto 48)
    expect(tenancy.updateCampaign).toHaveBeenCalledWith(3, { discreet: true, discreetName: null, adminTwoFactor: true });
  });

  it('crear la campaña sin la verificación en dos pasos del Admin', async () => {
    const { service, tenancy } = build();
    await service.createCampaign({ name: 'Edil', type: 'edil', adminFirstName: 'Ana', adminLastName: 'Ruiz', adminTwoFactor: false });
    // Apagada es como nace la columna: no hay nada que guardar
    expect(tenancy.updateCampaign).not.toHaveBeenCalled();
  });

  it('la dirección neutra, limpia; vacía la quita', async () => {
    const { service, tenancy } = build();
    expect(await service.setNeutralAddress('https://Registro.com/')).toEqual({ neutralHost: 'registro.com' });
    expect(await service.setNeutralAddress('')).toEqual({ neutralHost: null });
    expect(tenancy.setNeutralHost).toHaveBeenLastCalledWith(null);
    expect(service.neutralAddress()).toEqual({ neutralHost: 'registro.com' });
  });
});
