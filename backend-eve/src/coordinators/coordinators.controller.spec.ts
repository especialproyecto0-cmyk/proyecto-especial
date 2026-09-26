import { describe, it, expect } from 'vitest';
import { CoordinatorsController } from './coordinators.controller.js';
import { CoordinatorsService } from './coordinators.service.js';

describe('CoordinatorsController', () => {
  it('should be defined', () => {
    const controller = new CoordinatorsController({} as unknown as CoordinatorsService);
    expect(controller).toBeDefined();
  });
});
