import { describe, it, expect } from 'vitest';
import { AffiliatesService } from './affiliates.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Affiliate } from './affiliate.entity.js';
import { Person } from '../people/person.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { AffiliateClaimAttempt } from './affiliate-claim-attempt.entity.js';
import { SystemSetting } from '../system/system-setting.entity.js';
import { AffiliatePhotoReview } from './affiliate-photo-review.entity.js';

describe('AffiliatesService', () => {
  it('should be defined', () => {
    const service = new AffiliatesService(
      mockRepository<Affiliate>(),
      mockRepository<Person>(),
      mockRepository<Leader>(),
      mockRepository<AffiliateClaimAttempt>(),
      mockRepository<SystemSetting>(),
      mockRepository<AffiliatePhotoReview>(),
    );
    expect(service).toBeDefined();
  });
});
