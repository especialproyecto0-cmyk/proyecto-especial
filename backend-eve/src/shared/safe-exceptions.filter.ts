import { ArgumentsHost, Catch, HttpServer, HttpStatus, IntrinsicException, Logger } from '@nestjs/common';
import { AbstractHttpAdapter, BaseExceptionFilter } from '@nestjs/core';
import { hideNumbers } from '../sensitive-log/sensitive-rules.js';
import { safeErrorStack, safeErrorText } from './safe-error.js';
import { isUsernameTakenError, USERNAME_TAKEN_MESSAGE } from '../tenancy/username-owners.js';

// Los errores que nadie atrapó (docs/seguridad/hallazgos.md, n.º 14).
//
// Nest, por defecto, responde «Internal server error» (bien) pero escribe en el registro
// el error ENTERO: si es de la base, con la consulta y sus valores (cédulas, nombres,
// celulares, direcciones). Este filtro hace lo mismo que el de Nest con la respuesta
// (igual cuerpo y estado; los HttpException ni los toca) y registra solo lo seguro:
// la ruta (sin lo que va después de «?» y con los números largos tapados), el tipo de
// error, el mensaje con los valores tapados, el código de Postgres y dónde pasó.
@Catch()
export class SafeExceptionsFilter extends BaseExceptionFilter {
  private static readonly safeLogger = new Logger('ExceptionsHandler');

  override handleUnknownError(exception: unknown, host: ArgumentsHost, applicationRef: AbstractHttpAdapter | HttpServer): void {
    // Dos campañas tomaron el mismo usuario a la vez y la base no dejó guardar la segunda (hallazgo n.º 8): no es un
    // error del servidor, la persona solo tiene que volver a intentarlo
    if (isUsernameTakenError(exception)) {
      const body = { statusCode: HttpStatus.CONFLICT, message: USERNAME_TAKEN_MESSAGE, error: 'Conflict' };
      const response = host.getArgByIndex(1);
      if (!applicationRef.isHeadersSent(response)) applicationRef.reply(response, body, body.statusCode);
      else applicationRef.end(response);
      SafeExceptionsFilter.safeLogger.warn(`${routeOf(host)} · un usuario que otra campaña tomó al mismo tiempo; se pidió volver a intentar`);
      return;
    }
    const body = this.isHttpError(exception)
      ? { statusCode: exception.statusCode, message: this.getHttpErrorMessage(exception) }
      : { statusCode: HttpStatus.INTERNAL_SERVER_ERROR, message: 'Internal server error' };
    const response = host.getArgByIndex(1);
    if (!applicationRef.isHeadersSent(response)) applicationRef.reply(response, body, body.statusCode);
    else applicationRef.end(response);

    if (exception instanceof IntrinsicException) return;
    SafeExceptionsFilter.safeLogger.error(`${routeOf(host)} · ${safeErrorText(exception)}`, safeErrorStack(exception));
  }
}

// «POST /affiliates/by-leader/…»: sin lo que va después de «?» (búsquedas, filtros)
function routeOf(host: ArgumentsHost): string {
  if (host.getType() !== 'http') return host.getType();
  const req = host.switchToHttp().getRequest<{ method?: string; originalUrl?: string; url?: string }>();
  const path = String(req?.originalUrl ?? req?.url ?? '').split('?')[0];
  return `${req?.method ?? '?'} ${hideNumbers(path).slice(0, 160)}`;
}
