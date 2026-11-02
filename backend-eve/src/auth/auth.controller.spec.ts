import { describe, it, expect } from 'vitest';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { TwoFactorService } from './two-factor.service.js';
import { LoginSessions } from './login-sessions.service.js';

describe('AuthController', () => {
  it('should be defined', () => {
    const controller = new AuthController(
      {} as unknown as AuthService,
      {} as unknown as TwoFactorService,
      {} as unknown as LoginSessions,
    );
    expect(controller).toBeDefined();
  });
});
