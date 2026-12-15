import { describe, it, expect, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import {
  cleanDiscreetName,
  cleanIconUpload,
  cleanNeutralHost,
  discreetManifest,
  iconFileSize,
  isNeutralHost,
  isPngOfSize,
  lookAnswer,
  lookFromCampaigns,
  publicBase,
  userLook,
  type PlatformLook,
} from './look.js';
import { originAllowed } from '../shared/cors-origins.js';
import { campaignForUser, campaignInfo } from '../auth/auth.service.js';
import { LookController } from './look.controller.js';
import { PlatformService } from '../platform/platform.service.js';
import type { Campaign } from './campaign.entity.js';

// Modo discreto (docs/adr/0011 y 0015): uno solo para toda la app; prendido, nadie ve el nombre EVE
const BASE = { bare: false, icon: null, iconBase: null };
const ON: PlatformLook = { ...BASE, discreet: true, discreetName: null, neutralHost: 'registro.com' };
const OFF: PlatformLook = { ...BASE, discreet: false, discreetName: 'Agenda Sur', neutralHost: 'registro.com' };
const NO_LOOK = {
  discreet: false,
  discreetName: null,
  neutralHost: null,
  discreetBare: false,
  discreetIcon: null,
  discreetPhrase: null,
  discreetColor: null,
  discreetBackground: null,
  neutralWords: null,
  neutralWordsOn: false,
  neutralWordsPlan: null,
};
// Lo de la entrada con el modo apagado o sin frase, color ni fondo (punto 94)
const NO_DRESS = { phrase: null, color: null, background: null };
// Un PNG de px × px «de mentira»: la firma y el encabezado bastan para la revisión
const png = (px: number, extra = 0) => {
  const buf = Buffer.alloc(33 + extra);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'latin1');
  buf.writeUInt32BE(px, 16);
  buf.writeUInt32BE(px, 20);
  return buf;
};
const images = (over: Record<string, string> = {}) => ({
  '64': png(64).toString('base64'),
  '180': png(180).toString('base64'),
  '192': png(192).toString('base64'),
  '512': png(512).toString('base64'),
  maskable: png(512).toString('base64'),
  ...over,
});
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
    expect(userLook(OFF)).toEqual(NO_LOOK);
    expect(userLook(undefined)).toEqual(NO_LOOK);
    // Apagado, «sin nada» y el ícono no se mandan
    expect(userLook({ ...OFF, bare: true, icon: { id: 'hoja', color: '#2f6f4e', v: 3 } })).toEqual(NO_LOOK);
    expect(campaignForUser(campaign(), OFF)).toEqual({ id: 3, name: 'Edil Carlos Ruiz', type: 'edil', censusEnabled: true, ...NO_LOOK });
  });

  it('prendido: el nombre («Registro» si va vacío) y la dirección neutra, en cualquier campaña', () => {
    expect(campaignForUser(campaign(), ON)).toMatchObject({ discreet: true, discreetName: 'Registro', neutralHost: 'registro.com' });
    // «Sin nada» y la versión del ícono, para que la app los pinte
    expect(userLook({ ...ON, bare: true, icon: { id: 'hoja', color: '#2f6f4e', v: 3 } })).toMatchObject({ discreetBare: true, discreetIcon: 3 });
    expect(campaignForUser(campaign({ id: 9, name: 'Otra' }), { ...ON, discreetName: 'Agenda Sur' })).toMatchObject({
      id: 9,
      discreet: true,
      discreetName: 'Agenda Sur',
    });
    // Lo de antes por campaña ya no cuenta
    expect(campaignForUser(campaign({ discreet: true, discreetName: 'Vieja' }), OFF)).toMatchObject({ discreet: false, discreetName: null });
    expect(campaignInfo(campaign({ discreet: true }))).toEqual({ id: 3, name: 'Edil Carlos Ruiz', type: 'edil', censusEnabled: true });
  });

  // Punto 67: la app sabe si la campaña tiene el cruce con el censo (el «sigo aquí» lo trae)
  it('dice si la campaña está sin censo', () => {
    expect(campaignInfo(campaign({ censusEnabled: false }))).toMatchObject({ censusEnabled: false });
    expect(campaignForUser(campaign({ censusEnabled: false }), OFF)).toMatchObject({ censusEnabled: false });
    expect(campaignInfo(campaign({ censusEnabled: true }))).toMatchObject({ censusEnabled: true });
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
    const off = { discreet: false, name: null, bare: false, icon: null, ...NO_DRESS };
    expect(controller.look('registro.com')).toEqual({ ...off, neutral: true });
    expect(controller.look('eve-sigma-five.vercel.app')).toEqual({ ...off, neutral: false });
    expect(lookAnswer('registro.com', undefined)).toEqual({ ...off, neutral: false });
  });

  it('prendido: neutra desde cualquier dirección, con el nombre', () => {
    look = { ...ON, discreetName: 'Agenda Sur' };
    const on = { neutral: true, discreet: true, name: 'Agenda Sur', bare: false, icon: null, ...NO_DRESS };
    expect(controller.look('eve-sigma-five.vercel.app')).toEqual(on);
    expect(controller.look(undefined)).toEqual(on);
    look = { ...ON, bare: true, icon: { id: 'propio', color: null, v: 7 } };
    expect(controller.look('localhost')).toEqual({ neutral: true, discreet: true, name: 'Registro', bare: true, icon: 7, ...NO_DRESS });
  });

  it('el manifiesto sale para la dirección que lo pide, si puede llamar', () => {
    const res = { type: vi.fn().mockReturnThis(), set: vi.fn().mockReturnThis(), send: vi.fn() };
    controller.manifest('Agenda Sur', undefined, 'https://registro.com', res as never);
    expect(res.type).toHaveBeenCalledWith('application/manifest+json');
    expect(JSON.parse(res.send.mock.calls[0][0])).toMatchObject({ name: 'Agenda Sur', start_url: 'https://registro.com/' });
    // Si el navegador no lo dice, lo dice la app en la dirección del archivo (from)
    controller.manifest(undefined, 'https://registro.com', undefined, res as never);
    expect(JSON.parse(res.send.mock.calls[1][0])).toMatchObject({ name: 'Registro', start_url: 'https://registro.com/' });
  });

  // Hallazgo n.º 39: sin saber desde qué dirección de la app se pide, no se arma (antes salía la dirección neutra)
  it('desde una dirección que no es de la app, o sin decirla, no sale (y no cuenta la dirección neutra)', () => {
    const res = { type: vi.fn().mockReturnThis(), set: vi.fn().mockReturnThis(), send: vi.fn() };
    expect(() => controller.manifest('Agenda Sur', undefined, undefined, res as never)).toThrow(BadRequestException);
    expect(() => controller.manifest('Agenda Sur', undefined, 'https://otra.com', res as never)).toThrow(BadRequestException);
    expect(() => controller.manifest('Agenda Sur', 'https://otra.com', 'null', res as never)).toThrow(BadRequestException);
    expect(res.send).not.toHaveBeenCalled();
  });
});

describe('el ícono que ve la gente (punto 63)', () => {
  it('solo PNG del tamaño justo, sin pasarse de peso', () => {
    expect(isPngOfSize(png(192), 192)).toBe(true);
    expect(isPngOfSize(png(192), 512)).toBe(false);
    expect(isPngOfSize(Buffer.from('<svg onload="x()"></svg>'), 192)).toBe(false);
    const ok = cleanIconUpload({ id: 'hoja', color: '#2F6F4E', images: images() });
    expect(ok.id).toBe('hoja');
    expect(ok.color).toBe('#2f6f4e');
    expect([...ok.images.keys()].sort()).toEqual(['180', '192', '512', '64', 'maskable']);
    // El propio no lleva color
    expect(cleanIconUpload({ id: 'propio', color: '#123456', images: images() }).color).toBeNull();
  });

  it('rechaza lo que no es de la galería, un color raro, imágenes que faltan o no son PNG, o muy pesadas', () => {
    expect(() => cleanIconUpload({ id: 'eve', color: '#2f6f4e', images: images() })).toThrow('galería');
    expect(() => cleanIconUpload({ id: 'hoja', color: 'red', images: images() })).toThrow('color');
    const { maskable: _m, ...partial } = images();
    expect(() => cleanIconUpload({ id: 'hoja', color: '#2f6f4e', images: partial })).toThrow('Faltan');
    expect(() => cleanIconUpload({ id: 'hoja', color: '#2f6f4e', images: images({ '64': png(32).toString('base64') }) })).toThrow('no salieron bien');
    expect(() => cleanIconUpload({ id: 'hoja', color: '#2f6f4e', images: images({ '64': png(64, 90_000).toString('base64') }) })).toThrow('pesa demasiado');
    expect(() => cleanIconUpload({ id: 'hoja', color: '#2f6f4e', images: images({ '64': 'no es <base64>' }) })).toThrow(BadRequestException);
  });

  it('solo los archivos de los tamaños conocidos, y la dirección pública del servidor', () => {
    expect(iconFileSize('192.png')).toBe('192');
    expect(iconFileSize('maskable.png')).toBe('maskable');
    expect(iconFileSize('../platform_settings')).toBeNull();
    expect(iconFileSize('193.png')).toBeNull();
    expect(publicBase('https', 'api.registro.com')).toBe('https://api.registro.com');
    expect(publicBase('https,http', 'api.registro.com, otra')).toBe('https://api.registro.com');
    expect(publicBase('http', 'localhost:3000')).toBe('http://localhost:3000');
    expect(publicBase('javascript', 'x')).toBeNull();
    expect(publicBase('https', 'a/b')).toBeNull();
  });

  it('el manifiesto con el ícono propio lo lleva al lado (direcciones relativas a él)', () => {
    const m = discreetManifest('https://registro.com', 'Agenda Sur', 4);
    expect(m.icons.map((i) => i.src)).toEqual(['icon/192.png?v=4', 'icon/512.png?v=4', 'icon/maskable.png?v=4']);
    expect(discreetManifest('https://registro.com', 'Agenda Sur').icons[0].src).toBe('https://registro.com/neutral/icon-192.png');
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
      storedSecurityCode: () => '000000',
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
    const dress = { color: 'azul', background: 'gris' };
    expect(service.discreetMode()).toEqual({ discreet: false, discreetName: null, neutralHost: 'registro.com', ...dress });
    expect(await service.setDiscreetMode({ discreet: true })).toEqual({ discreet: true, discreetName: null, neutralHost: 'registro.com', ...dress });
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

describe('LookController: las imágenes del ícono (sin sesión)', () => {
  function build(v: number | null) {
    const tenancy = {
      look: () => ({ ...ON, icon: v === null ? null : { id: 'hoja', color: '#2f6f4e', v } }),
      iconPng: vi.fn((size: string) => Promise.resolve(v === null ? null : png(size === '64' ? 64 : 192))),
    };
    const res = { type: vi.fn().mockReturnThis(), set: vi.fn().mockReturnThis(), send: vi.fn() };
    return { controller: new LookController(tenancy as never), tenancy, res };
  }

  it('sale como PNG y, con la versión de hoy, se guarda para siempre en el navegador', async () => {
    const { controller, res } = build(5);
    await controller.icon('192.png', '5', res as never);
    expect(res.type).toHaveBeenCalledWith('image/png');
    expect(res.set).toHaveBeenCalledWith('X-Content-Type-Options', 'nosniff');
    expect(res.set).toHaveBeenCalledWith('Cache-Control', 'public, max-age=31536000, immutable');
    await controller.icon('192.png', '4', res as never);
    expect(res.set).toHaveBeenLastCalledWith('Cache-Control', 'public, max-age=60');
  });

  it('sin ícono propio, o un archivo que no es de los nuestros: no existe', async () => {
    const { controller, res, tenancy } = build(null);
    await expect(controller.icon('192.png', '1', res as never)).rejects.toThrow('No hay ícono');
    const other = build(5);
    await expect(other.controller.icon('x.svg', '5', other.res as never)).rejects.toThrow('No hay ícono');
    expect(other.tenancy.iconPng).not.toHaveBeenCalled();
    expect(tenancy.iconPng).toHaveBeenCalledWith('192');
  });
});
