import { describe, it, expect, vi } from 'vitest';
import { LeadersService } from './leaders.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Leader } from './leader.entity.js';
import { Person } from '../people/person.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { PedagogyNote } from '../pedagogy/pedagogy-note.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { tenantStorage } from '../tenancy/tenant-context.js';

// Amazon de mentira: todas las fotos que se preguntan «están» (para la reconexión de la foto del volante)
vi.mock('../storage/photo-storage.js', async (original) => ({
  ...(await original<typeof import('../storage/photo-storage.js')>()),
  existingPhotoKeys: vi.fn(async (keys: string[]) => new Set(keys)),
}));

function buildService() {
  const leadersRepository = mockRepository<Leader>();
  const peopleRepository = mockRepository<Person>();
  const coordinatorsRepository = mockRepository<Coordinator>();
  const pedagogyNotesRepository = mockRepository<PedagogyNote>();
  const affiliatesRepository = mockRepository<Affiliate>();

  // create() de TypeORM real solo arma el objeto (no lo guarda) — el mock
  // imita eso devolviendo tal cual lo que se le pasó, y save() lo "persiste"
  // devolviendo ese mismo objeto, para que el resto del método pueda seguir
  // leyendo sus campos (ej. leader.pedagogyStatus) como si fuera de verdad.
  vi.mocked(peopleRepository.create).mockImplementation((data: any) => data);
  vi.mocked(peopleRepository.save).mockImplementation((p: any) => Promise.resolve(p));
  vi.mocked(leadersRepository.create).mockImplementation((data: any) => data);
  vi.mocked(leadersRepository.save).mockImplementation((l: any) => Promise.resolve(l));

  vi.mocked(coordinatorsRepository.findOneBy).mockResolvedValue({ personCedula: 'coord-1' } as Coordinator);

  // ensureSelfAffiliate() usa affiliatesRepository.manager.query(...) — el
  // mock de mockRepository() ya trae un manager.query de mentira por defecto.

  const service = new LeadersService(
    leadersRepository,
    peopleRepository,
    coordinatorsRepository,
    pedagogyNotesRepository,
    affiliatesRepository,
  );

  return { service, leadersRepository, peopleRepository, coordinatorsRepository, pedagogyNotesRepository, affiliatesRepository };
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

  // Confirmado contra las tablas reales de Elector: TODO líder es también su
  // propio afiliado, de forma automática e incondicional — ver el hallazgo
  // de la comparación Elector vs EVE para el coordinador Aymer.
  describe('ensureSelfAffiliate() — cada Líder es también su propio Afiliado (como Elector)', () => {
    it('create() de un líder nuevo también le crea su propio registro de afiliado', async () => {
      const { service, peopleRepository, leadersRepository, affiliatesRepository } = buildService();
      vi.mocked(peopleRepository.findOneBy).mockResolvedValue({ cedula: baseInput.cedula, firstName: 'X', lastName: 'Y' } as Person);
      vi.mocked(leadersRepository.findOneBy).mockResolvedValue(null);

      await service.create(baseInput);

      expect(affiliatesRepository.manager.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO affiliates'), [
        baseInput.cedula,
      ]);
    });

    it('no pisa a quien ya tenía esa cédula como afiliado (ON CONFLICT DO NOTHING)', async () => {
      const { service, peopleRepository, leadersRepository, affiliatesRepository } = buildService();
      vi.mocked(peopleRepository.findOneBy).mockResolvedValue({ cedula: baseInput.cedula, firstName: 'X', lastName: 'Y' } as Person);
      vi.mocked(leadersRepository.findOneBy).mockResolvedValue(null);

      await service.create(baseInput);

      const [sql] = vi.mocked(affiliatesRepository.manager.query).mock.calls[0];
      expect(sql).toContain('ON CONFLICT ("personCedula") DO NOTHING');
    });

    it('la carga masiva también deja a cada líder del lote como su propio afiliado', async () => {
      const { service, leadersRepository, coordinatorsRepository } = buildService();
      vi.mocked(coordinatorsRepository.find).mockResolvedValue([{ personCedula: 'coord-1' } as Coordinator]);
      vi.mocked(leadersRepository.createQueryBuilder).mockReturnValue({
        select: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        getRawMany: vi.fn().mockResolvedValue([]),
      } as any);
      const managerQuery = vi.fn().mockResolvedValue(undefined);
      (leadersRepository as any).manager = { query: managerQuery };

      await service.bulkCreate([
        { cedula: '1111111111', firstName: 'A', lastName: 'B', coordinatorCedula: 'coord-1' },
        { cedula: '2222222222', firstName: 'C', lastName: 'D', coordinatorCedula: 'coord-1' },
      ]);

      const selfAffiliateCall = managerQuery.mock.calls.find((call) => String(call[0]).includes('INSERT INTO affiliates'));
      expect(selfAffiliateCall![1]).toEqual([['1111111111', '2222222222']]);
    });
  });

  // n.º 83: un afiliado eliminado volvía a entrar si lo registraban como líder, sin salirle al Admin en «Por revisar»
  describe('un afiliado eliminado que vuelve como líder', () => {
    function withRemovals() {
      const built = buildService();
      const removals = { markReturned: vi.fn().mockResolvedValue(1) };
      const service = new LeadersService(
        built.leadersRepository,
        built.peopleRepository,
        built.coordinatorsRepository,
        built.pedagogyNotesRepository,
        built.affiliatesRepository,
        undefined,
        removals as never,
      );
      vi.mocked(built.peopleRepository.findOneBy).mockResolvedValue({ cedula: baseInput.cedula, firstName: 'X', lastName: 'Y' } as Person);
      vi.mocked(built.leadersRepository.findOneBy).mockResolvedValue(null);
      return { ...built, service, removals };
    }

    it('lo de un digitador queda para que el Admin lo revise, con quién y cómo', async () => {
      const { service, affiliatesRepository, removals } = withRemovals();
      // Se le creó su propio afiliado: antes no estaba
      vi.mocked(affiliatesRepository.manager.query).mockResolvedValue([1] as never);
      await service.create(baseInput, { enteredBy: { username: 'dig.ana', name: 'ANA DIGITADORA' } });
      expect(removals.markReturned).toHaveBeenCalledWith([baseInput.cedula], 'digitado', 'ANA DIGITADORA', expect.any(Date), false, 'lider');
    });

    it('lo del Admin queda revisado; si ya era afiliado (no volvió), no se anota nada', async () => {
      const a = withRemovals();
      vi.mocked(a.affiliatesRepository.manager.query).mockResolvedValue([1] as never);
      await a.service.create(baseInput, { adminName: 'EL ADMIN' });
      expect(a.removals.markReturned).toHaveBeenCalledWith([baseInput.cedula], 'admin', 'EL ADMIN', expect.any(Date), true, 'lider');

      const b = withRemovals();
      vi.mocked(b.affiliatesRepository.manager.query).mockResolvedValue([] as never);
      await b.service.create(baseInput, { enteredBy: { username: 'dig.ana', name: 'ANA' } });
      expect(b.removals.markReturned).not.toHaveBeenCalled();
    });
  });

  describe('la foto del volante del líder como su propio afiliado vuelve al volver a subirlo (punto 66)', () => {
    const inCampaign = <T>(fn: () => Promise<T>) => tenantStorage.run({ campaignId: 7, dataSource: {} as any }, fn);

    it('create(): si se le crea su propio afiliado, se busca su foto en Amazon y se reconecta', async () => {
      const { service, peopleRepository, leadersRepository, affiliatesRepository } = buildService();
      vi.mocked(peopleRepository.findOneBy).mockResolvedValue({ cedula: baseInput.cedula, firstName: 'X', lastName: 'Y' } as Person);
      vi.mocked(leadersRepository.findOneBy).mockResolvedValue(null);
      const query = vi.fn(async (sql: string) => (sql.includes('INSERT INTO affiliates') ? [1] : []));
      (affiliatesRepository as any).manager = { query };

      await inCampaign(() => service.create(baseInput));

      const reconnect = query.mock.calls.find(([sql]) => sql.includes('UPDATE affiliates'));
      expect(reconnect?.[1]).toEqual([baseInput.cedula, `c7/afiliados/${baseInput.cedula}.jpg`]);
    });

    it('create(): si ya era afiliado (no se crea nada), no busca fotos', async () => {
      const { service, peopleRepository, leadersRepository, affiliatesRepository } = buildService();
      vi.mocked(peopleRepository.findOneBy).mockResolvedValue({ cedula: baseInput.cedula, firstName: 'X', lastName: 'Y' } as Person);
      vi.mocked(leadersRepository.findOneBy).mockResolvedValue(null);
      const query = vi.fn(async () => []);
      (affiliatesRepository as any).manager = { query };

      await inCampaign(() => service.create(baseInput));

      expect(query.mock.calls.some(([sql]) => String(sql).includes('UPDATE affiliates'))).toBe(false);
    });

    it('carga masiva: reconecta la foto de los líderes a los que se les creó su afiliado', async () => {
      const { service, leadersRepository, coordinatorsRepository, affiliatesRepository } = buildService();
      vi.mocked(coordinatorsRepository.find).mockResolvedValue([{ personCedula: 'coord-1' } as Coordinator]);
      vi.mocked(leadersRepository.createQueryBuilder).mockReturnValue({
        select: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        getRawMany: vi.fn().mockResolvedValue([]),
      } as any);
      (leadersRepository as any).manager = {
        query: vi.fn(async (sql: string) => (sql.includes('INSERT INTO affiliates') ? [{ personCedula: '1111111111' }] : undefined)),
      };
      const query = vi.fn(async () => []);
      (affiliatesRepository as any).manager = { query };

      await inCampaign(() =>
        service.bulkCreate([
          { cedula: '1111111111', firstName: 'A', lastName: 'B', coordinatorCedula: 'coord-1' },
          { cedula: '2222222222', firstName: 'C', lastName: 'D', coordinatorCedula: 'coord-1' },
        ]),
      );

      await vi.waitFor(() => expect(query.mock.calls.some(([sql]) => String(sql).includes('UPDATE affiliates'))).toBe(true));
      const reconnect = query.mock.calls.find(([sql]) => String(sql).includes('UPDATE affiliates'));
      expect(reconnect?.[1]).toEqual(['1111111111', 'c7/afiliados/1111111111.jpg']);
    });
  });

  describe('remove()', () => {
    it('no bloquea el borrado si el líder solo tiene su propio afiliado (se excluye del conteo)', async () => {
      const { service, leadersRepository, affiliatesRepository } = buildService();
      vi.mocked(leadersRepository.findOneBy).mockResolvedValue({ personCedula: baseInput.cedula } as Leader);
      const managerQuery = vi.fn().mockResolvedValue([{ count: 0 }]);
      (leadersRepository as any).manager = { query: managerQuery };

      await service.remove(baseInput.cedula);

      expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('"personCedula" != $1'), [baseInput.cedula]);
      expect(affiliatesRepository.delete).toHaveBeenCalledWith({ personCedula: baseInput.cedula, leaderCedula: baseInput.cedula });
      expect(leadersRepository.delete).toHaveBeenCalledWith({ personCedula: baseInput.cedula });
    });

    it('no borra el registro de afiliado de su cédula si ese afiliado es de OTRO líder', async () => {
      const { service, leadersRepository, affiliatesRepository } = buildService();
      vi.mocked(leadersRepository.findOneBy).mockResolvedValue({ personCedula: baseInput.cedula } as Leader);
      (leadersRepository as any).manager = { query: vi.fn().mockResolvedValue([{ count: 0 }]) };

      await service.remove(baseInput.cedula);

      // El filtro por leaderCedula = su propia cédula es lo que protege al
      // afiliado del otro líder: un delete solo por personCedula lo borraba.
      const [criteria] = vi.mocked(affiliatesRepository.delete).mock.calls[0];
      expect(criteria).toEqual({ personCedula: baseInput.cedula, leaderCedula: baseInput.cedula });
    });

    it('sigue bloqueando el borrado si el líder tiene OTROS afiliados de verdad', async () => {
      const { service, leadersRepository, affiliatesRepository } = buildService();
      vi.mocked(leadersRepository.findOneBy).mockResolvedValue({ personCedula: baseInput.cedula } as Leader);
      const managerQuery = vi.fn().mockResolvedValue([{ count: 3 }]);
      (leadersRepository as any).manager = { query: managerQuery };

      await expect(service.remove(baseInput.cedula)).rejects.toThrow(/todavía tiene 3 afiliado/);
      expect(affiliatesRepository.delete).not.toHaveBeenCalled();
      expect(leadersRepository.delete).not.toHaveBeenCalled();
    });
  });

});
