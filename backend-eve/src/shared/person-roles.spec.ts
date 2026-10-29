import { describe, it, expect, vi } from 'vitest';
import { existingPersonMessage, personRoles, rolesText } from './person-roles.js';

const managerWith = (row: Record<string, boolean> | undefined) => ({ query: vi.fn().mockResolvedValue(row ? [row] : []) });
const none = { person: true, coordinator: false, leader: false, affiliate: false, account: false };

describe('Roles de una persona que ya estaba en la base', () => {
  it('no está en la base: null', async () => {
    expect(await personRoles(managerWith({ ...none, person: false }), '1')).toBeNull();
    expect(await personRoles(managerWith(undefined), '1')).toBeNull();
  });

  it('un afiliado que se eliminó queda sin rol', async () => {
    const manager = managerWith(none);
    expect(await personRoles(manager, '1093000001')).toEqual([]);
    expect(manager.query).toHaveBeenCalledWith(expect.stringContaining('FROM users'), ['1093000001']);
  });

  it('cada rol que tiene, en orden', async () => {
    expect(await personRoles(managerWith({ ...none, leader: true, affiliate: true }), '1')).toEqual(['leader', 'affiliate']);
    expect(await personRoles(managerWith({ ...none, account: true }), '1')).toEqual(['account']);
  });

  it('en palabras', () => {
    expect(rolesText(['leader'])).toBe('líder');
    expect(rolesText(['leader', 'affiliate'])).toBe('líder y afiliado');
    expect(rolesText(['coordinator', 'leader', 'affiliate'])).toBe('coordinador, líder y afiliado');
    expect(rolesText([])).toBe('');
  });
});

describe('Lo que se le dice al digitador al guardar', () => {
  it('era nueva: nada', () => {
    expect(existingPersonMessage(null, 'afiliado')).toBeNull();
  });

  it('estaba sin rol: queda con lo que escribió', () => {
    expect(existingPersonMessage([], 'afiliado')).toBe('Ya estaba en la base sin rol: quedó como afiliado con los datos que escribiste.');
    expect(existingPersonMessage([], 'afiliado', true)).toContain('al integrar la planilla queda como afiliado con los datos que escribiste');
  });

  it('con rol: sus datos no cambian, y dice cuál', () => {
    expect(existingPersonMessage(['leader', 'affiliate'], 'coordinador')).toBe(
      'Ya está en la base como líder y afiliado: quedó también como coordinador, sin cambiar sus nombres ni sus datos (lo que escribiste solo llenó lo que le faltaba).',
    );
    expect(existingPersonMessage(['leader'], 'afiliado', true)).toContain('al integrar la planilla queda también como afiliado, sin cambiar');
  });
});
