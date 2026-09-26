import { describe, it, expect } from 'vitest';
import { PeopleService } from './people.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Person } from './person.entity.js';

describe('PeopleService', () => {
  it('should be defined', () => {
    const service = new PeopleService(mockRepository<Person>());
    expect(service).toBeDefined();
  });
});
