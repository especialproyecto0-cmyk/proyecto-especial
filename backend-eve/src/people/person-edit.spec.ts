import { describe, expect, it, vi } from 'vitest';
import { personEditPatch, updatePersonFields } from './person-edit.js';
import { mockRepository } from '../../test/mock-repository.js';
import type { Person } from './person.entity.js';

// Hallazgo n.º 158: al editar en Organización se guardaba la fila entera; lo que otro cambiaba mientras tanto (la foto,
// la aprobación) se perdía, y si la quitaban, volvía a aparecer.
describe('editar a una persona en Organización', () => {
  it('solo cambia lo que viene, con las limpiezas de siempre', () => {
    expect(personEditPatch({ phone: '300 123 4567' })).toEqual({
      phone: '3001234567',
    });
    expect(personEditPatch({ firstName: 'ana', lastName: 'ruiz' })).toEqual({
      firstName: 'ANA',
      lastName: 'RUIZ',
    });
    expect(personEditPatch({})).toEqual({});
    // La foto, la aprobación y lo demás nunca van
    const patch = personEditPatch({
      phone: '3001234567',
      address: 'cl 45 # 23-10',
    });
    expect(Object.keys(patch).sort()).toEqual(['address', 'phone']);
  });

  it('la fecha de nacimiento se revisa como al guardar (con update no corre ese paso)', () => {
    expect(personEditPatch({ birthDate: '1990-05-17' })).toEqual({
      birthDate: '1990-05-17',
    });
    expect(personEditPatch({ birthDate: '' })).toEqual({ birthDate: null });
    expect(() => personEditPatch({ birthDate: 'mañana' })).toThrow();
  });

  it('con update, que nunca crea la fila; sin nada que cambiar, ni la toca', async () => {
    const repo = mockRepository<Person>();
    await updatePersonFields(repo, '123', { phone: '3001234567' });
    expect(repo.update).toHaveBeenCalledWith(
      { cedula: '123' },
      { phone: '3001234567' },
    );
    expect(repo.save).not.toHaveBeenCalled();
    vi.mocked(repo.update).mockClear();
    await updatePersonFields(repo, '123', {});
    expect(repo.update).not.toHaveBeenCalled();
  });
});
