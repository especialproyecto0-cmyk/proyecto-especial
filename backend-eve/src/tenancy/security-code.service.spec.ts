import { describe, expect, it, vi } from 'vitest';
import { SecurityCodeService, WRONG_SECURITY_CODE, pausedText, wrongCodeText } from './security-code.service.js';
import { tenantStorage } from './tenant-context.js';

// El código de seguridad de la campaña: un solo contador de intentos para todo lo que lo pide
// (borrados, restablecer a otro Admin, las notas del Visor). Hallazgo n.º 15.

const tenancy = { currentSecurityCode: () => '445566', currentCampaignId: () => 7 };
const as = <T>(username: string, fn: () => Promise<T>, campaignId = 7) =>
  tenantStorage.run({ campaignId, dataSource: {} as never, user: { username, role: 'admin' } }, fn);

async function fails(p: Promise<unknown>) {
  try {
    await p;
  } catch (err) {
    return err as { status: number; getResponse: () => Record<string, unknown> };
  }
  throw new Error('no falló');
}

describe('SecurityCodeService', () => {
  it('el bueno pasa; acepta número y espacios alrededor', async () => {
    const codes = new SecurityCodeService(tenancy);
    await expect(as('ana', () => codes.assert('445566'))).resolves.toBeUndefined();
    await expect(as('ana', () => codes.assert(' 445566 '))).resolves.toBeUndefined();
    await expect(as('ana', () => codes.assert(445566))).resolves.toBeUndefined();
  });

  it('malo: 400 (nunca 401, que sacaría a la persona), con cuántos quedan; al 5.º, 429 y ni el bueno pasa', async () => {
    const codes = new SecurityCodeService(tenancy);
    const left: unknown[] = [];
    for (let i = 0; i < 4; i++) {
      const err = await fails(as('beto', () => codes.assert('000000')));
      expect(err.status).toBe(400);
      left.push(err.getResponse().attemptsLeft);
    }
    expect(left).toEqual([4, 3, 2, 1]);
    const paused = await fails(as('beto', () => codes.assert('000000')));
    expect(paused.status).toBe(429);
    expect(paused.getResponse().message).toBe(pausedText(15 * 60));
    expect((await fails(as('beto', () => codes.assert('445566')))).status).toBe(429);
  });

  it('el contador es por cuenta y por campaña: los intentos de uno no frenan a otro', async () => {
    const codes = new SecurityCodeService(tenancy);
    for (let i = 0; i < 5; i++) await fails(as('carla', () => codes.assert('000000')));
    expect((await fails(as('carla', () => codes.assert('445566')))).status).toBe(429);
    await expect(as('dario', () => codes.assert('445566'))).resolves.toBeUndefined();
    await expect(as('carla', () => codes.assert('445566'), 8)).resolves.toBeUndefined();
  });

  it('el bueno antes de 5 deja el contador en cero', async () => {
    const codes = new SecurityCodeService(tenancy);
    for (let i = 0; i < 4; i++) await fails(as('elena', () => codes.assert('000000')));
    await as('elena', () => codes.assert('445566'));
    const err = await fails(as('elena', () => codes.assert('000000')));
    expect(err.getResponse().attemptsLeft).toBe(4);
  });

  it('al 5.º malo queda en el Historial, una sola vez y sin el código', async () => {
    const record = vi.fn(async () => 1);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const codes = new SecurityCodeService(tenancy, undefined, { record } as never);
    for (let i = 0; i < 7; i++) await fails(as('fabio', () => codes.assert('000000')));
    expect(record).toHaveBeenCalledTimes(1);
    const [entry] = record.mock.calls[0] as unknown as [Record<string, unknown>];
    expect(entry).toMatchObject({ kind: 'config', title: 'Puso mal el código de seguridad 5 veces seguidas' });
    expect(JSON.stringify(entry)).not.toContain('000000');
    expect(JSON.stringify(entry)).not.toContain('445566');
    warn.mockRestore();
  });

  it('los textos', () => {
    expect(wrongCodeText(4)).toBe(WRONG_SECURITY_CODE);
    expect(wrongCodeText(2)).toBe('Código de seguridad incorrecto. Te quedan 2 intentos; después hay que esperar 15 minutos.');
    expect(wrongCodeText(1)).toBe('Código de seguridad incorrecto. Te queda 1 intento; después hay que esperar 15 minutos.');
    expect(pausedText(61)).toBe('Pusiste mal el código de seguridad 5 veces. Espera 2 minutos y vuelve a intentarlo.');
  });
});
