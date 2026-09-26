import { describe, it, expect } from 'vitest';
import { UsersService } from './users.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { User } from './user.entity.js';
import { Person } from '../people/person.entity.js';

describe('UsersService', () => {
  it('should be defined', () => {
    const service = new UsersService(mockRepository<User>(), mockRepository<Person>());
    expect(service).toBeDefined();
  });
});
