import { describe, it, expect, vi, afterEach } from 'vitest';
import { AffiliatesService, nameAndCedulaOnly, visibleToLeaders } from './affiliates.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Affiliate } from './affiliate.entity.js';
import { Person } from '../people/person.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { AffiliateClaimAttempt } from './affiliate-claim-attempt.entity.js';
import { SystemSetting } from '../system/system-setting.entity.js';
import { AffiliatePhotoReview } from './affiliate-photo-review.entity.js';
import { setPhotoStorageForTests } from '../storage/photo-storage.js';
import { S3Client } from '@aws-sdk/client-s3';
import { tenantStorage } from '../tenancy/tenant-context.js';

function buildService() {
  const affiliatesRepository = mockRepository<Affiliate>();
  const peopleRepository = mockRepository<Person>();
  const leadersRepository = mockRepository<Leader>();
  const claimAttemptsRepository = mockRepository<AffiliateClaimAttempt>();
  const settingsRepository = mockRepository<SystemSetting>();
  const photoReviewsRepository = mockRepository<AffiliatePhotoReview>();

  const service = new AffiliatesService(
    affiliatesRepository,
    peopleRepository,
    leadersRepository,
    claimAttemptsRepository,
    settingsRepository,
    photoReviewsRepository,
  );

  return { service, affiliatesRepository, peopleRepository, claimAttemptsRepository, photoReviewsRepository, settingsRepository };
}

// Amazon de mentira: guarda llaves; copiar exige que exista la de origen (la miniatura, si está)
function amazon(objects: string[]) {
  const store = new Set(objects);
  const client = new S3Client({ region: 'us-east-2', credentials: { accessKeyId: 'AKIAPRUEBA', secretAccessKey: 'secreta' } });
  const send = vi.fn(async (cmd: { constructor: { name: string }; input: Record<string, any> }) => {
    const op = cmd.constructor.name;
    if (op === 'CopyObjectCommand') {
      const from = String(cmd.input.CopySource).replace(/^eve-imagenes\//, '');
      if (!store.has(from)) throw Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey', $metadata: { httpStatusCode: 404 } });
      store.add(cmd.input.Key);
      return {};
    }
    if (op === 'DeleteObjectsCommand') {
      for (const o of cmd.input.Delete.Objects) store.delete(o.Key);
      return {};
    }
    throw new Error(`No esperado: ${op}`);
  });
  (client as unknown as { send: typeof send }).send = send;
  setPhotoStorageForTests({ client, bucket: 'eve-imagenes' });
  return { store, send };
}

const inCampaign1 = <T>(fn: () => Promise<T>) => tenantStorage.run({ campaignId: 1, dataSource: {} as never }, fn);

// Query builder "de mentira" con los mismos métodos encadenados (fluent) que
// usan los métodos de borrado de historial de Revisión de Fotos.
function fluentQueryBuilder() {
  return {
    where: vi.fn().mockReturnThis(),
    delete: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    getCount: vi.fn(),
    execute: vi.fn(),
  };
}

describe('AffiliatesService', () => {
  it('should be defined', () => {
    const { service } = buildService();
    expect(service).toBeDefined();
  });

  describe('carga por Excel: la fila que pierde el cruce no toca a la persona', () => {
    // A ya es afiliado del líder L1; esta carga lo trae con L2 (cruce) y trae a B, nuevo, con L2
    function setup() {
      const built = buildService();
      vi.mocked(built.affiliatesRepository.createQueryBuilder).mockReturnValue({
        select: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        getRawMany: vi.fn().mockResolvedValue([{ personCedula: 'A', leaderCedula: 'L1' }]),
      } as never);
      return built;
    }
    const runBatch = (service: AffiliatesService, rows: unknown[], results: unknown[]) =>
      (service as unknown as { processBatch(b: unknown[], r: unknown[], o: Map<string, string>): Promise<void> }).processBatch(rows, results, new Map());

    it('solo la fila que entra cambia nombres y datos; el cruce queda anotado', async () => {
      const { service, peopleRepository, claimAttemptsRepository } = setup();
      const results: Array<{ cedula: string; success: boolean }> = [];
      await runBatch(
        service,
        [
          { cedula: 'A', firstName: 'Maria G', lastName: 'X', birthDate: '1990-01-01', phone: '3001112233', leaderCedula: 'L2' },
          { cedula: 'B', firstName: 'Pedro', lastName: 'Ruiz', birthDate: '1985-05-05', leaderCedula: 'L2' },
        ],
        results,
      );
      const personCalls = vi.mocked(peopleRepository.manager.query).mock.calls;
      const insert = personCalls.find(([sql]) => String(sql).includes('INSERT INTO persons'))!;
      expect(insert[1]).toContain('B');
      expect(insert[1]).not.toContain('A');
      expect(insert[1]).not.toContain('MARIA G');
      const birth = personCalls.find(([sql]) => String(sql).includes('"birthDate"'))!;
      expect(birth[1]).toEqual(['B', '1985-05-05']);
      expect(vi.mocked(claimAttemptsRepository.manager.query).mock.calls[0][1]).toEqual(['A', 'L2']);
      expect(results.map((r) => [r.cedula, r.success])).toEqual([
        ['B', true],
        ['A', false],
      ]);
    });

    it('si todas pierden el cruce, la persona no se toca para nada', async () => {
      const { service, peopleRepository } = setup();
      await runBatch(service, [{ cedula: 'A', firstName: 'Otra', lastName: 'Persona', birthDate: '1990-01-01', leaderCedula: 'L2' }], []);
      expect(peopleRepository.manager.query).not.toHaveBeenCalled();
    });
  });

  describe('lo que ven los Líderes (Configuración)', () => {
    const found = { crossStatus: 'found', votingMunicipality: 'BARRANQUILLA' } as Affiliate;
    const otherTown = { crossStatus: 'found', votingMunicipality: 'SOLEDAD' } as Affiliate;
    const notFound = { crossStatus: 'not_found', votingMunicipality: null } as Affiliate;
    const setting = (s: Partial<SystemSetting>) => ({ hideNotFoundFromLeaders: false, leadersMunicipality: null, ...s }) as SystemSetting;

    it('sin nada elegido se ven todos', () => {
      expect([found, otherTown, notFound].filter((a) => visibleToLeaders(a, null))).toHaveLength(3);
      expect([found, otherTown, notFound].filter((a) => visibleToLeaders(a, setting({})))).toHaveLength(3);
    });

    it('con un municipio, solo los que según el censo votan ahí (los sin censo tampoco)', () => {
      const s = setting({ leadersMunicipality: 'BARRANQUILLA' });
      expect([found, otherTown, notFound].filter((a) => visibleToLeaders(a, s))).toEqual([found]);
    });

    it('ocultar sin censo sigue funcionando solo o junto con el municipio', () => {
      expect([found, otherTown, notFound].filter((a) => visibleToLeaders(a, setting({ hideNotFoundFromLeaders: true })))).toEqual([found, otherTown]);
      expect(
        [found, otherTown, notFound].filter((a) => visibleToLeaders(a, setting({ hideNotFoundFromLeaders: true, leadersMunicipality: 'SOLEDAD' }))),
      ).toEqual([otherTown]);
    });

    it('el avance del Coordinador cuenta solo los del municipio elegido', async () => {
      const { service, affiliatesRepository, settingsRepository } = buildService();
      vi.mocked(settingsRepository.findOneBy).mockResolvedValue(setting({ hideNotFoundFromLeaders: true, leadersMunicipality: 'BARRANQUILLA' }));
      vi.mocked(affiliatesRepository.manager.query).mockResolvedValue([{ leaderCedula: '1', total: '4', uploaded: '2' }]);

      expect(await service.progressForCoordinator('99')).toEqual([{ leaderCedula: '1', total: 4, uploaded: 2 }]);
      const [sql, params] = vi.mocked(affiliatesRepository.manager.query).mock.calls[0];
      expect(sql).toContain(`a."crossStatus" <> 'not_found'`);
      expect(sql).toContain('a."votingMunicipality" = $2');
      expect(params).toEqual(['99', 'BARRANQUILLA']);
    });
  });

  describe('«Los líderes solo ven nombre y cédula» (Configuración)', () => {
    const full = {
      personCedula: '123',
      leaderCedula: '2001',
      crossStatus: 'found',
      photoPath: 'affiliates/123.jpg',
      photoStatus: 'uploaded',
      uploadedAt: new Date('2026-11-01T10:00:00Z'),
      reviewedAt: null,
      votingPlace: 'COL. SAN JOSÉ',
      votingTable: '12',
      votingAddress: 'CALLE 45',
      votingZone: '02',
      votingMunicipality: 'BARRANQUILLA',
      enteredByName: 'Pedro',
      person: { cedula: '123', firstName: 'MARÍA', lastName: 'ROJAS', phone: '3105550182', address: 'CRA 1', neighborhood: 'CENTRO', municipality: 'BARRANQUILLA' },
    } as unknown as Affiliate;
    const setting = (s: Partial<SystemSetting>) =>
      ({ hideNotFoundFromLeaders: false, leadersMunicipality: null, leadersOnlyNameAndCedula: false, ...s }) as SystemSetting;

    it('deja solo nombre, cédula y lo de la foto: sin teléfono, dirección, barrio, ciudad, puesto ni mesa', () => {
      const out = nameAndCedulaOnly(full);
      expect(out).toEqual({
        personCedula: '123',
        leaderCedula: '2001',
        crossStatus: 'found',
        photoPath: 'affiliates/123.jpg',
        photoStatus: 'uploaded',
        uploadedAt: full.uploadedAt,
        reviewedAt: null,
        person: { cedula: '123', firstName: 'MARÍA', lastName: 'ROJAS' },
        nameOnly: true,
      });
      const text = JSON.stringify(out);
      for (const hidden of ['3105550182', 'CRA 1', 'CENTRO', 'BARRANQUILLA', 'SAN JOSÉ', 'CALLE 45', 'Pedro']) expect(text).not.toContain(hidden);
    });

    it('prendido: al Líder le llega solo nombre y cédula; apagado, todo como siempre', async () => {
      const { service, affiliatesRepository, settingsRepository } = buildService();
      vi.mocked(affiliatesRepository.find).mockResolvedValue([full]);

      vi.mocked(settingsRepository.findOneBy).mockResolvedValue(setting({ leadersOnlyNameAndCedula: true }));
      expect(await service.findByLeader('2001', true, true)).toEqual([nameAndCedulaOnly(full)]);

      vi.mocked(settingsRepository.findOneBy).mockResolvedValue(setting({}));
      expect(await service.findByLeader('2001', true, true)).toEqual([full]);
    });

    it('prendido, el Coordinador en su panel y los informes siguen viendo todo', async () => {
      const { service, affiliatesRepository, settingsRepository } = buildService();
      vi.mocked(affiliatesRepository.find).mockResolvedValue([full]);
      vi.mocked(settingsRepository.findOneBy).mockResolvedValue(setting({ leadersOnlyNameAndCedula: true }));

      expect(await service.findByLeader('2001', true, false)).toEqual([full]);
      expect(await service.findByLeader('2001', false)).toEqual([full]);
    });

    it('al subir la foto, la respuesta al Líder también va recortada (al Admin, completa)', async () => {
      const { service, affiliatesRepository, settingsRepository } = buildService();
      vi.mocked(affiliatesRepository.findOne).mockResolvedValue(full);
      const upload = (n: number) => {
        const key = `c1/afiliados/subidas/123/m${n}.jpg`;
        amazon([key]);
        return key;
      };
      try {
        vi.mocked(settingsRepository.findOneBy).mockResolvedValue(setting({ leadersOnlyNameAndCedula: true }));
        expect(await inCampaign1(() => service.uploadPhoto('123', upload(1), true))).toEqual(nameAndCedulaOnly(full));
        expect(await inCampaign1(() => service.uploadPhoto('123', upload(2), false))).toEqual(full);

        vi.mocked(settingsRepository.findOneBy).mockResolvedValue(setting({}));
        expect(await inCampaign1(() => service.uploadPhoto('123', upload(3), true))).toEqual(full);
      } finally {
        setPhotoStorageForTests(null);
      }
    });

    it('junto con «Ocultar a los Líderes los afiliados sin censo»: primero se ocultan, después se recortan', async () => {
      const { service, affiliatesRepository, settingsRepository } = buildService();
      const notFound = { personCedula: '456', crossStatus: 'not_found', person: { cedula: '456', firstName: 'JUAN', lastName: 'DÍAZ' } } as Affiliate;
      vi.mocked(affiliatesRepository.find).mockResolvedValue([full, notFound]);
      vi.mocked(settingsRepository.findOneBy).mockResolvedValue(setting({ leadersOnlyNameAndCedula: true, hideNotFoundFromLeaders: true }));

      expect(await service.findByLeader('2001', true, true)).toEqual([nameAndCedulaOnly(full)]);
    });
  });

  // Hallazgo n.º 104: el líder sube a un camino de subida por permiso; solo al registrarla (con el dueño revisado)
  // pasa a la foto vigente. Un permiso viejo (de antes de pasar el afiliado a otro líder) no llega a ella.
  describe('uploadPhoto — la subida pasa a la foto vigente solo al registrarla', () => {
    afterEach(() => setPhotoStorageForTests(null));
    const UP = 'c1/afiliados/subidas/3001/lx1-abc123.jpg';

    it('copia la subida (y su miniatura) a la foto vigente, borra la subida y la deja por validar', async () => {
      const { store } = amazon([UP, 'c1/miniaturas/afiliados/subidas/3001/lx1-abc123.jpg']);
      const { service, affiliatesRepository } = buildService();
      vi.mocked(affiliatesRepository.findOne).mockResolvedValue({ personCedula: '3001' } as Affiliate);
      await inCampaign1(() => service.uploadPhoto('3001', UP, false));
      expect([...store].sort()).toEqual(['c1/afiliados/3001.jpg', 'c1/miniaturas/afiliados/3001.jpg']);
      expect(affiliatesRepository.update).toHaveBeenCalledWith(
        { personCedula: '3001' },
        expect.objectContaining({ photoPath: 'c1/afiliados/3001.jpg', photoStatus: 'uploaded' }),
      );
    });

    it('si la subida no llegó a Amazon, no se registra nada', async () => {
      amazon([]);
      const { service, affiliatesRepository } = buildService();
      await expect(inCampaign1(() => service.uploadPhoto('3001', UP, true))).rejects.toThrow('no llegó');
      expect(affiliatesRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('removePhoto — el Líder quita la foto de un afiliado', () => {
    // Amazon de mentira: anota qué se le pidió borrar
    function fakeAmazon(fail = false) {
      const deleted: string[] = [];
      const send = vi.fn(async (cmd: { input: { Delete: { Objects: { Key: string }[] } } }) => {
        if (fail) throw new Error('Amazon caído');
        deleted.push(...cmd.input.Delete.Objects.map((o) => o.Key));
        return {};
      });
      setPhotoStorageForTests({ client: { send } as never, bucket: 'eve-imagenes' });
      return deleted;
    }
    afterEach(() => setPhotoStorageForTests(null));

    it('queda sin foto, sin decisión guardada y sin la foto (ni su miniatura) en Amazon', async () => {
      const deleted = fakeAmazon();
      const { service, affiliatesRepository, photoReviewsRepository } = buildService();
      vi.mocked(affiliatesRepository.findOneBy).mockResolvedValue({ personCedula: '3001', photoPath: 'c1/afiliados/3001.jpg', photoStatus: 'rejected' } as Affiliate);
      await expect(service.removePhoto('3001')).resolves.toEqual({ removed: true });
      expect(affiliatesRepository.update).toHaveBeenCalledWith(
        { personCedula: '3001' },
        { photoPath: null, photoStatus: 'pending', uploadedAt: null, reviewedAt: null, reviewedByCedula: null },
      );
      expect(photoReviewsRepository.delete).toHaveBeenCalledWith({ affiliateCedula: '3001' });
      expect(deleted).toEqual(['c1/afiliados/3001.jpg', 'c1/miniaturas/afiliados/3001.jpg']);
    });

    it('si Amazon falla, igual queda sin foto', async () => {
      fakeAmazon(true);
      const { service, affiliatesRepository } = buildService();
      vi.mocked(affiliatesRepository.findOneBy).mockResolvedValue({ personCedula: '3001', photoPath: 'c1/afiliados/3001.jpg', photoStatus: 'uploaded' } as Affiliate);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      await expect(service.removePhoto('3001')).resolves.toEqual({ removed: true });
      expect(affiliatesRepository.update).toHaveBeenCalled();
      warn.mockRestore();
    });

    it('sin foto o sin afiliado, no hace nada', async () => {
      const { service, affiliatesRepository } = buildService();
      vi.mocked(affiliatesRepository.findOneBy).mockResolvedValue(null);
      await expect(service.removePhoto('3001')).rejects.toThrow('Afiliado no encontrado');
      vi.mocked(affiliatesRepository.findOneBy).mockResolvedValue({ personCedula: '3001', photoPath: null, photoStatus: 'pending' } as any);
      await expect(service.removePhoto('3001')).rejects.toThrow('no tiene foto');
      expect(affiliatesRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('reviewPhoto — decidir y cambiar la decisión', () => {
    const withPhoto = (photoStatus: string) => ({ personCedula: '123', photoPath: 'eve-afiliados/123', photoStatus }) as Affiliate;

    it('cambia una foto rechazada por error a aprobada, con quién y cuándo', async () => {
      const { service, affiliatesRepository, photoReviewsRepository } = buildService();
      vi.mocked(affiliatesRepository.findOneBy).mockResolvedValue(withPhoto('rejected'));
      await service.reviewPhoto('123', 'approved', 'rev-1');
      expect(affiliatesRepository.update).toHaveBeenCalledWith(
        { personCedula: '123' },
        expect.objectContaining({ photoStatus: 'approved', reviewedByCedula: 'rev-1', reviewedAt: expect.any(Date) }),
      );
      expect(photoReviewsRepository.manager.query).toHaveBeenCalledWith(expect.stringContaining('ON CONFLICT'), ['123', 'approved', 'rev-1']);
    });

    it('"volver a por validar" borra la decisión y su copia de respaldo', async () => {
      const { service, affiliatesRepository, photoReviewsRepository } = buildService();
      vi.mocked(affiliatesRepository.findOneBy).mockResolvedValue(withPhoto('approved'));
      await service.reviewPhoto('123', 'uploaded', 'rev-1');
      expect(affiliatesRepository.update).toHaveBeenCalledWith(
        { personCedula: '123' },
        { photoStatus: 'uploaded', reviewedAt: null, reviewedByCedula: null },
      );
      expect(photoReviewsRepository.delete).toHaveBeenCalledWith({ affiliateCedula: '123' });
      expect(photoReviewsRepository.manager.query).not.toHaveBeenCalled();
    });

    it('la respuesta trae solo estado, cuándo y quién decidió: nunca la ficha del afiliado (hallazgo n.º 106)', async () => {
      const { service, affiliatesRepository } = buildService();
      vi.mocked(affiliatesRepository.findOneBy).mockResolvedValue(withPhoto('uploaded'));
      const reviewedAt = new Date('2026-12-14T15:00:00Z');
      const full = {
        personCedula: '123',
        photoStatus: 'approved',
        reviewedAt,
        enteredBy: 'dig-1',
        person: { cedula: '123', email: 'x@y.co', birthDate: '1990-01-01', phone2: '300', lat: 10.9, lng: -74.8 },
        reviewedByPerson: { cedula: 'rev-1', firstName: 'Rita', lastName: 'Revisa', phone: '301' },
      } as unknown as Affiliate;
      vi.mocked(affiliatesRepository.findOne).mockResolvedValue(full);
      for (const decision of ['approved', 'uploaded'] as const) {
        const out = await service.reviewPhoto('123', decision, 'rev-1');
        expect(out).toEqual({ personCedula: '123', photoStatus: 'approved', reviewedAt, reviewedByPerson: { firstName: 'Rita', lastName: 'Revisa' } });
      }
      // Ya ni se pide la persona del afiliado
      expect(vi.mocked(affiliatesRepository.findOne).mock.calls.every(([o]) => !JSON.stringify(o).includes('"person"'))).toBe(true);
    });

    it('rechaza decisiones inválidas y afiliados sin foto', async () => {
      const { service, affiliatesRepository } = buildService();
      await expect(service.reviewPhoto('123', 'borrado' as any, 'rev-1')).rejects.toThrow('Decisión inválida');
      vi.mocked(affiliatesRepository.findOneBy).mockResolvedValue(null);
      await expect(service.reviewPhoto('123', 'approved', 'rev-1')).rejects.toThrow('Afiliado no encontrado');
      vi.mocked(affiliatesRepository.findOneBy).mockResolvedValue({ personCedula: '123', photoPath: null, photoStatus: 'pending' } as any);
      await expect(service.reviewPhoto('123', 'approved', 'rev-1')).rejects.toThrow('no tiene foto');
      expect(affiliatesRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('historial de Revisión de Fotos — borrado definitivo', () => {
    it('previewDeleteAllPhotoReviews / deleteAllPhotoReviews cuentan y borran TODAS las decisiones', async () => {
      const { service, photoReviewsRepository } = buildService();
      vi.mocked(photoReviewsRepository.count).mockResolvedValue(15);

      const preview = await service.previewDeleteAllPhotoReviews();
      expect(preview).toEqual({ count: 15 });

      const qb = fluentQueryBuilder();
      vi.mocked(photoReviewsRepository.createQueryBuilder).mockReturnValue(qb as any);
      const result = await service.deleteAllPhotoReviews();
      expect(result).toEqual({ deleted: 15 });
      expect(qb.from).toHaveBeenCalledWith(AffiliatePhotoReview);
    });

    it('previewDeletePhotoReviewsForLeader filtra por el líder ACTUAL de cada afiliado', async () => {
      const { service, photoReviewsRepository } = buildService();
      const qb = fluentQueryBuilder();
      qb.getCount.mockResolvedValue(5);
      vi.mocked(photoReviewsRepository.createQueryBuilder).mockReturnValue(qb as any);

      const result = await service.previewDeletePhotoReviewsForLeader('lider-1');
      expect(result).toEqual({ count: 5 });
      expect(qb.where).toHaveBeenCalledWith(expect.stringContaining('"leaderCedula" = :leaderCedula'), { leaderCedula: 'lider-1' });
    });

    it('deletePhotoReviewsForLeader borra solo las de ese líder y devuelve cuántas', async () => {
      const { service, photoReviewsRepository } = buildService();
      const qb = fluentQueryBuilder();
      qb.execute.mockResolvedValue({ affected: 5 });
      vi.mocked(photoReviewsRepository.createQueryBuilder).mockReturnValue(qb as any);

      const result = await service.deletePhotoReviewsForLeader('lider-1');
      expect(result).toEqual({ deleted: 5 });
      expect(qb.from).toHaveBeenCalledWith(AffiliatePhotoReview);
      expect(qb.where).toHaveBeenCalledWith(expect.stringContaining('"leaderCedula" = :leaderCedula'), { leaderCedula: 'lider-1' });
    });

    it('previewDeletePhotoReviewsForCoordinator filtra por TODOS los líderes de ese coordinador', async () => {
      const { service, photoReviewsRepository } = buildService();
      const qb = fluentQueryBuilder();
      qb.getCount.mockResolvedValue(12);
      vi.mocked(photoReviewsRepository.createQueryBuilder).mockReturnValue(qb as any);

      const result = await service.previewDeletePhotoReviewsForCoordinator('coord-1');
      expect(result).toEqual({ count: 12 });
      expect(qb.where).toHaveBeenCalledWith(expect.stringContaining('"coordinatorCedula" = :coordinatorCedula'), {
        coordinatorCedula: 'coord-1',
      });
    });

    it('deletePhotoReviewsForCoordinator borra las de todos los líderes de ese coordinador', async () => {
      const { service, photoReviewsRepository } = buildService();
      const qb = fluentQueryBuilder();
      qb.execute.mockResolvedValue({ affected: 12 });
      vi.mocked(photoReviewsRepository.createQueryBuilder).mockReturnValue(qb as any);

      const result = await service.deletePhotoReviewsForCoordinator('coord-1');
      expect(result).toEqual({ deleted: 12 });
      expect(qb.where).toHaveBeenCalledWith(expect.stringContaining('"coordinatorCedula" = :coordinatorCedula'), {
        coordinatorCedula: 'coord-1',
      });
    });
  });
});
