import { describe, it, expect } from 'vitest';
import { AffiliatesController } from './affiliates.controller.js';
import { AffiliatesService } from './affiliates.service.js';

describe('AffiliatesController', () => {
  it('should be defined', () => {
    const controller = new AffiliatesController({} as unknown as AffiliatesService);
    expect(controller).toBeDefined();
  });
});
