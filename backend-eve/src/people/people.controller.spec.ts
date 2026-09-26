import { describe, it, expect } from 'vitest';
import { PeopleController } from './people.controller.js';
import { PeopleService } from './people.service.js';

describe('PeopleController', () => {
  it('should be defined', () => {
    const controller = new PeopleController({} as unknown as PeopleService);
    expect(controller).toBeDefined();
  });
});
