import { Module, forwardRef } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { jwtSecret } from './jwt-secret.js';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { JwtStrategy } from './jwt.strategy.js';
import { LoginAttempts } from './login-attempts.service.js';
import { TwoFactorService } from './two-factor.service.js';
import { PlatformSecurityController } from './platform-security.controller.js';
import { UsersModule } from '../users/users.module.js';
import { Leader } from '../leaders/leader.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';

@Module({
  imports: [
    forwardRef(() => UsersModule), // mismo truco, en el otro sentido
    // Directo aquí (sin importar LeadersModule/CoordinatorsModule enteros) para
    // poder revisar, al cambiar de rol, si esta cédula tiene fila en la OTRA
    // tabla — mismo patrón que UsersModule ya usa con Person.
    TenantDbModule.forFeature([Leader, Coordinator]),
    PassportModule.register({ defaultStrategy: 'jwt' }),
    // Clave de los tokens: ver jwt-secret.ts.
    JwtModule.register({
      secret: jwtSecret(),
      signOptions: { expiresIn: '8h' },
    }),
  ],
  controllers: [AuthController, PlatformSecurityController],
  providers: [AuthService, JwtStrategy, LoginAttempts, TwoFactorService],
  // LoginAttempts: Credenciales muestra quién está en pausa y lo desbloquea
  exports: [PassportModule, JwtModule, LoginAttempts],
})
export class AuthModule {}