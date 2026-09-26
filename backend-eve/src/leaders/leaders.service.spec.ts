import { describe, it, expect, vi } from 'vitest';
import { LeadersService } from './leaders.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Leader } from './leader.entity.js';
import { Person } from '../people/person.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { PedagogyNote } from '../pedagogy/pedagogy-note.entity.js';

function buildService() {
  const leadersRepository = mockRepository<Leader>();
  const peopleRepository = mockRepository<Person>();
  const coordinatorsRepository = mockRepository<Coordinator>();
  const pedagogyNotesRepository = mockRepository<PedagogyNote>();

  // create() de TypeORM real solo arma el objeto (no lo guarda) — el mock
  // imita eso devolviendo tal cual lo que se le pasó, y save() lo "persiste"
  // devolviendo ese mismo objeto, para que el resto del método pueda seguir
  // leyendo sus campos (ej. leader.pedagogyStatus) como si fuera de verdad.
  vi.mocked(peopleRepository.create).mockImplementation((data: any) => data);
  vi.mocked(peopleRepository.save).mockImplementation((p: any) => Promise.resolve(p));
  vi.mocked(leadersRepository.create).mockImplementation((data: any) => data);
  vi.mocked(leadersRepository.save).mockImplementation((l: any) => Promise.resolve(l));

  vi.mocked(coordinatorsRepository.findOneBy).mockResolvedValue({ personCedula: 'coord-1' } as Coordinator);

  const service = new LeadersService(leadersRepository, peopleRepository, coordinatorsRepository, pedagogyNotesRepository);

  return { service, leadersRepository, peopleRepository, coordinatorsRepository, pedagogyNotesRepository };
}

const baseInput = {
  cedula: '1234567890',
  firstName: 'Juan',
  lastName: 'Pérez',
  coordinatorCedula: 'coord-1',
};

describe('LeadersService', () => {
  it('should be defined', () => {
    const { service } = buildService();
    expect(service).toBeDefined();
  });

  describe('create() — reconexión del pedagogyStatus por cédula', () => {
    it('un líder NUEVO que ya tenía notas de antes (se había borrado) recupera el badge de la última nota', async () => {
      const { service, peopleRepository, leadersRepository, pedagogyNotesRepository } = buildService();
      vi.mocked(peopleRepository.findOneBy).mockResolvedValue({ cedula: baseInput.cedula, firstName: 'X', lastName: 'Y' } as Person);
      vi.mocked(leadersRepository.findOneBy).mockResolvedValue(null);
      vi.mocked(pedagogyNotesRepository.findOne).mockResolvedValue({ status: 'flagged' } as PedagogyNote);

      const { leader, isNew } = await service.create(baseInput);

      expect(isNew).toBe(true);
      expect(pedagogyNotesRepository.findOne).toHaveBeenCalledWith({
        where: { leaderCedula: baseInput.cedula },
        order: { createdAt: 'DESC' },
      });
      expect(leader.pedagogyStatus).toBe('flagged');
    });

    it('un líder NUEVO sin notas previas no le inventa ningún estado', async () => {
      const { service, peopleRepository, leadersRepository, pedagogyNotesRepository } = buildService();
      vi.mocked(peopleRepository.findOneBy).mockResolvedValue({ cedula: baseInput.cedula, firstName: 'X', lastName: 'Y' } as Person);
      vi.mocked(leadersRepository.findOneBy).mockResolvedValue(null);
      vi.mocked(pedagogyNotesRepository.findOne).mockResolvedValue(null);

      const { leader, isNew } = await service.create(baseInput);

      expect(isNew).toBe(true);
      expect(leader.pedagogyStatus).toBeUndefined();
    });

    it('un líder que YA EXISTÍA (solo se actualiza) no toca ni consulta el pedagogyStatus', async () => {
      const { service, peopleRepository, leadersRepository, pedagogyNotesRepository } = buildService();
      vi.mocked(peopleRepository.findOneBy).mockResolvedValue({ cedula: baseInput.cedula, firstName: 'X', lastName: 'Y' } as Person);
      const existingLeader = {
        personCedula: baseInput.cedula,
        coordinatorCedula: 'coord-viejo',
        pedagogyStatus: 'approved',
      } as Leader;
      vi.mocked(leadersRepository.findOneBy).mockResolvedValue(existingLeader);

      const { leader, isNew } = await service.create({ ...baseInput, coordinatorCedula: 'coord-1' });

      expect(isNew).toBe(false);
      expect(pedagogyNotesRepository.findOne).not.toHaveBeenCalled();
      expect(leader.pedagogyStatus).toBe('approved'); // no se tocó
      expect(leader.coordinatorCedula).toBe('coord-1'); // sí se transfirió
    });
  });

  describe('bulkCreate() — reconexión del pedagogyStatus por lote (carga de Excel)', () => {
    // El SELECT que arma la lista de cédulas YA EXISTENTES antes de este lote
    // usa createQueryBuilder(...).select(...).where(...).getRawMany() — se
    // simula con un builder encadenable de mentira. El UPDATE de reconexión,
    // en cambio, va por this.leadersRepository.manager.query(...) crudo.
    function fluentSelectBuilder(existingCedulas: string[]) {
      return {
        select: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        getRawMany: vi.fn().mockResolvedValue(existingCedulas.map((personCedula) => ({ personCedula }))),
      };
    }

    it('solo reconecta el pedagogyStatus de las cédulas NUEVAS del lote, no las que ya existían', async () => {
      const { service, leadersRepository, coordinatorsRepository } = buildService();
      vi.mocked(coordinatorsRepository.find).mockResolvedValue([{ personCedula: 'coord-1' } as Coordinator]);
      // '1111111111' ya era líder antes de este cargue; '2222222222' no.
      vi.mocked(leadersRepository.createQueryBuilder).mockReturnValue(fluentSelectBuilder(['1111111111']) as any);
      const managerQuery = vi.fn().mockResolvedValue(undefined);
      (leadersRepository as any).manager = { query: managerQuery };

      await service.bulkCreate([
        { cedula: '1111111111', firstName: 'A', lastName: 'B', coordinatorCedula: 'coord-1' },
        { cedula: '2222222222', firstName: 'C', lastName: 'D', coordinatorCedula: 'coord-1' },
      ]);

      const reconnectCall = managerQuery.mock.calls.find((call) => String(call[0]).includes('pedagogyStatus'));
      expect(reconnectCall).toBeDefined();
      expect(reconnectCall![1]).toEqual([['2222222222']]);
    });

    it('si TODAS las cédulas del lote ya existían, no corre el UPDATE de reconexión', async () => {
      const { service, leadersRepository, coordinatorsRepository } = buildService();
      vi.mocked(coordinatorsRepository.find).mockResolvedValue([{ personCedula: 'coord-1' } as Coordinator]);
      vi.mocked(leadersRepository.createQueryBuilder).mockReturnValue(fluentSelectBuilder(['1111111111']) as any);
      const managerQuery = vi.fn().mockResolvedValue(undefined);
      (leadersRepository as any).manager = { query: managerQuery };

      await service.bulkCreate([{ cedula: '1111111111', firstName: 'A', lastName: 'B', coordinatorCedula: 'coord-1' }]);

      const reconnectCall = managerQuery.mock.calls.find((call) => String(call[0]).includes('pedagogyStatus'));
      expect(reconnectCall).toBeUndefined();
    });
  });
});
