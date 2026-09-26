import { describe, it, expect } from 'vitest';
import { GroupsService } from './groups.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Group } from './group.entity.js';

describe('GroupsService', () => {
  it('should be defined', () => {
    const service = new GroupsService(mockRepository<Group>());
    expect(service).toBeDefined();
  });
});
