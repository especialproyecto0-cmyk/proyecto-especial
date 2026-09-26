import { describe, it, expect } from 'vitest';
import { GroupsController } from './groups.controller.js';
import { GroupsService } from './groups.service.js';

describe('GroupsController', () => {
  it('should be defined', () => {
    const controller = new GroupsController({} as unknown as GroupsService);
    expect(controller).toBeDefined();
  });
});
