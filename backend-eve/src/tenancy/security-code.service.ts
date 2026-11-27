import { BadRequestException, HttpException, HttpStatus, Injectable, Logger, Optional, UnauthorizedException } from '@nestjs/common';
import { InMemoryLoginAttempts, LOGIN_PAUSE_MINUTES, LoginAttemptsBase, LoginPausedException } from '../auth/login-attempts.service.js';
import type { SensitiveLogService } from '../sensitive-log/sensitive-log.service.js';
import { LEGACY_SECURITY_CODE } from './campaign.entity.js';
import { tenantStorage } from './tenant-context.js';
import type { TenancyService } from './tenancy.service.js';

// El código de seguridad de la campaña (lo pone el Super Admin): lo piden los borrados grandes,
// restablecer la contraseña de otro Admin y leer las notas del Visor. Antes solo las notas
// contaban los intentos; en los borrados se podía probar sin parar hasta acertar (hallazgo
// n.º 15 de docs/seguridad/hallazgos.md). Ahora todos pasan por aquí, con UN contador por
// campaña y por cuenta: 5 malos seguidos y espera de 15 minutos en todos, como al entrar.
// Al 5.º queda en el Historial (sin el código, claro).

export const WRONG_SECURITY_CODE = 'Código de seguridad incorrecto';

// Lo que ve la persona: el aviso de siempre y, cuando quedan 1 o 2, cuántos le quedan
export function wrongCodeText(attemptsLeft: number | null | undefined): string {
  if (attemptsLeft !== 1 && attemptsLeft !== 2) return WRONG_SECURITY_CODE;
  const left = attemptsLeft === 1 ? 'Te queda 1 intento' : 'Te quedan 2 intentos';
  return `${WRONG_SECURITY_CODE}. ${left}; después hay que esperar ${LOGIN_PAUSE_MINUTES} minutos.`;
}

export function pausedText(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return `Pusiste mal el código de seguridad 5 veces. Espera ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'} y vuelve a intentarlo.`;
}

@Injectable()
export class SecurityCodeService {
  private readonly logger = new Logger('Código de seguridad');

  constructor(
    private readonly tenancy?: Pick<TenancyService, 'currentSecurityCode' | 'currentCampaignId'>,
    private readonly attempts: LoginAttemptsBase = new InMemoryLoginAttempts(),
    @Optional() private readonly sensitive?: Pick<SensitiveLogService, 'record'>,
  ) {}

  // De quién son los intentos: la campaña y la cuenta de la petición
  private who(): { key: string; campaignId: number; username: string } {
    const store = tenantStorage.getStore();
    const campaignId = store?.campaignId ?? this.tenancy?.currentCampaignId() ?? 0;
    const username = store?.user?.username ?? 'sin-usuario';
    return { key: `codigo-seguridad:${campaignId}:${username}`, campaignId, username };
  }

  // Revisa el código. Malo: 400 con cuántos quedan (nunca 401: sacaría a la persona de EVE);
  // en espera: 429 con los segundos que faltan.
  async assert(given: unknown): Promise<void> {
    const expected = this.tenancy?.currentSecurityCode() ?? LEGACY_SECURITY_CODE;
    const { key, campaignId, username } = this.who();
    try {
      await this.attempts.guardCode(
        key,
        async () => {
          const text = typeof given === 'string' || typeof given === 'number' ? String(given).trim() : '';
          if (text !== expected) throw new UnauthorizedException(WRONG_SECURITY_CODE);
          return true;
        },
        undefined,
        WRONG_SECURITY_CODE,
      );
    } catch (err) {
      if (err instanceof UnauthorizedException) {
        const body = err.getResponse() as { attemptsLeft?: number };
        const attemptsLeft = body?.attemptsLeft ?? null;
        throw new BadRequestException({ message: wrongCodeText(attemptsLeft), attemptsLeft, pauseMinutes: LOGIN_PAUSE_MINUTES });
      }
      if (err instanceof LoginPausedException) {
        const body = err.getResponse() as { retryAfterSeconds?: number };
        const seconds = Number(body?.retryAfterSeconds) || LOGIN_PAUSE_MINUTES * 60;
        // Justo al 5.º malo (no en cada intento durante la espera): al Historial y a los registros
        if (err.afterWrongPassword) await this.notePause(campaignId, username);
        throw new HttpException(
          { message: pausedText(seconds), retryAfterSeconds: seconds, pauseMinutes: LOGIN_PAUSE_MINUTES },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      throw err;
    }
  }

  private async notePause(campaignId: number, username: string): Promise<void> {
    this.logger.warn(`5 códigos malos seguidos de la cuenta «${username}» en la campaña ${campaignId}: espera de ${LOGIN_PAUSE_MINUTES} minutos`);
    await this.sensitive
      ?.record({
        kind: 'config',
        title: 'Puso mal el código de seguridad 5 veces seguidas',
        tags: [`Espera de ${LOGIN_PAUSE_MINUTES} minutos`],
        facts: [['Qué pasó', `5 códigos equivocados seguidos; no puede volver a intentarlo en ${LOGIN_PAUSE_MINUTES} minutos`]],
      })
      .catch(() => undefined);
  }
}
