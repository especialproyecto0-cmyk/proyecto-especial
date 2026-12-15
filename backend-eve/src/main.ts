import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import pg from 'pg';
import type { Request, Response, NextFunction } from 'express';
import { AppModule } from './app.module.js';
import { TenancyService } from './tenancy/tenancy.service.js';
import { tenantMiddleware } from './tenancy/tenant.middleware.js';
import { corsOrigins, originAllowed } from './shared/cors-origins.js';
import { SafeExceptionsFilter } from './shared/safe-exceptions.filter.js';
import { bodyTextLimit } from './shared/text-limits.js';
import { productionKeyProblems } from './auth/jwt-secret.js';

// Columnas `timestamp` (sin zona horaria) se llenan de DOS formas distintas:
// (a) CURRENT_TIMESTAMP calculado POR POSTGRES (ej. @CreateDateColumn) — en
// UTC, porque Railway corre en UTC; (b) un new Date() puesto por este mismo
// backend antes de guardar (ej. locationUpdatedAt del Pedagogo) — que "pg"
// (el driver), por defecto, escribe en la hora LOCAL de la PC donde corre
// este backend (Colombia, UTC-5), no en UTC. Sin parseInputDatesAsUTC, esas
// dos formas quedan en zonas horarias distintas dentro de la MISMA columna.
// parseInputDatesAsUTC hace que (b) también se escriba en UTC, y el
// setTypeParser de abajo hace que TODA lectura se interprete como UTC — con
// las dos juntas, toda hora guardada por este backend queda en UTC de
// verdad, sin importar cuál de los dos caminos la puso ahí. 1114 es el OID de
// "timestamp" en Postgres.
pg.defaults.parseInputDatesAsUTC = true;
pg.types.setTypeParser(1114, (value: string) => new Date(value + 'Z'));

async function bootstrap() {
  // En producción, sin las llaves no se arranca (hallazgo n.º 26): sin JWT_SECRET los pases se firmarían con una llave
  // que está en el código y cualquiera que lo haya visto podría entrar como el Super Admin. Mejor un despliegue que
  // falla con el motivo en Deploy Logs que un servidor abierto. Los valores nunca se escriben.
  const keys = productionKeyProblems();
  const keyLog = new Logger('Llaves');
  for (const warning of keys.warnings) keyLog.warn(warning);
  // Fuera de producción (tu computador) se sigue con la de desarrollo, pero se dice: si este servidor es de verdad, hay
  // que ponerle NODE_ENV=production y sus llaves
  if (!keys.errors.length && !process.env.JWT_SECRET?.trim())
    keyLog.warn('Sin JWT_SECRET: los pases se firman con la llave de desarrollo, que está en el código. Solo sirve en tu computador.');
  if (keys.errors.length) {
    for (const error of keys.errors) keyLog.error(error);
    keyLog.error('El servidor no arranca hasta que estén. Después de ponerlas, vuelve a desplegar.');
    process.exit(1);
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // No anunciar con qué está hecho el servidor
  app.disable('x-powered-by');

  // Habilita CORS: permite que el frontend (en otro puerto/origen) haga peticiones aquí.
  // Va PRIMERO, antes de los filtros de abajo: sus respuestas (cuenta
  // suspendida, función que no es de la campaña) también necesitan los
  // encabezados de CORS — sin ellos el navegador las descarta y la app no ve el mensaje.
  // Por defecto, solo el puerto típico de Vite en localhost — igual que antes.
  // CORS_ORIGIN (opcional, lista separada por comas) permite agregar otros
  // orígenes sin tocar código, por ejemplo para probar desde el celular por
  // wifi: CORS_ORIGIN=http://localhost:5173,http://192.168.1.5:5173
  // Además, la dirección neutra del modo discreto, si el Super Admin puso una
  // (ver docs/adr/0011): se lee de la memoria, que se repasa cada 10 s.
  const origins = corsOrigins(process.env.CORS_ORIGIN);
  // Queda en los logs (Railway → Deploy Logs) a quién se le da permiso
  new Logger('CORS').log(`Permitido para: ${origins.join(', ')} (y la dirección neutra, si hay)`);
  const tenancy = app.get(TenancyService);
  app.enableCors({
    origin: (origin: string | undefined, done: (err: Error | null, allow?: boolean) => void) =>
      done(null, originAllowed(origin, origins, tenancy.neutralHost())),
    credentials: true,
  });

  // GET /affiliates y similares mandan hasta 40 mil filas con sus relaciones —
  // varios MB de JSON sin comprimir. gzip los deja en una fracción de eso,
  // sin tocar ni un endpoint: es solo el transporte.
  app.use(compression());

  // Hasta 5 MB de JSON por petición (el límite por defecto, 100 KB, no
  // alcanza para borrar en bloque miles de llamadas por su número).
  app.useBodyParser('json', { limit: '5mb' });
  // …pero ningún texto suelto de más de 20.000 letras (ver shared/text-limits.ts, tanda A2)
  app.use(bodyTextLimit);

  // Interruptor de "cuenta suspendida": para instalaciones de clientes que
  // corren fuera de tu control directo, ACCOUNT_ACTIVE=false en las variables
  // de entorno (ej. del dashboard de Railway) bloquea TODA la API al instante
  // — incluido el login — sin tocar nada de la base de datos ni del código.
  // Por defecto (variable ausente) la cuenta está activa, como siempre.
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (process.env.ACCOUNT_ACTIVE === 'false') {
      res.status(403).json({ message: 'Cuenta suspendida. Contacta a tu proveedor.' });
      return;
    }
    next();
  });

  // Cada petición con sesión corre dentro de SU campaña (ver tenant.middleware.ts).
  app.use(tenantMiddleware(app.get(TenancyService)));

  // La carpeta uploads/ NO se publica: ahí queda el censo que sube el Super Admin
  // (uploads/census/censo.dbf, cédula y dónde vota de todo el censo) y se lo
  // llevaba cualquiera, sin sesión (docs/seguridad/hallazgos.md, n.º 13).
  // Ninguna pantalla la usa: las fotos van por Amazon con permisos firmados.

  // Los errores que nadie atrapó: la respuesta sigue igual (500 genérico), pero el
  // registro del servidor ya no lleva los valores de la consulta (cédulas,
  // celulares, direcciones; hallazgo n.º 14). Ver shared/safe-exceptions.filter.ts.
  app.useGlobalFilters(new SafeExceptionsFilter(app.getHttpAdapter()));

  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();