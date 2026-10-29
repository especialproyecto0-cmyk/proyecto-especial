import { describe, it, expect, vi } from 'vitest';
import { PeopleService } from './people.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Person } from './person.entity.js';

describe('PeopleService', () => {
  it('should be defined', () => {
    const service = new PeopleService(mockRepository<Person>());
    expect(service).toBeDefined();
  });

  it('una persona creada a mano queda con la ciudad oficial', async () => {
    const repo = mockRepository<Person>();
    vi.mocked(repo.create).mockImplementation((data: any) => data);
    await new PeopleService(repo).create({ cedula: '1', municipality: 'bogota d.c.' });
    expect(repo.save).toHaveBeenCalledWith(expect.objectContaining({ municipality: 'BOGOTÁ' }));
  });
});
