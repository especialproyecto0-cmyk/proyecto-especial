import { describe, it, expect } from 'vitest';
import { CoordinatorsService } from './coordinators.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Coordinator } from './coordinator.entity.js';
import { Person } from '../people/person.entity.js';
import { Group } from '../groups/group.entity.js';

describe('CoordinatorsService', () => {
  it('should be defined', () => {
    const service = new CoordinatorsService(mockRepository<Coordinator>(), mockRepository<Person>(), mockRepository<Group>());
    expect(service).toBeDefined();
  });
});
