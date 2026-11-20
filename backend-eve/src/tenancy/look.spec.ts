import { describe, it, expect, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { cleanDiscreetName, cleanNeutralHost, discreetManifest, isNeutralHost, lookAnswer, lookFromCampaigns, userLook, type PlatformLook } from './look.js';
import { originAllowed } from '../shared/cors-origins.js';
import { campaignForUser, campaignInfo } from '../auth/auth.service.js';
import { LookController } from './look.controller.js';
import { PlatformService } from '../platform/platform.service.js';
import type { Campaign } from './campaign.entity.js';

// Modo discreto (docs/adr/0011 y 0015): uno solo para toda la app; prendido, nadie ve el nombre EVE
const ON: PlatformLook = { discreet: true, discreetName: null, neutralHost: 'registro.com' };
const OFF: PlatformLook = { discreet: false, discreetName: 'Agenda Sur', neutralHost: 'registro.com' };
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

describe('lo que recibe la app de quien entra (va con su campaña)', () => {
  it('apagado: nada de nombre ni dirección neutra, aunque se haya escrito un nombre', () => {
    expect(userLook(OFF)).toEqual({ discreet: false, discreetName: null, neutralHost: null });
    expect(userLook(undefined)).toEqual({ discreet: false, discreetName: null, neutralHost: null });
    expect(campaignForUser(campaign(), OFF)).toEqual({
      id: 3,
      name: 'Edil Carlos Ruiz',
      type: 'edil',
      discreet: false,
      discreetName: null,
      neutralHost: null,
    });
  });

  it('prendido: el nombre («Registro» si va vacío) y la dirección neutra, en cualquier campaña', () => {
    expect(campaignForUser(campaign(), ON)).toMatchObject({ discreet: true, discreetName: 'Registro', neutralHost: 'registro.com' });
    expect(campaignForUser(campaign({ id: 9, name: 'Otra' }), { ...ON, discreetName: 'Agenda Sur' })).toMatchObject({
      id: 9,
      discreet: true,
      discreetName: 'Agenda Sur',
    });
    // Lo de antes por campaña ya no cuenta
    expect(campaignForUser(campaign({ discreet: true, discreetName: 'Vieja' }), OFF)).toMatchObject({ discreet: false, discreetName: null });
    expect(campaignInfo(campaign({ discreet: true }))).toEqual({ id: 3, name: 'Edil Carlos Ruiz', type: 'edil' });
  });

  it('la primera vez: si alguna campaña estaba discreta, queda prendido para todas', () => {
    expect(lookFromCampaigns([campaign(), campaign()])).toEqual({ discreet: false, discreetName: null });
    expect(lookFromCampaigns([campaign(), campaign({ discreet: true })])).toEqual({ discreet: true, discreetName: null });
    expect(lookFromCampaigns([campaign({ discreet: true }), campaign({ discreet: true, discreetName: 'Agenda Sur' })])).toEqual({
      discreet: true,
      discreetName: 'Agenda Sur',
    });
    // Un nombre de una campaña que no estaba discreta no se toma
    expect(lookFromCampaigns([campaign({ discreetName: 'Suelto' }), campaign({ discreet: true })])).toEqual({ discreet: true, discreetName: null });
    expect(lookFromCampaigns([])).toEqual({ discreet: false, discreetName: null });
  });

  it('el manifiesto de la app instalada con nombre propio, todo en la dirección de las pantallas', () => {
    const m = discreetManifest('https://registro.com', 'Agenda Sur');
    expect(m).toMatchObject({ name: 'Agenda Sur', short_name: 'Agenda Sur', start_url: 'https://registro.com/', scope: 'https://registro.com/' });
    expect(m.icons.every((i) => i.src.startsWith('https://registro.com/neutral/'))).toBe(true);
    expect(JSON.stringify(m)).not.toMatch(/EVE/);
  });
});

describe('LookController (sin sesión)', () => {
  let look: PlatformLook = OFF;
  const tenancy = { look: () => look, neutralHost: () => look.neutralHost };
  const controller = new LookController(tenancy as never);

  it('apagado: neutra solo desde la dirección neutra, sin nombre y sin contar cuál es', () => {
    look = OFF;
    expect(controller.look('registro.com')).toEqual({ neutral: true, discreet: false, name: null });
    expect(controller.look('eve-sigma-five.vercel.app')).toEqual({ neutral: false, discreet: false, name: null });
    expect(lookAnswer('registro.com', undefined)).toEqual({ neutral: false, discreet: false, name: null });
  });

  it('prendido: neutra desde cualquier dirección, con el nombre', () => {
    look = { ...ON, discreetName: 'Agenda Sur' };
    expect(controller.look('eve-sigma-five.vercel.app')).toEqual({ neutral: true, discreet: true, name: 'Agenda Sur' });
    expect(controller.look(undefined)).toEqual({ neutral: true, discreet: true, name: 'Agenda Sur' });
    look = ON;
    expect(controller.look('localhost')).toEqual({ neutral: true, discreet: true, name: 'Registro' });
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

describe('PlatformService: el modo discreto de toda la app lo maneja el Super Admin', () => {
  function build() {
    const stored = campaign();
    let look: PlatformLook = { discreet: false, discreetName: null, neutralHost: 'registro.com' };
    const tenancy = {
      findCampaign: () => stored,
      createCampaign: vi.fn().mockResolvedValue(stored),
      updateCampaign: vi.fn().mockImplementation((_id: number, patch: Partial<Campaign>) => Promise.resolve(Object.assign(stored, patch))),
      securityCodeOf: () => '000000',
      look: () => look,
      neutralHost: () => 'registro.com',
      setNeutralHost: vi.fn().mockImplementation((h: string | null) => Promise.resolve(h)),
      setDiscreet: vi.fn().mockImplementation((patch: Partial<PlatformLook>) => Promise.resolve((look = { ...look, ...patch }))),
      run: (_id: number, fn: () => unknown) => fn(),
    };
    const users = { createCampaignAdmin: vi.fn().mockResolvedValue({ username: 'a', password: 'b' }) };
    const service = new PlatformService(tenancy as never, {} as never, {} as never, users as never, {} as never, {} as never, {} as never);
    return { service, tenancy };
  }

  it('prenderlo para toda la app y cambiarle el nombre', async () => {
    const { service, tenancy } = build();
    expect(service.discreetMode()).toEqual({ discreet: false, discreetName: null, neutralHost: 'registro.com' });
    expect(await service.setDiscreetMode({ discreet: true })).toEqual({ discreet: true, discreetName: null, neutralHost: 'registro.com' });
    expect(tenancy.setDiscreet).toHaveBeenLastCalledWith({ discreet: true });
    expect(await service.setDiscreetMode({ discreetName: ' Agenda   Sur ' })).toMatchObject({ discreet: true, discreetName: 'Agenda Sur' });
    expect(await service.setDiscreetMode({ discreetName: '' })).toMatchObject({ discreetName: null });
    await expect(service.setDiscreetMode({ discreetName: 'EVE' })).rejects.toThrow('no puede decir EVE');
    await expect(service.setDiscreetMode({ discreet: 'sí' })).rejects.toThrow(BadRequestException);
    expect(await service.setDiscreetMode({ discreet: false })).toMatchObject({ discreet: false });
  });

  it('las campañas ya no tienen modo discreto propio: al crearla o cambiarla no se toca', async () => {
    const { service, tenancy } = build();
    await service.createCampaign({ name: 'Edil', type: 'edil', adminFirstName: 'Ana', adminLastName: 'Ruiz', discreet: true } as never);
    // La verificación en dos pasos del Admin sale prendida en las campañas nuevas (punto 48)
    expect(tenancy.updateCampaign).toHaveBeenCalledWith(3, { adminTwoFactor: true });
    await service.updateCampaign(3, { name: 'Edil Sur', discreet: true } as never);
    expect(tenancy.updateCampaign).toHaveBeenLastCalledWith(3, { name: 'Edil Sur' });
    expect(tenancy.setDiscreet).not.toHaveBeenCalled();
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
