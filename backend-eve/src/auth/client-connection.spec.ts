import { describe, it, expect } from 'vitest';
import { clientConnection } from './client-connection.js';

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

  it('un X-Real-IP que no coincide no cuenta para nadie: ni para otro, ni para el borde', () => {
    const forwarded = { 'x-forwarded-for': '181.50.1.2, 34.1.2.3' };
    expect(request({ ...forwarded, 'x-real-ip': '9.9.9.9' }).key).toBeNull();
    expect(request({ ...forwarded, 'x-real-ip': '34.1.2.3' }).key).toBeNull();
    expect(
      request({ ...forwarded, 'x-real-ip': '9.9.9.9, 181.50.1.2' }).key,
    ).toBeNull();
    expect(request(forwarded).key).toBeNull();
  });

  it('si Railway cambiara la forma (sin el borde), no se sabe: no cuenta lo inventable', () => {
    expect(
      request({ 'x-forwarded-for': '181.50.1.2', 'x-real-ip': '181.50.1.2' })
        .key,
    ).toBeNull();
    expect(
      request({
        'x-forwarded-for': '9.9.9.9, 181.50.1.2',
        'x-real-ip': '181.50.1.2',
      }).key,
    ).toBeNull();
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
