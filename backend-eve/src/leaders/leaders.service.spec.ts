import { describe, it, expect } from 'vitest';
import { LeadersService } from './leaders.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Leader } from './leader.entity.js';
import { Person } from '../people/person.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { PedagogyNote } from '../pedagogy/pedagogy-note.entity.js';

describe('LeadersService', () => {
  it('should be defined', () => {
    const service = new LeadersService(
      mockRepository<Leader>(),
      mockRepository<Person>(),
      mockRepository<Coordinator>(),
      mockRepository<PedagogyNote>(),
    );
    expect(service).toBeDefined();
  });
});
