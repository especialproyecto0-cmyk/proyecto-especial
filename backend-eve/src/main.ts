import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { AppModule } from './app.module.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // GET /affiliates y similares mandan hasta 40 mil filas con sus relaciones —
  // varios MB de JSON sin comprimir. gzip los deja en una fracción de eso,
  // sin tocar ni un endpoint: es solo el transporte.
  app.use(compression());

  // Habilita CORS: permite que el frontend (en otro puerto/origen) haga peticiones aquí.
  // En desarrollo permitimos el puerto típico de Vite; en producción habría que
  // restringirlo al dominio real donde viva el frontend
  app.enableCors({
    origin: 'http://localhost:5173',
    credentials: true,
  });

  app.useStaticAssets(join(__dirname, '..', 'uploads'), {
    prefix: '/uploads/',
  });

  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();