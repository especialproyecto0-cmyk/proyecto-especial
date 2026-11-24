import { afterEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, IntrinsicException, Logger } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { SafeExceptionsFilter } from './safe-exceptions.filter.js';

const CEDULA = '1045678901';
const CELULAR = '3009990001';

function setup(opts: { headersSent?: boolean; url?: string } = {}) {
  const adapter = {
    reply: vi.fn(),
    end: vi.fn(),
    isHeadersSent: vi.fn(() => !!opts.headersSent),
  };
  const req = { method: 'POST', originalUrl: opts.url ?? `/affiliates/by-leader/${CEDULA}?q=${CELULAR}` };
  const res = {};
  const host = {
    getType: () => 'http',
    getArgByIndex: (i: number) => (i === 0 ? req : res),
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
  } as any;
  const filter = new SafeExceptionsFilter(adapter as any);
  const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  return { adapter, host, filter, res, logged };
}

const dbError = () =>
  new QueryFailedError('INSERT INTO "persons"("cedula", "phone") VALUES ($1, $2)', [CEDULA, CELULAR], Object.assign(new Error('invalid input syntax for type date: "x"'), { code: '22007' }));

afterEach(() => vi.restoreAllMocks());

describe('SafeExceptionsFilter: los errores que nadie atrapó (hallazgo n.º 14)', () => {
  it('error de la base: responde el 500 de siempre y registra sin la consulta ni sus valores', () => {
    const { adapter, host, filter, res, logged } = setup();
    filter.catch(dbError(), host);
    expect(adapter.reply).toHaveBeenCalledWith(res, { statusCode: 500, message: 'Internal server error' }, 500);
    expect(logged).toHaveBeenCalledTimes(1);
    const text = logged.mock.calls[0].map(String).join('\n');
    expect(text).not.toContain(CEDULA);
    expect(text).not.toContain(CELULAR);
    expect(text).not.toContain('INSERT INTO');
    expect(text).toContain('POST /affiliates/by-leader/… · QueryFailedError: invalid input syntax for type date: "…" (Postgres 22007)');
  });

  it('los avisos de siempre (HttpException): igual que antes y sin registrar', () => {
    const { adapter, host, filter, res, logged } = setup();
    filter.catch(new BadRequestException('La fecha de nacimiento no es válida'), host);
    expect(adapter.reply).toHaveBeenCalledWith(res, { statusCode: 400, message: 'La fecha de nacimiento no es válida', error: 'Bad Request' }, 400);
    expect(logged).not.toHaveBeenCalled();
  });

  it('un error con su estado (ej. el cuerpo muy grande): responde ese estado', () => {
    const { adapter, host, filter, res } = setup();
    filter.catch(Object.assign(new Error('request entity too large'), { statusCode: 413, status: 413, expose: true }), host);
    expect(adapter.reply).toHaveBeenCalledWith(res, { statusCode: 413, message: 'request entity too large' }, 413);
  });

  it('si ya empezó a mandar la respuesta (una descarga), la cierra', () => {
    const { adapter, host, filter, res } = setup({ headersSent: true });
    filter.catch(dbError(), host);
    expect(adapter.reply).not.toHaveBeenCalled();
    expect(adapter.end).toHaveBeenCalledWith(res);
  });

  it('IntrinsicException: no se registra (como en Nest)', () => {
    const { host, filter, logged } = setup();
    filter.catch(new IntrinsicException('silencio'), host);
    expect(logged).not.toHaveBeenCalled();
  });

  it('usuario que otra campaña tomó al mismo tiempo (hallazgo n.º 8): 409 con un aviso claro, sin el usuario en el registro', () => {
    const { adapter, host, filter, res, logged } = setup({ url: '/users/bulk-generate' });
    const warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const err = new QueryFailedError('INSERT INTO "users"("username") VALUES ($1)', ['juan.perez'], Object.assign(new Error('Ese usuario ya es de otra campaña'), { code: '23505', constraint: 'eve_username_taken' }));
    filter.catch(err, host);
    expect(adapter.reply).toHaveBeenCalledWith(res, expect.objectContaining({ statusCode: 409, message: expect.stringContaining('Vuelve a intentarlo') }), 409);
    expect(logged).not.toHaveBeenCalled();
    expect(warned.mock.calls.map(String).join('\n')).not.toContain('juan.perez');
  });
});
