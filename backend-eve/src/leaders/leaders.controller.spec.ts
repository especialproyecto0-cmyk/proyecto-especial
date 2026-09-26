import { describe, it, expect } from 'vitest';
import { LeadersController } from './leaders.controller.js';
import { LeadersService } from './leaders.service.js';

describe('LeadersController', () => {
  it('should be defined', () => {
    const controller = new LeadersController({} as unknown as LeadersService);
    expect(controller).toBeDefined();
  });
});
