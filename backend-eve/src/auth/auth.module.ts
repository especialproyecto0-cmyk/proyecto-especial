import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { JwtStrategy } from './jwt.strategy.js';
import { UsersModule } from '../users/users.module.js';
import { Leader } from '../leaders/leader.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';

@Module({
  imports: [
    forwardRef(() => UsersModule), // mismo truco, en el otro sentido
    // Directo aquí (sin importar LeadersModule/CoordinatorsModule enteros) para
    // poder revisar, al cambiar de rol, si esta cédula tiene fila en la OTRA
    // tabla — mismo patrón que UsersModule ya usa con Person.
    TypeOrmModule.forFeature([Leader, Coordinator]),
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.register({
      secret: 'eve-dev-secret-cambiar-en-produccion',
      signOptions: { expiresIn: '8h' },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy],
  exports: [PassportModule, JwtModule],
})
export class AuthModule {}