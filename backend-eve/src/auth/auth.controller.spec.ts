import { describe, it, expect } from 'vitest';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { TwoFactorService } from './two-factor.service.js';
import { LoginSessions } from './login-sessions.service.js';
import { AdminTwoFactorService } from './admin-two-factor.service.js';
import { TenancyService } from '../tenancy/tenancy.service.js';

describe('AuthController', () => {
  it('should be defined', () => {
    const controller = new AuthController(
      {} as unknown as AuthService,
      {} as unknown as TwoFactorService,
      {} as unknown as LoginSessions,
      {} as unknown as AdminTwoFactorService,
      {} as unknown as TenancyService,
    );
    expect(controller).toBeDefined();
  });
});
