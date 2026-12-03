import { afterEach, describe, expect, it, vi } from 'vitest';
import { S3Client } from '@aws-sdk/client-s3';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { ActivitiesService, fieldUserOf, type FieldUser } from './activities.service.js';
import { activityPhotoKey, setPhotoStorageForTests } from '../storage/photo-storage.js';
import { tenantStorage } from '../tenancy/tenant-context.js';

// Amazon de mentira: qué fotos hay y cuáles se borraron
function fakeStorage(objects: string[]) {
  const store = new Set(objects);
  const deleted: string[] = [];
  const client = new S3Client({ region: 'us-east-2', credentials: { accessKeyId: 'AKIAPRUEBA', secretAccessKey: 'secreta' } });
  const send = vi.fn(async (cmd: { constructor: { name: string }; input: Record<string, any> }) => {
    const op = cmd.constructor.name;
    if (op === 'HeadObjectCommand') {
      if (!store.has(cmd.input.Key)) throw Object.assign(new Error('NotFound'), { $metadata: { httpStatusCode: 404 } });
      return {};
    }
    if (op === 'DeleteObjectsCommand') {
      for (const o of cmd.input.Delete.Objects) {
        store.delete(o.Key);
        deleted.push(o.Key);
      }
      return {};
    }
    throw new Error(`No esperado: ${op}`);
  });
  (client as unknown as { send: typeof send }).send = send;
  setPhotoStorageForTests({ client, bucket: 'eve-imagenes' });
  return { store, deleted };
}
afterEach(() => setPhotoStorageForTests(null));

const inCampaign = <T>(fn: () => Promise<T>) => tenantStorage.run({ campaignId: 1, dataSource: {} as any }, fn);

const COORD: FieldUser = { role: 'coordinator', cedula: '10', userId: 3 };
const PED: FieldUser = { role: 'pedagogo', cedula: 'PED-1', userId: 4 };
const OPEN = { id: 5, name: 'Anchetas diciembre', open: true, forCoordinators: true, forPedagogos: true, coordinatorCedulas: null };

// Una base de mentira: la actividad, las entregas y de quién es cada líder
function setup({
  activity = OPEN as any,
  mine = ['100'],
  deliveries = [] as any[],
  fieldTabs = 'both' as string | null,
  coordinators = ['10', '11'],
  handouts = [] as Array<{ coordinatorCedula: string; pedagogoCedula: string }>,
} = {}) {
  const rows = [...deliveries];
  const match = (where: Record<string, unknown>) => rows.find((d) => Object.entries(where).every(([k, v]) => d[k] === v)) ?? null;
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes('"fieldTabs" FROM users')) return [{ fieldTabs }];
    // Las de coordinadores (punto 87): el coordinador existe, el reparto y la cuenta del Admin
    if (sql.includes('FROM coordinators c LEFT JOIN persons p') && sql.includes('WHERE c."personCedula" = $1'))
      return coordinators.includes(String(params[0])) ? [{ name: `COORDINADOR ${String(params[0])}`, coordinatorCedula: String(params[0]) }] : [];
    if (sql.includes('FROM activity_handouts WHERE "activityId" = $1 AND "pedagogoCedula" = $2'))
      return handouts.some((h) => h.pedagogoCedula === params[1]) ? [{ '?column?': 1 }] : [];
    if (sql.includes('FROM activity_handouts WHERE "activityId" = $1 AND "coordinatorCedula" = $2 AND "pedagogoCedula" = $3'))
      return handouts.some((h) => h.coordinatorCedula === params[1] && h.pedagogoCedula === params[2]) ? [{ '?column?': 1 }] : [];
    if (sql.includes('u.username FROM users u')) return [{ name: 'ADMIN CAMPAÑA', username: 'admin1' }];
    if (sql.includes('WHERE l."personCedula" = $1')) return mine.includes(String(params[0])) ? [{ name: 'LUIS GOMEZ', coordinatorCedula: '10' }] : [];
    if (sql.includes('FROM persons p WHERE p.cedula')) return [{ name: 'CARLOS PEREZ' }];
    if (sql.includes('WHERE "photoPath" = $1')) return rows.some((d) => d.photoPath === params[0]) ? [{ '?column?': 1 }] : [];
    if (sql.startsWith('INSERT INTO activity_deliveries')) {
      const [clientId, activityId, leaderCedula, leaderName, coordinatorCedula, deliveredByRole, deliveredByCedula, deliveredByName, note, photoPath, deliveredAt] =
        params as any[];
      if (!activity.open || rows.some((d) => d.clientId === clientId || (d.activityId === activityId && d.leaderCedula === leaderCedula))) return [];
      const d = {
        id: rows.length + 1,
        clientId,
        activityId,
        leaderCedula,
        leaderName,
        coordinatorCedula,
        deliveredByRole,
        deliveredByCedula,
        deliveredByName,
        note,
        photoPath,
        deliveredAt,
        updatedAt: deliveredAt,
      };
      rows.push(d);
      return [d];
    }
    throw new Error(`Consulta no esperada: ${sql.slice(0, 80)}`);
  });
  const activities = { query, findOneBy: vi.fn(async ({ id }: { id: number }) => (id === activity.id ? activity : null)) } as any;
  const deliveriesRepo = {
    findOneBy: vi.fn(async (where: Record<string, unknown>) => match(where)),
    findOne: vi.fn(async ({ where }: { where: Record<string, unknown> }) => match(where)),
    count: vi.fn(async () => rows.length),
    delete: vi.fn(async ({ id }: { id: number }) => {
      const i = rows.findIndex((d) => d.id === id);
      if (i >= 0) rows.splice(i, 1);
      return { affected: i >= 0 ? 1 : 0 };
    }),
    update: vi.fn(async ({ id }: { id: number }, patch: Record<string, unknown>) => Object.assign(match({ id }) ?? {}, patch)),
  } as any;
  return { service: new ActivitiesService(activities, deliveriesRepo), rows, query };
}

const key = (leader: string, mark: string) => activityPhotoKey(5, leader, mark, 1);

describe('Actividades: quién entrega', () => {
  it('solo el coordinador y el pedagogo de líderes (el ayudante no)', () => {
    expect(fieldUserOf({ role: 'coordinator', personCedula: '10', userId: 3 })).toEqual(COORD);
    expect(() => fieldUserOf({ role: 'ayudante', personCedula: '10', userId: 9 })).toThrow(ForbiddenException);
    expect(() => fieldUserOf({ role: 'admin', personCedula: '1', userId: 1 })).toThrow(ForbiddenException);
  });
});

describe('Actividades: entregar con foto', () => {
  it('guarda la entrega con la foto que ya está en Amazon, y si llega dos veces es la misma', async () => {
    const photo = key('100', 'cel-aaaa-1111');
    const { deleted } = fakeStorage([photo]);
    const { service, rows } = setup();
    await inCampaign(async () => {
      const body = { clientId: 'cel-aaaa-1111', leaderCedula: '100', photoPath: photo, note: ' La recibió la esposa ' };
      const first = await service.deliver(COORD, 5, body);
      expect(first).toMatchObject({ byMe: true, byName: 'CARLOS PEREZ', byRole: 'coordinator', note: 'La recibió la esposa' });
      const again = await service.deliver(COORD, 5, body);
      expect(again.id).toBe(first.id);
    });
    expect(rows).toHaveLength(1);
    expect(deleted).toEqual([]);
  });

  it('a un líder que no es suyo: no, sin decir quién se lo entregó, y su foto se borra', async () => {
    const photo = key('200', 'cel-bbbb-2222');
    const { deleted } = fakeStorage([photo]);
    const other = { id: 9, clientId: 'otro-cel-9999', activityId: 5, leaderCedula: '200', deliveredByRole: 'pedagogo', deliveredByCedula: 'PED-1', deliveredByName: 'ANA RUIZ', photoPath: key('200', 'otro-cel-9999'), deliveredAt: new Date() };
    const { service } = setup({ deliveries: [other] });
    await inCampaign(async () => {
      const err = await service.deliver(COORD, 5, { clientId: 'cel-bbbb-2222', leaderCedula: '200', photoPath: photo }).catch((e) => e);
      expect(err).toBeInstanceOf(ForbiddenException);
      expect(String(err.message)).not.toContain('ANA');
    });
    expect(deleted).toContain(photo);
    expect(deleted).not.toContain(other.photoPath);
  });

  it('si otra persona se adelantó, le dice quién y cuándo; su foto se borra y la de la otra no', async () => {
    const mineKey = key('100', 'cel-cccc-3333');
    const otherKey = key('100', 'ped-cel-4444');
    const { deleted } = fakeStorage([mineKey, otherKey]);
    const other = { id: 1, clientId: 'ped-cel-4444', activityId: 5, leaderCedula: '100', deliveredByRole: 'pedagogo', deliveredByCedula: 'PED-1', deliveredByName: 'ANA RUIZ', photoPath: otherKey, deliveredAt: new Date('2026-12-11T15:12:00Z') };
    const { service } = setup({ deliveries: [other] });
    await inCampaign(async () => {
      const err = await service.deliver(COORD, 5, { clientId: 'cel-cccc-3333', leaderCedula: '100', photoPath: mineKey }).catch((e) => e);
      expect(err).toBeInstanceOf(ConflictException);
      expect(err.getResponse()).toMatchObject({ message: expect.stringContaining('Ya la entregó ANA RUIZ (pedagogo de líderes)') });
      // Mandar a propósito la foto de la otra persona no la borra
      await service.deliver(COORD, 5, { clientId: 'cel-dddd-5555', leaderCedula: '100', photoPath: otherKey }).catch(() => undefined);
    });
    expect(deleted).toContain(mineKey);
    expect(deleted).not.toContain(otherKey);
  });

  it('sin foto, con una foto de otro líder o que no subió: no se guarda', async () => {
    fakeStorage([key('100', 'cel-eeee-6666')]);
    const { service, rows } = setup();
    await inCampaign(async () => {
      await expect(service.deliver(COORD, 5, { clientId: 'cel-eeee-6666', leaderCedula: '100' })).rejects.toThrow('Falta la foto');
      await expect(service.deliver(COORD, 5, { clientId: 'cel-eeee-6666', leaderCedula: '100', photoPath: key('101', 'cel-eeee-6666') })).rejects.toThrow('Falta la foto');
      await expect(service.deliver(COORD, 5, { clientId: 'cel-eeee-6666', leaderCedula: '100', photoPath: 'c2/actividades/act-5/100/cel-eeee-6666.jpg' })).rejects.toThrow(
        'Falta la foto',
      );
      await expect(service.deliver(COORD, 5, { clientId: 'cel-ffff-7777', leaderCedula: '100', photoPath: key('100', 'cel-ffff-7777') })).rejects.toThrow('no alcanzó a subir');
    });
    expect(rows).toHaveLength(0);
  });

  it('una actividad cerrada o que no es para su rol no deja entregar', async () => {
    fakeStorage([key('100', 'cel-gggg-8888')]);
    const closed = setup({ activity: { ...OPEN, open: false } });
    const onlyPed = setup({ activity: { ...OPEN, forCoordinators: false } });
    await inCampaign(async () => {
      await expect(closed.service.deliver(COORD, 5, { clientId: 'cel-gggg-8888', leaderCedula: '100', photoPath: key('100', 'cel-gggg-8888') })).rejects.toThrow('ya se cerró');
      await expect(onlyPed.service.deliver(COORD, 5, { clientId: 'cel-gggg-8888', leaderCedula: '100', photoPath: key('100', 'cel-gggg-8888') })).rejects.toThrow('no es para ti');
    });
  });

  it('el permiso para subir la foto: solo de sus líderes y si nadie más la entregó', async () => {
    fakeStorage([]);
    const other = { id: 1, clientId: 'ped-cel-4444', activityId: 5, leaderCedula: '100', deliveredByRole: 'pedagogo', deliveredByCedula: 'PED-1', deliveredByName: 'ANA RUIZ', photoPath: key('100', 'ped-cel-4444'), deliveredAt: new Date() };
    const { service } = setup({ mine: ['100', '101'], deliveries: [other] });
    await inCampaign(async () => {
      await expect(service.photoTicket(COORD, 5, '999', 'cel-hhhh-9999')).rejects.toBeInstanceOf(ForbiddenException);
      await expect(service.photoTicket(COORD, 5, '100', 'cel-hhhh-9999')).rejects.toBeInstanceOf(ConflictException);
      const t = await service.photoTicket(COORD, 5, '101', 'cel-hhhh-9999');
      expect(t.key).toBe('c1/actividades/act-5/101/cel-hhhh-9999.jpg');
      // Quien la entregó sí puede pedir otra para cambiarla
      const own = await service.photoTicket(PED, 5, '100', 'ped-cel-5555');
      expect(own.key).toBe('c1/actividades/act-5/100/ped-cel-5555.jpg');
      await expect(service.photoTicket(COORD, 5, '101', '../x')).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

describe('Actividades: corregir y borrar', () => {
  const delivered = () => ({
    id: 1,
    clientId: 'cel-aaaa-1111',
    activityId: 5,
    leaderCedula: '100',
    deliveredByRole: 'coordinator',
    deliveredByCedula: '10',
    deliveredByName: 'CARLOS PEREZ',
    note: null,
    photoPath: key('100', 'cel-aaaa-1111'),
    deliveredAt: new Date(),
    updatedAt: new Date(),
  });

  it('quien la entregó cambia la foto (la vieja se borra) o la nota; nadie más', async () => {
    const newKey = key('100', 'cel-nueva-2222');
    const { deleted } = fakeStorage([key('100', 'cel-aaaa-1111'), newKey]);
    const { service, rows } = setup({ deliveries: [delivered()] });
    await inCampaign(async () => {
      await expect(service.correct(PED, 1, { note: 'x' })).rejects.toThrow('Solo quien la entregó');
      const out = await service.correct(COORD, 1, { photoPath: newKey, note: 'Otra foto' });
      expect(out).toMatchObject({ note: 'Otra foto' });
    });
    expect(rows[0].photoPath).toBe(newKey);
    expect(deleted).toContain(key('100', 'cel-aaaa-1111'));
    expect(deleted).not.toContain(newKey);
  });

  it('cerrada ya no se puede cambiar', async () => {
    fakeStorage([]);
    const { service } = setup({ activity: { ...OPEN, open: false }, deliveries: [delivered()] });
    await inCampaign(async () => {
      await expect(service.correct(COORD, 1, { note: 'x' })).rejects.toThrow('ya se cerró');
    });
  });

  it('el Admin borra una equivocada con el motivo, y la foto se va', async () => {
    const { deleted } = fakeStorage([key('100', 'cel-aaaa-1111')]);
    const { service, rows } = setup({ deliveries: [{ ...delivered(), leaderName: 'LUIS GOMEZ', activity: OPEN }] });
    await inCampaign(async () => {
      await expect(service.removeDelivery(1, '')).rejects.toThrow('Escribe por qué la borras');
      expect(rows).toHaveLength(1);
      await expect(service.removeDelivery(1, 'Marcaron a otro líder')).resolves.toMatchObject({
        removed: true,
        leaderName: 'LUIS GOMEZ',
        activityName: 'Anchetas diciembre',
        reason: 'Marcaron a otro líder',
      });
    });
    expect(rows).toHaveLength(0);
    expect(deleted).toContain(key('100', 'cel-aaaa-1111'));
  });

  it('una actividad con entregas no se borra (se cierra)', async () => {
    fakeStorage([]);
    const { service } = setup({ deliveries: [delivered()] });
    await expect(service.remove(5)).rejects.toThrow('ciérrala en vez de borrarla');
  });
});

describe('Actividades para coordinadores (punto 87)', () => {
  const KIT = { id: 5, name: 'Kit de campaña', open: true, target: 'coordinators', forCoordinators: true, forPedagogos: false, coordinatorCedulas: null };
  const ckey = (cedula: string, mark: string) => activityPhotoKey(5, cedula, mark, 1);

  it('el coordinador registra la suya (si el Admin lo dejó), no la de otro', async () => {
    const photo = ckey('10', 'cel-coor-1111');
    fakeStorage([photo, ckey('11', 'cel-coor-2222')]);
    const { service, rows } = setup({ activity: KIT });
    await inCampaign(async () => {
      const out = await service.deliver(COORD, 5, { clientId: 'cel-coor-1111', leaderCedula: '10', photoPath: photo });
      expect(out).toMatchObject({ byMe: true, byRole: 'coordinator' });
      await expect(service.deliver(COORD, 5, { clientId: 'cel-coor-2222', leaderCedula: '11', photoPath: ckey('11', 'cel-coor-2222') })).rejects.toThrow(
        'Este coordinador no está entre los tuyos',
      );
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ leaderCedula: '10', leaderName: 'COORDINADOR 10', coordinatorCedula: '10' });
    const noSelf = setup({ activity: { ...KIT, forCoordinators: false } });
    await inCampaign(async () => {
      await expect(noSelf.service.photoTicket(COORD, 5, '10', 'cel-coor-3333')).rejects.toThrow('no es para ti');
    });
  });

  it('la pedagoga registra solo a los que le repartieron, aunque tenga «Solo Visitas»', async () => {
    const photo = ckey('10', 'ped-coor-1111');
    fakeStorage([photo]);
    const { service } = setup({ activity: KIT, fieldTabs: null, handouts: [{ coordinatorCedula: '10', pedagogoCedula: 'PED-1' }] });
    await inCampaign(async () => {
      await expect(service.photoTicket(PED, 5, '11', 'ped-coor-2222')).rejects.toThrow('Este coordinador no está entre los tuyos');
      const out = await service.deliver(PED, 5, { clientId: 'ped-coor-1111', leaderCedula: '10', photoPath: photo });
      expect(out).toMatchObject({ byMe: true, byRole: 'pedagogo' });
      // Ya la tiene: al coordinador le dice quién se le adelantó, con «registró»
      const err = await service.photoTicket(COORD, 5, '10', 'cel-coor-4444').catch((e) => e);
      expect(err).toBeInstanceOf(ConflictException);
      expect(err.getResponse()).toMatchObject({ message: expect.stringContaining('Ya la registró CARLOS PEREZ (pedagogo de líderes)') });
    });
    // Sin reparto, la actividad no es para ella
    const none = setup({ activity: KIT, fieldTabs: 'both' });
    await inCampaign(async () => {
      await expect(none.service.photoTicket(PED, 5, '10', 'ped-coor-5555')).rejects.toThrow('no es para ti');
    });
  });

  it('el Admin la registra desde la oficina, a cualquier coordinador de la actividad', async () => {
    const photo = ckey('11', 'ofi-coor-1111');
    fakeStorage([photo]);
    const { service, rows } = setup({ activity: KIT });
    await inCampaign(async () => {
      await expect(service.officeTicket(5, '99', 'ofi-coor-2222')).rejects.toThrow('no está en esta actividad');
      const t = await service.officeTicket(5, '11', 'ofi-coor-1111');
      expect(t.key).toBe(photo);
      const out = await service.officeDeliver({ userId: 7, support: false }, 5, { clientId: 'ofi-coor-1111', leaderCedula: '11', photoPath: photo, note: 'Lo recogió en la sede' });
      expect(out).toMatchObject({ byMe: true, byRole: 'admin', byName: 'ADMIN CAMPAÑA', note: 'Lo recogió en la sede' });
      await expect(service.officeTicket(5, '11', 'ofi-coor-3333')).rejects.toBeInstanceOf(ConflictException);
    });
    expect(rows[0]).toMatchObject({ deliveredByCedula: 'admin-7', deliveredByRole: 'admin' });
    // En una de líderes no se registra desde la oficina
    const leaders = setup();
    await inCampaign(async () => {
      await expect(leaders.service.officeTicket(5, '10', 'ofi-coor-4444')).rejects.toThrow('solo para las actividades de coordinadores');
    });
  });
});
