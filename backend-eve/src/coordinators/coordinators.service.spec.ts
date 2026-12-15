import { describe, it, expect, vi } from 'vitest';
import { CoordinatorsService } from './coordinators.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Coordinator } from './coordinator.entity.js';
import { Person } from '../people/person.entity.js';
import { Group } from '../groups/group.entity.js';

function buildService() {
  const coordinatorsRepository = mockRepository<Coordinator>();
  const peopleRepository = mockRepository<Person>();
  const groupsRepository = mockRepository<Group>();

  vi.mocked(peopleRepository.create).mockImplementation((data: any) => data);
  vi.mocked(peopleRepository.save).mockImplementation((p: any) => Promise.resolve(p));
  vi.mocked(coordinatorsRepository.create).mockImplementation((data: any) => data);
  vi.mocked(coordinatorsRepository.save).mockImplementation((c: any) => Promise.resolve(c));

  const service = new CoordinatorsService(coordinatorsRepository, peopleRepository, groupsRepository);
  return { service, coordinatorsRepository, peopleRepository, groupsRepository };
}

const baseInput = { cedula: '1234567890', firstName: 'Ana', lastName: 'Ruiz', groupCode: 'G1' };

describe('CoordinatorsService', () => {
  it('should be defined', () => {
    const { service } = buildService();
    expect(service).toBeDefined();
  });

  describe('update() — transferir a otro grupo', () => {
    it('cambia el grupo cuando el grupo destino existe', async () => {
      const { service, coordinatorsRepository, groupsRepository } = buildService();
      const coordinator = { personCedula: baseInput.cedula, groupCode: 'G1' } as Coordinator;
      vi.mocked(coordinatorsRepository.findOneBy).mockResolvedValue(coordinator);
      vi.mocked(groupsRepository.findOneBy).mockResolvedValue({ code: 'G2', name: 'Grupo 2' } as Group);
      vi.mocked(coordinatorsRepository.update).mockResolvedValue({ affected: 1, raw: [], generatedMaps: [] });
      vi.mocked(coordinatorsRepository.findOne).mockResolvedValue({ personCedula: baseInput.cedula, groupCode: 'G2' } as Coordinator);

      await service.update(baseInput.cedula, { groupCode: 'G2' });

      expect(groupsRepository.findOneBy).toHaveBeenCalledWith({ code: 'G2' });
      // Solo el grupo, con update: nunca reescribe la fila entera ni la vuelve a crear (hallazgo n.º 158)
      expect(coordinatorsRepository.update).toHaveBeenCalledWith({ personCedula: baseInput.cedula }, { groupCode: 'G2' });
      expect(coordinatorsRepository.save).not.toHaveBeenCalled();
    });

    // Hallazgo n.º 158: si alguien lo quitó mientras otro lo editaba, no vuelve a aparecer
    it('si lo quitaron mientras lo editaban, avisa y no lo vuelve a crear', async () => {
      const { service, coordinatorsRepository, groupsRepository } = buildService();
      vi.mocked(coordinatorsRepository.findOneBy).mockResolvedValue({ personCedula: baseInput.cedula, groupCode: 'G1' } as Coordinator);
      vi.mocked(groupsRepository.findOneBy).mockResolvedValue({ code: 'G2', name: 'Grupo 2' } as Group);
      vi.mocked(coordinatorsRepository.update).mockResolvedValue({ affected: 0, raw: [], generatedMaps: [] });
      await expect(service.update(baseInput.cedula, { groupCode: 'G2' })).rejects.toThrow('alguien lo quitó mientras lo editabas');
      expect(coordinatorsRepository.save).not.toHaveBeenCalled();
    });

    it('rechaza un grupo destino que no existe, sin guardar nada', async () => {
      const { service, coordinatorsRepository, groupsRepository } = buildService();
      vi.mocked(coordinatorsRepository.findOneBy).mockResolvedValue({ personCedula: baseInput.cedula, groupCode: 'G1' } as Coordinator);
      vi.mocked(groupsRepository.findOneBy).mockResolvedValue(null);

      await expect(service.update(baseInput.cedula, { groupCode: 'NO-EXISTE' })).rejects.toThrow('El Grupo "NO-EXISTE" no existe');
      expect(coordinatorsRepository.save).not.toHaveBeenCalled();
    });

    it('si el grupo es el mismo que ya tenía, no hace nada con el grupo', async () => {
      const { service, coordinatorsRepository, groupsRepository } = buildService();
      vi.mocked(coordinatorsRepository.findOneBy).mockResolvedValue({ personCedula: baseInput.cedula, groupCode: 'G1' } as Coordinator);
      vi.mocked(coordinatorsRepository.findOne).mockResolvedValue({ personCedula: baseInput.cedula, groupCode: 'G1' } as Coordinator);

      await service.update(baseInput.cedula, { groupCode: 'G1' });

      expect(groupsRepository.findOneBy).not.toHaveBeenCalled();
      expect(coordinatorsRepository.update).not.toHaveBeenCalled();
    });

    it('editar solo los datos de la persona no lo mueve de grupo', async () => {
      const { service, coordinatorsRepository, peopleRepository, groupsRepository } = buildService();
      vi.mocked(coordinatorsRepository.findOneBy).mockResolvedValue({ personCedula: baseInput.cedula, groupCode: 'G1' } as Coordinator);
      vi.mocked(coordinatorsRepository.findOne).mockResolvedValue({ personCedula: baseInput.cedula, groupCode: 'G1' } as Coordinator);

      await service.update(baseInput.cedula, { phone: '3001234567' });

      expect(groupsRepository.findOneBy).not.toHaveBeenCalled();
      expect(coordinatorsRepository.update).not.toHaveBeenCalled();
      // Solo el celular: la foto o la aprobación que otro puso mientras tanto se quedan (hallazgo n.º 158)
      expect(peopleRepository.update).toHaveBeenCalledWith({ cedula: baseInput.cedula }, { phone: '3001234567' });
      expect(peopleRepository.save).not.toHaveBeenCalled();
    });

    it('rechaza transferir a alguien que no es coordinador', async () => {
      const { service, coordinatorsRepository } = buildService();
      vi.mocked(coordinatorsRepository.findOneBy).mockResolvedValue(null);

      await expect(service.update('999', { groupCode: 'G2' })).rejects.toThrow('No existe un coordinador con cédula "999"');
    });
  });

  describe('create() — el Coordinador NO se vuelve afiliado automáticamente', () => {
    // A diferencia del Líder (que siempre es su propio afiliado, ver
    // leaders.service.ts), en algunos grupos el "Coordinador" no es una
    // persona real — meterlo como afiliado ensuciaría los conteos y el cruce
    // de censo. Un coordinador que sí es persona cuenta como afiliado solo si
    // también está cargado como Líder (o como afiliado de algún líder).
    it('crear un coordinador solo toca personas y coordinadores, nunca afiliados', async () => {
      const { service, coordinatorsRepository, peopleRepository, groupsRepository } = buildService();
      vi.mocked(groupsRepository.findOneBy).mockResolvedValue({ code: 'G1', name: 'Grupo 1' } as Group);
      vi.mocked(peopleRepository.findOneBy).mockResolvedValue(null);
      vi.mocked(coordinatorsRepository.findOneBy).mockResolvedValue(null);

      const { isNew } = await service.create(baseInput);

      expect(isNew).toBe(true);
      expect(coordinatorsRepository.manager.query).not.toHaveBeenCalled();
      expect(peopleRepository.manager.query).not.toHaveBeenCalled();
    });

    it('volver a crear un coordinador que ya existía lo transfiere al grupo nuevo', async () => {
      const { service, coordinatorsRepository, peopleRepository, groupsRepository } = buildService();
      vi.mocked(groupsRepository.findOneBy).mockResolvedValue({ code: 'G2', name: 'Grupo 2' } as Group);
      vi.mocked(peopleRepository.findOneBy).mockResolvedValue({ cedula: baseInput.cedula, firstName: 'ANA', lastName: 'RUIZ' } as Person);
      vi.mocked(coordinatorsRepository.findOneBy).mockResolvedValue({ personCedula: baseInput.cedula, groupCode: 'G1' } as Coordinator);

      const { coordinator, isNew } = await service.create({ ...baseInput, groupCode: 'G2' });

      expect(isNew).toBe(false);
      expect(coordinator.groupCode).toBe('G2');
    });

    it('rechaza un coordinador sin grupo', async () => {
      const { service } = buildService();
      await expect(service.create({ ...baseInput, groupCode: undefined })).rejects.toThrow('Falta el Grupo');
    });
  });

  describe('remove()', () => {
    it('no deja borrar un coordinador que todavía tiene líderes', async () => {
      const { service, coordinatorsRepository } = buildService();
      vi.mocked(coordinatorsRepository.findOneBy).mockResolvedValue({ personCedula: baseInput.cedula } as Coordinator);
      (coordinatorsRepository as any).manager = { query: vi.fn().mockResolvedValue([{ count: 2 }]) };

      await expect(service.remove(baseInput.cedula)).rejects.toThrow(/todavía tiene 2 líder/);
      expect(coordinatorsRepository.delete).not.toHaveBeenCalled();
    });
  });
});
