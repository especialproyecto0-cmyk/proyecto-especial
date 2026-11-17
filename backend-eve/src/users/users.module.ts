import { Module, forwardRef } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';
import { User } from './user.entity.js';
import { Person } from '../people/person.entity.js';
import { AuthModule } from '../auth/auth.module.js';
import { RemovedAccount } from './removed-account.entity.js';
import { RemovedAccountsService } from './removed-accounts.service.js';
import { RemovedAccountsController } from './removed-accounts.controller.js';

@Module({
  imports: [
    TenantDbModule.forFeature([User, Person, RemovedAccount]),
    forwardRef(() => AuthModule),
  ],
  controllers: [RemovedAccountsController, UsersController],
  providers: [UsersService, RemovedAccountsService],
  exports: [UsersService, RemovedAccountsService],
})
export class UsersModule {}
