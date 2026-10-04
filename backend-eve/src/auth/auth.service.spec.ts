import { describe, it, expect } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth.service.js';
import { UsersService } from '../users/users.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Leader } from '../leaders/leader.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { TenancyService } from '../tenancy/tenancy.service.js';

describe('AuthService', () => {
  it('should be defined', () => {
    const service = new AuthService(
      {} as unknown as UsersService,
      {} as unknown as JwtService,
      mockRepository<Leader>(),
      mockRepository<Coordinator>(),
      {} as unknown as TenancyService,
    );
    expect(service).toBeDefined();
  });
});
