import { describe, it, expect, vi } from 'vitest';
import { UsersService } from './users.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { User } from './user.entity.js';
import { Person } from '../people/person.entity.js';

describe('UsersService', () => {
  it('should be defined', () => {
    const service = new UsersService(mockRepository<User>(), mockRepository<Person>());
    expect(service).toBeDefined();
  });

  describe('bulkGenerateCredentials', () => {
    // Reproduce el error real: alguien como Adriana (Coordinadora Y Líder,
    // misma cédula) seleccionada en las dos listas del panel de Credenciales
    // manda un solo lote con su cédula dos veces — antes de este fix, el
    // segundo INSERT reventaba contra el "una cédula = un User" (código
    // 23505 de Postgres) y tumbaba el lote entero con un 500.
    it('crea una sola cuenta cuando la misma cédula viene dos veces en el lote', async () => {
      const usersRepo = mockRepository<User>();
      const peopleRepo = mockRepository<Person>();

      const person = { cedula: '44154202', firstName: 'Adriana', lastName: 'Ramos' } as Person;
      vi.mocked(peopleRepo.find).mockResolvedValue([person]);
      vi.mocked(usersRepo.find)
        .mockResolvedValueOnce([]) // existingUsers: nadie tiene cuenta todavía
        .mockResolvedValueOnce([]); // allUsers: ningún username tomado
      vi.mocked(usersRepo.create).mockImplementation((data) => data as User);
      vi.mocked(usersRepo.save).mockResolvedValue(undefined as never);

      const service = new UsersService(usersRepo, peopleRepo);

      const result = await service.bulkGenerateCredentials([
        { personCedula: '44154202', role: 'coordinator' },
        { personCedula: '44154202', role: 'leader' },
      ]);

      expect(usersRepo.save).toHaveBeenCalledTimes(1);
      expect(vi.mocked(usersRepo.save).mock.calls[0][0]).toHaveLength(1); // solo UNA cuenta creada, no dos

      expect(result).toHaveLength(2); // una entrada de resultado por candidato...
      expect(result[0]).toBe(result[1]); // ...pero ambas apuntan al mismo resultado exitoso
      expect(result[0]).toMatchObject({ personCedula: '44154202', success: true });
    });
  });
});
