import { describe, it, expect, vi } from 'vitest';
import { PeopleService } from './people.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Person } from './person.entity.js';

function build(rows: Array<{ value: string; people: number }> = []) {
  const repo = mockRepository<Person>();
  vi.mocked(repo.manager.query).mockResolvedValue(rows);
  vi.mocked(repo.update).mockImplementation(async () => ({ affected: 7, raw: [], generatedMaps: [] }));
  return { service: new PeopleService(repo), repo };
}

describe('PeopleService', () => {
  it('should be defined', () => {
    const service = new PeopleService(mockRepository<Person>());
    expect(service).toBeDefined();
  });

  it('una persona creada a mano queda con la ciudad oficial', async () => {
    const { service, repo } = build();
    vi.mocked(repo.create).mockImplementation((data: any) => data);
    await service.create({ cedula: '1', municipality: 'bogota d.c.' });
    expect(repo.save).toHaveBeenCalledWith(expect.objectContaining({ municipality: 'BOGOTÁ' }));
  });
});

describe('Ciudades por revisar', () => {
  it('solo las que no son de la lista, con su sugerencia, de la más usada a la menos', async () => {
    const { service } = build([
      { value: 'BARRANQUILLA', people: 900 },
      { value: 'UNA CIUDAD CUALQUIERA', people: 1 },
      { value: 'BARANQUILLA', people: 37 },
      { value: 'BOGOTA', people: 12 },
    ]);
    expect(await service.cityReview()).toEqual([
      { value: 'BARANQUILLA', people: 37, suggestion: 'BARRANQUILLA', known: false },
      { value: 'BOGOTA', people: 12, suggestion: 'BOGOTÁ', known: true },
      { value: 'UNA CIUDAD CUALQUIERA', people: 1, suggestion: null, known: false },
    ]);
  });

  it('«Corregir a…» pasa todas las de esa ciudad a la oficial, o las deja sin ciudad', async () => {
    const { service, repo } = build();
    expect(await service.fixCity('BARANQUILLA', 'BARRANQUILLA')).toEqual({ updated: 7 });
    expect(repo.update).toHaveBeenCalledWith({ municipality: 'BARANQUILLA' }, { municipality: 'BARRANQUILLA' });
    await service.fixCity('UNA CIUDAD CUALQUIERA', null);
    expect(repo.update).toHaveBeenLastCalledWith({ municipality: 'UNA CIUDAD CUALQUIERA' }, { municipality: null });
  });

  it('solo se corrige a una ciudad de la lista', async () => {
    const { service, repo } = build();
    await expect(service.fixCity('BARANQUILLA', 'BARANQUILLA 2')).rejects.toThrow('Escoge una ciudad de la lista');
    await expect(service.fixCity('', 'BARRANQUILLA')).rejects.toThrow('Falta la ciudad a corregir');
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('las que son la misma ciudad escrita distinto se corrigen todas de una vez', async () => {
    const { service, repo } = build([
      { value: 'BOGOTA', people: 12 },
      { value: 'Cartagena', people: 3 },
      { value: 'BARANQUILLA', people: 37 },
    ]);
    expect(await service.fixKnownCities()).toEqual({ updated: 14, cities: 2 });
    expect(repo.update).toHaveBeenCalledWith({ municipality: 'BOGOTA' }, { municipality: 'BOGOTÁ' });
    expect(repo.update).toHaveBeenCalledWith({ municipality: 'Cartagena' }, { municipality: 'CARTAGENA DE INDIAS' });
    expect(repo.update).toHaveBeenCalledTimes(2);
  });
});
