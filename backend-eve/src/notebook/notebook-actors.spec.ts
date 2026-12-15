import { describe, it, expect, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { NotebookActors } from './notebook-actors.service.js';
import {
  VISOR_EXPIRED,
  VISOR_GONE,
  VISOR_SUSPENDED,
} from './notebook-actor.js';

// Quién usa la libreta: el auxiliar trabaja en la del Visor que le asignó el Admin, mientras ese Visor
// pueda entrar. Si el Visor se fue, está suspendido o se le venció el plazo, el auxiliar tampoco
// (hallazgo n.º 105: antes el plazo vencido del Visor no lo alcanzaba).
describe('NotebookActors.of: el auxiliar depende de su Visor', () => {
  const aux = {
    id: 9,
    username: 'aux.ana',
    suspendedAt: null,
    accessUntil: null,
    firstName: 'Ana',
    lastName: 'Rojas',
  };
  const visor = (over: Record<string, unknown> = {}) => ({
    id: 3,
    username: 'visor.carlos',
    suspendedAt: null,
    accessUntil: null,
    firstName: 'Carlos',
    lastName: 'Pérez',
    ...over,
  });
  const actorsWith = (v: unknown) => {
    const query = vi.fn(async (sql: string) =>
      sql.includes(`u.role = 'viewer'`) ? (v ? [v] : []) : [aux],
    );
    return { actors: new NotebookActors({ query } as never), query };
  };
  const req = { user: { userId: 9, role: 'visor_aux', helperOf: 'VIS-1' } };
  const reason = async (p: Promise<unknown>) => {
    try {
      await p;
      return 'ok';
    } catch (e) {
      expect(e).toBeInstanceOf(ForbiddenException);
      return (e as ForbiddenException).message;
    }
  };

  it('con el Visor al día, el auxiliar trabaja en su libreta', async () => {
    const { actors } = actorsWith(
      visor({ accessUntil: new Date(Date.now() + 86_400_000) }),
    );
    await expect(actors.of(req)).resolves.toEqual({
      owner: 3,
      userId: 9,
      name: 'Ana Rojas',
      ownerName: 'Carlos Pérez',
      aux: true,
    });
  });

  it('sin plazo (null) tampoco se le corta', async () => {
    const { actors } = actorsWith(visor());
    await expect(actors.of(req)).resolves.toMatchObject({
      owner: 3,
      aux: true,
    });
  });

  it('se le venció el plazo al Visor: el auxiliar recibe 403 con el motivo', async () => {
    const { actors, query } = actorsWith(
      visor({ accessUntil: new Date(Date.now() - 60_000) }),
    );
    expect(await reason(actors.of(req))).toBe(VISOR_EXPIRED);
    // El plazo sale de la misma consulta del Visor
    expect(
      query.mock.calls.some(([sql]) => String(sql).includes('"accessUntil"')),
    ).toBe(true);
  });

  it('suspendido o sin Visor: los motivos de siempre', async () => {
    expect(
      await reason(
        actorsWith(visor({ suspendedAt: new Date() })).actors.of(req),
      ),
    ).toBe(VISOR_SUSPENDED);
    expect(await reason(actorsWith(null).actors.of(req))).toBe(VISOR_GONE);
  });

  it('al Visor mismo no le aplica la revisión del auxiliar (su plazo lo corta al entrar)', async () => {
    const { actors } = actorsWith(
      visor({ accessUntil: new Date(Date.now() - 60_000) }),
    );
    await expect(
      actors.of({ user: { userId: 9, role: 'viewer' } }),
    ).resolves.toMatchObject({ owner: 9, aux: false });
  });
});
