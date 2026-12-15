import { describe, expect, it, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { In } from 'typeorm';
import { mockRepository } from '../../test/mock-repository.js';
import { User } from './user.entity.js';
import { Person } from '../people/person.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import {
  NEXT_SESSION,
  accountUpdated,
  updateAccount,
  updateAccounts,
} from './account-writes.js';
import { CoordinatorHelpersService } from '../digitizers/coordinator-helpers.service.js';
import { VisorAuxService } from '../notebook/visor-aux.service.js';

// Hallazgo n.º 95: una cuenta que otra persona quitó mientras se le cambiaba la clave, se suspendía o se le ponía
// plazo volvía a existir (save de TypeORM la crea si ya no está). Ahora solo se cambia la que sigue ahí.
const updated = (affected: number) => ({
  affected,
  raw: [],
  generatedMaps: [],
});

describe('cambiar cuentas sin volver a crearlas', () => {
  it('una: si ya no está, avisa con el mensaje de la pantalla', async () => {
    const repo = mockRepository<User>();
    vi.mocked(repo.update).mockResolvedValue(updated(0));
    await expect(
      updateAccount(repo, 5, { suspendedAt: null }, 'Ya no está'),
    ).rejects.toThrow(new NotFoundException('Ya no está'));
    expect(repo.update).toHaveBeenCalledWith({ id: 5 }, { suspendedAt: null });
    vi.mocked(repo.update).mockResolvedValue(updated(1));
    await expect(
      updateAccount(repo, 5, { suspendedAt: null }, 'Ya no está'),
    ).resolves.toBeUndefined();
    await expect(accountUpdated(repo, 5, { suspendedAt: null })).resolves.toBe(
      true,
    );
  });

  it('varias: de a partes, y cuenta solo las que cambió', async () => {
    const repo = mockRepository<User>();
    vi.mocked(repo.update)
      .mockResolvedValueOnce(updated(9_999))
      .mockResolvedValueOnce(updated(3));
    const ids = Array.from({ length: 10_005 }, (_, i) => i + 1);
    expect(
      await updateAccounts(
        repo,
        ids,
        { accessUntil: null },
        { role: 'digitador' },
      ),
    ).toBe(10_002);
    expect(repo.update).toHaveBeenCalledTimes(2);
    expect(vi.mocked(repo.update).mock.calls[1][0]).toEqual({
      role: 'digitador',
      id: In(ids.slice(10_000)),
    });
    expect(
      await updateAccounts(mockRepository<User>(), [], { accessUntil: null }),
    ).toBe(0);
  });

  it('la versión de sesión sube en la base', () => {
    expect(NEXT_SESSION()).toBe('"sessionVersion" + 1');
  });

  const helper = (role = 'ayudante') =>
    ({
      id: 9,
      role,
      username: 'carlos.ruiz.ay1',
      helperOf: 'C1',
      suspendedAt: null,
    }) as User;

  it('el ayudante del coordinador que quitaron mientras tanto no vuelve a existir', async () => {
    const users = mockRepository<User>();
    vi.mocked(users.findOne).mockResolvedValue(helper());
    vi.mocked(users.update).mockResolvedValue(updated(0));
    const service = new CoordinatorHelpersService(
      users,
      mockRepository<Person>(),
      mockRepository<Coordinator>(),
      {} as never,
    );
    await expect(service.newPassword(9)).rejects.toThrow(
      'Ese ayudante ya no está',
    );
    await expect(service.setSuspended(9, true)).rejects.toThrow(
      'Ese ayudante ya no está',
    );
    await expect(service.setSuspended(9, false)).rejects.toThrow(
      'Ese ayudante ya no está',
    );
    expect(users.save).not.toHaveBeenCalled();
    expect(vi.mocked(users.update).mock.calls[0]).toEqual([
      { id: 9 },
      expect.objectContaining({ sessionVersion: NEXT_SESSION }),
    ]);
  });

  it('el auxiliar del Visor que quitaron mientras tanto no vuelve a existir', async () => {
    const users = mockRepository<User>();
    vi.mocked(users.findOne).mockResolvedValue(helper('visor_aux'));
    vi.mocked(users.update).mockResolvedValue(updated(0));
    const service = new VisorAuxService(
      users,
      mockRepository<Person>(),
      {} as never,
    );
    await expect(service.newPassword(9)).rejects.toThrow(
      'Ese auxiliar ya no está',
    );
    await expect(service.setSuspended(9, true)).rejects.toThrow(
      'Ese auxiliar ya no está',
    );
    expect(users.save).not.toHaveBeenCalled();
  });
});
