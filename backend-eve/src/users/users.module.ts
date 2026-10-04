import { Module, forwardRef } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';
import { User } from './user.entity.js';
import { Person } from '../people/person.entity.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [
    TenantDbModule.forFeature([User, Person]),
    forwardRef(() => AuthModule),
  ],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}