import { afterEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { S3Client } from '@aws-sdk/client-s3';
import { PersonPhotoService, cleanCedulaList, ALREADY_HAS_PHOTO } from './person-photo.service.js';
import { Person } from './person.entity.js';
import { mockRepository } from '../../test/mock-repository.js';
import { tenantStorage } from '../tenancy/tenant-context.js';
import { isPersonPhotoKey, isRegistryPhotoKey, personPhotoKey, setPhotoStorageForTests } from '../storage/photo-storage.js';

const inCampaign = <T>(fn: () => Promise<T> | T) => tenantStorage.run({ campaignId: 1, dataSource: {} as any }, fn);
const BY = { name: 'ANA GOMEZ', role: 'coordinator' as const, cedula: '10' };

// Amazon de mentira: guarda qué llaves se borraron
function fakeS3() {
  const deleted: string[] = [];
  const send = vi.fn(async (cmd: { constructor: { name: string }; input: any }) => {
    if (cmd.constructor.name === 'DeleteObjectsCommand') deleted.push(...cmd.input.Delete.Objects.map((o: { Key: string }) => o.Key));
    return {};
  });
  setPhotoStorageForTests({ client: { send } as unknown as S3Client, bucket: 'eve-imagenes' });
  return deleted;
}

function build() {
  const people = mockRepository<Person>();
  const qb = { update: vi.fn(), set: vi.fn(), where: vi.fn(), execute: vi.fn() };
  for (const k of ['update', 'set', 'where'] as const) qb[k].mockReturnValue(qb);
  vi.mocked(people.createQueryBuilder).mockReturnValue(qb as any);
  (people as any).exists = vi.fn();
  return { service: new PersonPhotoService(people), people, qb };
}

afterEach(() => setPhotoStorageForTests(null));

describe('El camino de la foto de la persona', () => {
  it('va por campaña y por cédula, y solo acepta los de esa persona', () =>
    inCampaign(() => {
      const key = personPhotoKey('1045', 'abc');
      expect(key).toBe('c1/personas/1045/abc.jpg');
      expect(isPersonPhotoKey(key, '1045')).toBe(true);
      expect(isPersonPhotoKey(key, '9999')).toBe(false);
      expect(isPersonPhotoKey('c2/personas/1045/abc.jpg', '1045')).toBe(false);
      expect(isPersonPhotoKey('c1/personas/1045/../x.jpg', '1045')).toBe(false);
      expect(isPersonPhotoKey(42, '1045')).toBe(false);
      // Cada foto nueva con su propia marca: dos a la vez no se pisan
      expect(personPhotoKey('1045')).not.toBe(personPhotoKey('1045'));
    }));
});

describe('La foto de registro (la que tomó el coordinador al digitar)', () => {
  it('se reconoce por su camino', () => {
    expect(isRegistryPhotoKey('c1/planillas/registro-41.jpg')).toBe(true);
    expect(isRegistryPhotoKey('c1/personas/1045/a.jpg')).toBe(false);
    expect(isRegistryPhotoKey(null)).toBe(false);
  });

  it('al cambiarla o quitarla de la persona, el archivo del registro no se borra', () =>
    inCampaign(async () => {
      const deleted = fakeS3();
      const { service, people } = build();
      vi.mocked(people.findOne).mockResolvedValue({ cedula: '1045', photoPath: 'c1/planillas/registro-41.jpg' } as Person);
      await service.save('1045', 'c1/personas/1045/nueva.jpg', { ...BY, role: 'admin' }, { replace: true });
      await service.remove('1045');
      expect(deleted).toEqual([]);
    }));

  it('en la pantalla dice que es la de registro', () =>
    inCampaign(async () => {
      // Firmar la dirección es un cálculo local: un cliente de verdad, sin conectarse a nada
      setPhotoStorageForTests({
        client: new S3Client({ region: 'us-east-2', credentials: { accessKeyId: 'prueba', secretAccessKey: 'prueba' } }),
        bucket: 'eve-imagenes',
      });
      const { service } = build();
      const view = await service.view({ photoPath: 'c1/planillas/registro-41.jpg', photoAt: new Date(), photoByName: 'ANA', photoByRole: 'coordinator' });
      expect(view?.kind).toBe('registro');
    }));
});

describe('PersonPhotoService', () => {
  it('el coordinador solo la pone si no tenía', () =>
    inCampaign(async () => {
      fakeS3();
      const { service, qb } = build();
      qb.execute.mockResolvedValue({ affected: 1 });
      const now = new Date('2026-10-30T15:00:00Z');
      await expect(service.save('1045', 'c1/personas/1045/a.jpg', BY, { replace: false }, now)).resolves.toEqual({ saved: true, at: now });
      expect(qb.where).toHaveBeenCalledWith(expect.stringContaining('"photoPath" IS NULL'), { cedula: '1045' });
      expect(qb.set).toHaveBeenCalledWith(expect.objectContaining({ photoByRole: 'coordinator', photoByCedula: '10', photoByName: 'ANA GOMEZ' }));
    }));

  it('si en el camino otro la puso, la que subió se borra y no pisa la que quedó', () =>
    inCampaign(async () => {
      const deleted = fakeS3();
      const { service, qb, people } = build();
      qb.execute.mockResolvedValue({ affected: 0 });
      vi.mocked(people.findOne).mockResolvedValue({ cedula: '1045', photoPath: 'c1/personas/1045/a.jpg' } as never);
      await expect(service.save('1045', 'c1/personas/1045/b.jpg', BY, { replace: false })).rejects.toThrow(ALREADY_HAS_PHOTO);
      expect(deleted.sort()).toEqual(['c1/miniaturas/personas/1045/b.jpg', 'c1/personas/1045/b.jpg']);
    }));

  // Hallazgo n.º 43: si le mandan el camino de la foto que ya tiene, no se borra
  it('la foto que ya tiene no se borra aunque le manden su mismo camino', () =>
    inCampaign(async () => {
      const deleted = fakeS3();
      const { service, qb, people } = build();
      qb.execute.mockResolvedValue({ affected: 0 });
      vi.mocked(people.findOne).mockResolvedValue({ cedula: '1045', photoPath: 'c1/personas/1045/a.jpg' } as never);
      await expect(service.save('1045', 'c1/personas/1045/a.jpg', BY, { replace: false })).rejects.toThrow(ALREADY_HAS_PHOTO);
      expect(deleted).toEqual([]);
    }));

  it('no acepta un camino de otra persona ni de otra campaña', () =>
    inCampaign(async () => {
      const { service } = build();
      await expect(service.save('1045', 'c1/personas/9999/a.jpg', BY, { replace: true })).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.save('1045', 'c1/afiliados/1045.jpg', BY, { replace: true })).rejects.toBeInstanceOf(BadRequestException);
    }));

  it('el Admin la cambia: la nueva queda y la vieja se borra', () =>
    inCampaign(async () => {
      const deleted = fakeS3();
      const { service, people } = build();
      vi.mocked(people.findOne).mockResolvedValue({ cedula: '1045', photoPath: 'c1/personas/1045/vieja.jpg' } as Person);
      await service.save('1045', 'c1/personas/1045/nueva.jpg', { ...BY, role: 'admin' }, { replace: true });
      expect(people.update).toHaveBeenCalledWith({ cedula: '1045' }, expect.objectContaining({ photoPath: 'c1/personas/1045/nueva.jpg', photoByRole: 'admin' }));
      expect(deleted.sort()).toEqual(['c1/miniaturas/personas/1045/vieja.jpg', 'c1/personas/1045/vieja.jpg']);
    }));

  it('a quien no existe no se le pone foto (y lo subido se borra)', () =>
    inCampaign(async () => {
      const deleted = fakeS3();
      const { service, people } = build();
      vi.mocked(people.findOne).mockResolvedValue(null);
      await expect(service.save('1045', 'c1/personas/1045/a.jpg', BY, { replace: true })).rejects.toBeInstanceOf(NotFoundException);
      expect(deleted).toContain('c1/personas/1045/a.jpg');
    }));

  it('el coordinador no recibe permiso para subir si ya tiene foto', () =>
    inCampaign(async () => {
      const { service, people } = build();
      vi.mocked(people.findOne).mockResolvedValue({ cedula: '1045', photoPath: 'c1/personas/1045/a.jpg' } as Person);
      await expect(service.ticket('1045', { onlyIfEmpty: true })).rejects.toBeInstanceOf(ConflictException);
    }));

  it('quitar la foto la borra de Amazon', () =>
    inCampaign(async () => {
      const deleted = fakeS3();
      const { service, people } = build();
      vi.mocked(people.findOne).mockResolvedValue({ cedula: '1045', photoPath: 'c1/personas/1045/a.jpg' } as Person);
      await expect(service.remove('1045')).resolves.toEqual({ removed: true });
      expect(people.update).toHaveBeenCalledWith({ cedula: '1045' }, expect.objectContaining({ photoPath: null, photoByRole: null }));
      expect(deleted).toContain('c1/personas/1045/a.jpg');
    }));

  it('en bloque: cada foto dice cómo le fue', () =>
    inCampaign(async () => {
      fakeS3();
      const { service, qb, people } = build();
      qb.execute.mockResolvedValueOnce({ affected: 1 }).mockResolvedValueOnce({ affected: 0 }).mockResolvedValueOnce({ affected: 0 });
      vi.mocked(people.findOne)
        .mockResolvedValueOnce({ cedula: '2', photoPath: 'c1/personas/2/z.jpg' } as never)
        .mockResolvedValueOnce(null as never);
      const out = await service.bulkSave(
        {
          items: [
            { cedula: '1', photoPath: 'c1/personas/1/a.jpg' },
            { cedula: '2', photoPath: 'c1/personas/2/a.jpg' },
            { cedula: '3', photoPath: 'c1/personas/3/a.jpg' },
            { cedula: '4', photoPath: 'c1/personas/9/a.jpg' },
          ],
        },
        { ...BY, role: 'admin' },
      );
      expect(out.results).toEqual([
        { cedula: '1', status: 'saved' },
        { cedula: '2', status: 'had-photo' },
        { cedula: '3', status: 'missing' },
        { cedula: '4', status: 'invalid' },
      ]);
    }));

  it('antes de subir en bloque: quién es de la campaña y quién ya tiene foto', async () => {
    const { service, people } = build();
    vi.mocked(people.find).mockResolvedValue([
      { cedula: '1', firstName: 'ANA', lastName: 'GOMEZ', photoPath: null },
      { cedula: '2', firstName: 'LUIS', lastName: 'PEREZ', photoPath: 'c1/personas/2/a.jpg' },
    ] as Person[]);
    expect(await service.bulkCheck(['1', '2', '3', '1'])).toEqual({
      people: [
        { cedula: '1', name: 'ANA GOMEZ', hasPhoto: false },
        { cedula: '2', name: 'LUIS PEREZ', hasPhoto: true },
      ],
      missing: ['3'],
    });
  });
});

describe('Las cédulas que manda la pantalla', () => {
  it('sin repetir, sin vacías y con tope', () => {
    expect(cleanCedulaList([' 1 ', '1', '', null, 2], 10)).toEqual(['1', '2']);
    expect(cleanCedulaList([], 10)).toEqual({ error: 'No llegó ninguna cédula' });
    expect(cleanCedulaList(['1', '2', '3'], 2)).toEqual({ error: 'Máximo 2 a la vez' });
  });
});

describe('La foto en «Imprimir ficha»', () => {
  it('entrega la miniatura lista para el PDF; sin foto, nada', () =>
    inCampaign(async () => {
      const asked: string[] = [];
      const send = vi.fn(async (cmd: { constructor: { name: string }; input: { Key: string } }) => {
        asked.push(cmd.input.Key);
        return { Body: { transformToByteArray: async () => new Uint8Array([0xff, 0xd8, 0xff]) } };
      });
      setPhotoStorageForTests({ client: { send } as unknown as S3Client, bucket: 'eve-imagenes' });
      const { service, people } = build();
      vi.mocked(people.findOne).mockResolvedValueOnce({ cedula: '1045', photoPath: 'c1/personas/1045/a.jpg' } as Person);
      expect(await service.image('1045')).toEqual({ image: 'data:image/jpeg;base64,/9j/', kind: 'persona' });
      expect(asked).toEqual(['c1/miniaturas/personas/1045/a.jpg']);
      vi.mocked(people.findOne).mockResolvedValueOnce({ cedula: '1045', photoPath: 'c1/planillas/registro-41.jpg' } as Person);
      expect(await service.image('1045')).toMatchObject({ kind: 'registro' });
      vi.mocked(people.findOne).mockResolvedValueOnce({ cedula: '1045', photoPath: null } as unknown as Person);
      expect(await service.image('1045')).toEqual({ image: null });
    }));
});

// Hallazgo n.º 150: una foto guardada con el camino de otra campaña (por la ruta /people, que ya no está)
describe('Una foto guardada con el camino de otra campaña', () => {
  it('no se muestra, no se lee para el PDF ni se borra desde esta campaña', () =>
    inCampaign(async () => {
      const deleted: string[] = [];
      const read: string[] = [];
      setPhotoStorageForTests({
        client: {
          send: vi.fn(async (cmd: { constructor: { name: string }; input: any }) => {
            if (cmd.constructor.name === 'DeleteObjectsCommand') deleted.push(...cmd.input.Delete.Objects.map((o: { Key: string }) => o.Key));
            if (cmd.constructor.name === 'GetObjectCommand') {
              read.push(cmd.input.Key);
              return { Body: { transformToByteArray: async () => new Uint8Array([255, 216, 255]) } };
            }
            return {};
          }),
          config: {},
        } as unknown as S3Client,
        bucket: 'eve-imagenes',
      });
      const { service, people } = build();
      const foreign = { cedula: '1045', photoPath: 'c2/afiliados/1045.jpg', photoAt: null, photoByName: null, photoByRole: null } as unknown as Person;
      await expect(service.view(foreign)).resolves.toBeNull();
      vi.mocked(people.findOne).mockResolvedValue(foreign);
      await expect(service.image('1045')).resolves.toEqual({ image: null });
      await expect(service.remove('1045')).resolves.toEqual({ removed: true });
      expect(read).toEqual([]);
      expect(deleted).toEqual([]);
    }));
});
