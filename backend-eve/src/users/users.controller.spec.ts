import { describe, it, expect } from 'vitest';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

describe('UsersController', () => {
  it('should be defined', () => {
    const controller = new UsersController({} as unknown as UsersService);
    expect(controller).toBeDefined();
  });
});
