import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import pg from 'pg';
import type { Request, Response, NextFunction } from 'express';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { AppModule } from './app.module.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Las columnas `timestamp` (sin zona horaria, ej. @CreateDateColumn) se llenan
// con CURRENT_TIMESTAMP calculado POR POSTGRES — y Railway corre en UTC. Pero
// "pg" (el driver), por defecto, interpreta esos valores leídos como si fueran
// hora LOCAL de la PC donde corre este backend — con el backend corriendo en
// Colombia (UTC-5), toda hora guardada salía corrida 5 horas al mostrarla
// (ej. la hora de una nota de Pedagogía). 1114 es el OID de "timestamp" en
// Postgres — esto le dice que las lea como lo que de verdad son: UTC.
pg.types.setTypeParser(1114, (value: string) => new Date(value + 'Z'));

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // GET /affiliates y similares mandan hasta 40 mil filas con sus relaciones —
  // varios MB de JSON sin comprimir. gzip los deja en una fracción de eso,
  // sin tocar ni un endpoint: es solo el transporte.
  app.use(compression());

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

  // Habilita CORS: permite que el frontend (en otro puerto/origen) haga peticiones aquí.
  // Por defecto, solo el puerto típico de Vite en localhost — igual que antes.
  // CORS_ORIGIN (opcional, lista separada por comas) permite agregar otros
  // orígenes sin tocar código, por ejemplo para probar desde el celular por
  // wifi: CORS_ORIGIN=http://localhost:5173,http://192.168.1.5:5173
  const corsOrigins = (process.env.CORS_ORIGIN ?? 'http://localhost:5173').split(',').map((o) => o.trim());
  app.enableCors({
    origin: corsOrigins,
    credentials: true,
  });

  app.useStaticAssets(join(__dirname, '..', 'uploads'), {
    prefix: '/uploads/',
  });

  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();