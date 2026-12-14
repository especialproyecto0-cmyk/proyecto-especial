import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { UsersModule } from '../users/users.module.js';
import { AffiliatesModule } from '../affiliates/affiliates.module.js';
import { LeadersModule } from '../leaders/leaders.module.js';
import { CoordinatorsModule } from '../coordinators/coordinators.module.js';
import { PeopleModule } from '../people/people.module.js';
import { SystemSetting } from '../system/system-setting.entity.js';
import { User } from '../users/user.entity.js';
import { Person } from '../people/person.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { AffiliateClaimAttempt } from '../affiliates/affiliate-claim-attempt.entity.js';
import { Group } from '../groups/group.entity.js';
import { DigitizerAssignment } from './digitizer-assignment.entity.js';
import { DigitizerRequest } from './digitizer-request.entity.js';
import { DigitizerSheet } from './digitizer-sheet.entity.js';
import { DigitizerDraft } from './digitizer-draft.entity.js';
import { DigitizerAlert } from './digitizer-alert.entity.js';
import { DigitizerSheetsService } from './digitizer-sheets.service.js';
import { DigitizersService } from './digitizers.service.js';
import { DigitizerController, DigitizerRequestsController, DigitizersController } from './digitizers.controller.js';
import { CoordinatorDigitService } from './coordinator-digit.service.js';
import {
  CoordinatorAccessController,
  CoordinatorDigitController,
  CoordinatorHelpersController,
  CoordinatorVerifyController,
  LeaderDigitController,
} from './coordinator-digit.controller.js';
import { LeaderDigitService } from './leader-digit.service.js';
import { CoordinatorHelpersService } from './coordinator-helpers.service.js';
import { RequiredFieldsService } from './required-fields.service.js';
import { RequiredFieldOverride } from './required-field-override.entity.js';

@Module({
  imports: [
    TenantDbModule.forFeature([User, Person, Leader, Coordinator, Affiliate, AffiliateClaimAttempt, Group, DigitizerAssignment, DigitizerRequest, DigitizerSheet, DigitizerDraft, DigitizerAlert, SystemSetting, RequiredFieldOverride]),
    AuthModule,
    UsersModule,
    AffiliatesModule,
    LeadersModule,
    CoordinatorsModule,
    PeopleModule,
  ],
  controllers: [
    DigitizersController,
    DigitizerController,
    DigitizerRequestsController,
    CoordinatorDigitController,
    CoordinatorVerifyController,
    CoordinatorAccessController,
    CoordinatorHelpersController,
    LeaderDigitController,
  ],
  providers: [DigitizersService, DigitizerSheetsService, CoordinatorDigitService, CoordinatorHelpersService, LeaderDigitService, RequiredFieldsService],
})
export class DigitizersModule {}
