import { describe, it, expect } from 'vitest';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';

describe('AuthController', () => {
  it('should be defined', () => {
    const controller = new AuthController({} as unknown as AuthService);
    expect(controller).toBeDefined();
  });
});
