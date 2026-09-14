import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { AppModule } from './app.module.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function bootstrap() {
  // NestExpressApplication (en vez del tipo genérico) nos habilita useStaticAssets
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Sirve todo lo que esté en la carpeta uploads/ bajo la ruta /uploads/...
  // Ej: uploads/photos/foto.jpg queda accesible en http://localhost:3000/uploads/photos/foto.jpg
  app.useStaticAssets(join(__dirname, '..', 'uploads'), {
    prefix: '/uploads/',
  });

  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();