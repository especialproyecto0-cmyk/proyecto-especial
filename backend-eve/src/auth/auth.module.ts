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
    // JWT_SECRET (opcional): en producción, cada instalación (la tuya y la de
    // cada cliente) debe tener la suya propia en Railway, generada al azar —
    // sin esto, cualquiera que vea el código podría fabricarse un token válido
    // de admin para CUALQUIER instalación que corra sin su propia variable.
    // Sin la variable (como en desarrollo local), sigue funcionando con esta
    // clave fija de siempre, para no romper nada mientras tanto.
    JwtModule.register({
      secret: process.env.JWT_SECRET ?? 'eve-dev-secret-cambiar-en-produccion',
      signOptions: { expiresIn: '8h' },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy],
  exports: [PassportModule, JwtModule],
})
export class AuthModule {}