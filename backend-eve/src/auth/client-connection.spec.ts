import { describe, it, expect } from 'vitest';
import { clientConnection } from './client-connection.js';

// Como llega una petición: X-Forwarded-For (si hay) y quién se conectó
function from(forwardedFor: string | undefined, socket = '10.250.3.7') {
  return clientConnection({
    headers:
      forwardedFor === undefined ? {} : { 'x-forwarded-for': forwardedFor },
    socket: { remoteAddress: socket },
  });
}

describe('Desde qué conexión llega un intento de entrar', () => {
  it('lee la IP que pone el proxy de Railway, y dice por dónde llegó', () => {
    const c = from('181.50.1.2');
    expect(c.key).toMatch(/^ip:[0-9a-f]{32}$/);
    expect(c.mark).toBe(c.key?.slice(3, 9));
    expect(c.route).toBe('afuera › interna');
  });

  it('personas distintas, conexiones distintas; la misma, la misma', () => {
    expect(from('181.50.1.2').key).not.toBe(from('181.50.1.3').key);
    expect(from('181.50.1.2').key).toBe(from('181.50.1.2', '10.9.9.9').key);
  });

  it('una IP inventada a la izquierda no sirve: cuenta la que agregó Railway', () => {
    const real = from('181.50.1.2').key;
    expect(from('9.9.9.9, 181.50.1.2').key).toBe(real);
    expect(from('10.0.0.1, 181.50.1.2').key).toBe(real);
    expect(from('basura, 181.50.1.2').key).toBe(real);
  });

  it('salta los saltos internos de Railway', () => {
    expect(from('181.50.1.2, 100.64.0.7').key).toBe(from('181.50.1.2').key);
  });

  it('si alguien se conecta directo (sin proxy), cuenta su dirección y no lo que diga la cabecera', () => {
    expect(from('181.50.1.2', '200.1.1.1').key).toBe(from('200.1.1.1').key);
  });

  it('sin ninguna dirección de afuera (como en local) no se sabe', () => {
    expect(from(undefined, '::1')).toEqual({
      key: null,
      mark: '',
      route: 'interna',
    });
    expect(from(undefined, '::ffff:127.0.0.1').key).toBeNull();
    expect(from('192.168.1.20', '127.0.0.1').key).toBeNull();
  });

  it('algo ilegible donde debería estar la IP: no se sabe (no adivina)', () => {
    const c = from('181.50.1.2, basura');
    expect(c.key).toBeNull();
    expect(c.route).toBe('afuera › ilegible › interna');
  });

  it('acepta la IP con puerto, entre corchetes o en forma IPv6 de una IPv4', () => {
    const real = from('181.50.1.2').key;
    expect(from('181.50.1.2:5555').key).toBe(real);
    expect(from('::ffff:181.50.1.2').key).toBe(real);
    expect(from('[2800:e2:1a00:1234::1]:443').key).toBe(
      from('2800:e2:1a00:1234::1').key,
    );
  });

  it('IPv6: cuenta el bloque /64, que un celular puede recorrer cambiando de dirección', () => {
    const one = from('2800:e2:1a00:1234:aaaa::1').key;
    expect(from('2800:00e2:1a00:1234:bbbb:cccc:dddd:eeee').key).toBe(one);
    expect(from('2800:e2:1a00:1235::1').key).not.toBe(one);
  });

  it('ni la clave ni la marca llevan la IP', () => {
    const c = from('181.50.1.2');
    expect(JSON.stringify(c)).not.toContain('181.50');
  });
});
