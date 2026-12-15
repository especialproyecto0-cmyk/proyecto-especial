import { describe, it, expect } from 'vitest';
import { FORWARDED_MAX, clientConnection } from './client-connection.js';

// Como llega una petición
function request(
  headers: Record<string, string>,
  socket = '10.250.3.7',
): ReturnType<typeof clientConnection> {
  return clientConnection({ headers, socket: { remoteAddress: socket } });
}

// Como llega por el borde de Railway: "…, la persona, el borde" y X-Real-IP
function railway(person: string, edge = '34.1.2.3', before = '') {
  return request({
    'x-forwarded-for': `${before}${person}, ${edge}`,
    'x-real-ip': person,
  });
}

describe('Desde qué conexión llega un intento de entrar', () => {
  it('cuenta a la persona (antes del borde de Railway), y dice por dónde llegó', () => {
    const c = railway('181.50.1.2');
    expect(c.key).toMatch(/^ip:[0-9a-f]{32}$/);
    expect(c.mark).toBe(c.key?.slice(3, 9));
    expect(c.route).toBe('afuera › afuera › interna');
  });

  it('personas distintas, conexiones distintas', () => {
    expect(railway('181.50.1.2').key).not.toBe(railway('190.25.7.8').key);
  });

  it('la misma persona entrando por servidores distintos del borde: la misma conexión', () => {
    expect(railway('181.50.1.2', '34.1.2.3').key).toBe(
      railway('181.50.1.2', '34.9.8.7').key,
    );
  });

  it('dos personas entrando por el mismo servidor del borde no se mezclan (lo que pasaba antes)', () => {
    const edge = '34.1.2.3';
    expect(railway('181.50.1.2', edge).key).not.toBe(
      railway('190.25.7.8', edge).key,
    );
    // La marca que se cuenta es la de la persona, no la del borde
    expect(railway('181.50.1.2', edge).mark).not.toBe(
      railway(edge, '34.9.9.9').mark,
    );
  });

  it('lo que alguien invente a la izquierda no cuenta', () => {
    const real = railway('181.50.1.2').key;
    expect(railway('181.50.1.2', '34.1.2.3', '9.9.9.9, ').key).toBe(real);
    expect(railway('181.50.1.2', '34.1.2.3', 'basura, 10.0.0.1, ').key).toBe(
      real,
    );
  });

  // Hallazgo n.º 99: antes un X-Real-IP que no coincidía apagaba el límite por conexión. Si Railway dejara pasar
  // el que manda quien pide, cualquiera lo apagaba inventándolo. Ahora cuenta la pareja borde y persona.
  it('un X-Real-IP inventado no apaga el límite: cuenta la pareja borde y persona, nunca a otro ni al borde', () => {
    const forwarded = { 'x-forwarded-for': '181.50.1.2, 34.1.2.3' };
    const keys = ['9.9.9.9', '34.1.2.3', '9.9.9.9, 181.50.1.2', 'basura'].map(
      (realIp) => request({ ...forwarded, 'x-real-ip': realIp }).key,
    );
    keys.push(request(forwarded).key);
    expect(keys[0]).toMatch(/^ip:[0-9a-f]{32}$/);
    // Lo invente como lo invente, es la misma: los intentos se suman
    expect(new Set(keys).size).toBe(1);
    // No es la de nadie más: ni la del X-Real-IP inventado, ni la del borde
    expect(keys[0]).not.toBe(railway('9.9.9.9').key);
    expect(keys[0]).not.toBe(railway('34.1.2.3', '34.9.9.9').key);
    // Otra persona por el mismo borde, otra cuenta
    expect(keys[0]).not.toBe(
      request({
        'x-forwarded-for': '190.25.7.8, 34.1.2.3',
        'x-real-ip': '9.9.9.9',
      }).key,
    );
    expect(request(forwarded).detail).toMatch(
      /x-real-ip no coincide: cuenta la pareja borde y persona$/,
    );
  });

  // Hallazgo n.º 69: una lista enorme de direcciones se leía entera en cada intento de entrar
  it('de una lista enorme solo mira las últimas, y rápido', () => {
    const real = railway('181.50.1.2').key;
    const junk = Array.from(
      { length: 50_000 },
      (_, i) => `9.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`,
    ).join(', ');
    const started = performance.now();
    const c = railway('181.50.1.2', '34.1.2.3', `${junk}, `);
    expect(performance.now() - started).toBeLessThan(50);
    expect(c.key).toBe(real);
    expect(c.route.split(' › ')).toHaveLength(FORWARDED_MAX + 1);
    // Un X-Real-IP o un Cf-Connecting-IP enorme tampoco se parte entero
    const again = performance.now();
    const huge = request({
      'x-forwarded-for': '181.50.1.2, 34.1.2.3',
      'x-real-ip': `181.50.1.2, ${junk}`,
      'cf-connecting-ip': junk,
    });
    expect(performance.now() - again).toBeLessThan(50);
    expect(huge.key).toBe(real);
  });

  it('si Railway cambiara la forma (sin el borde), no le cuenta los intentos a lo inventable', () => {
    expect(
      request({ 'x-forwarded-for': '181.50.1.2', 'x-real-ip': '181.50.1.2' })
        .key,
    ).toBeNull();
    // Lo de la izquierda (9.9.9.9) lo pudo inventar quien pide: nunca se le cuentan a esa dirección
    const shifted = request({
      'x-forwarded-for': '9.9.9.9, 181.50.1.2',
      'x-real-ip': '181.50.1.2',
    }).key;
    expect(shifted).not.toBe(railway('9.9.9.9').key);
    expect(shifted).not.toBe(railway('9.9.9.9', '34.9.9.9').key);
  });

  it('si alguien se conecta directo (sin pasar por Railway), no se sabe aunque invente las dos cabeceras', () => {
    const forged = {
      'x-forwarded-for': '181.50.1.2',
      'x-real-ip': '181.50.1.2',
    };
    expect(request(forged, '200.1.1.1').key).toBeNull();
    expect(
      request(
        {
          'x-forwarded-for': '181.50.1.2, 34.1.2.3',
          'x-real-ip': '181.50.1.2',
        },
        '200.1.1.1',
      ).key,
    ).toBeNull();
  });

  it('sin ninguna dirección de afuera (como en local) no se sabe', () => {
    expect(request({}, '::1')).toEqual({
      key: null,
      mark: '',
      route: 'interna',
      detail: 'interna; señales: ninguna',
    });
    expect(request({}, '::ffff:127.0.0.1').key).toBeNull();
    expect(
      request({ 'x-forwarded-for': '192.168.1.20' }, '127.0.0.1').key,
    ).toBeNull();
  });

  it('algo ilegible donde debería estar el borde: no se sabe (no adivina)', () => {
    const c = request({
      'x-forwarded-for': '181.50.1.2, basura',
      'x-real-ip': '181.50.1.2',
    });
    expect(c.key).toBeNull();
    expect(c.route).toBe('afuera › ilegible › interna');
  });

  it('acepta la IP con puerto, entre corchetes o en forma IPv6 de una IPv4', () => {
    const real = railway('181.50.1.2').key;
    const as = (inForwarded: string) =>
      request({
        'x-forwarded-for': `${inForwarded}, 34.1.2.3`,
        'x-real-ip': '181.50.1.2',
      }).key;
    expect(as('181.50.1.2:5555')).toBe(real);
    expect(as('::ffff:181.50.1.2')).toBe(real);
    expect(
      request({
        'x-forwarded-for': '[2800:e2:1a00:1234::1]:443, 34.1.2.3',
        'x-real-ip': '2800:e2:1a00:1234::1',
      }).key,
    ).toBe(railway('2800:e2:1a00:1234::1').key);
  });

  it('IPv6: cuenta el bloque /64, que un celular puede recorrer cambiando de dirección', () => {
    const one = railway('2800:e2:1a00:1234:aaaa::1').key;
    expect(one).not.toBeNull();
    expect(railway('2800:00e2:1a00:1234:bbbb:cccc:dddd:eeee').key).toBe(one);
    expect(railway('2800:e2:1a00:1235::1').key).not.toBe(one);
  });

  it('ni la clave ni la marca llevan la IP', () => {
    expect(JSON.stringify(railway('181.50.1.2'))).not.toContain('181.50');
  });

  it('para los registros: la marca de cada dirección y lo que dejaron los intermediarios, sin IPs', () => {
    const c = request({
      'x-forwarded-for': '181.50.1.2, 34.1.2.3',
      'x-real-ip': '181.50.1.2',
      'cf-connecting-ip': '181.50.1.2',
      'x-railway-edge': 'mia1',
      via: '1.1 <script>varnish',
      'cf-ray': '8a1b2c3d4e5f-BOG',
    });
    const person = c.mark;
    const edge = railway('34.1.2.3', '34.9.9.9').mark;
    expect(c.detail).toBe(
      `afuera «${person}» › afuera «${edge}» › interna; señales: ` +
        `x-real-ip=«${person}»; cf-connecting-ip=«${person}»; ` +
        'x-railway-edge=mia1; via=1.1 scriptvarnish; con cf-ray',
    );
    expect(c.detail).not.toMatch(/181\.50|34\.1/);
  });
});
