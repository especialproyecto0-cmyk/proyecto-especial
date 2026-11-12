import { Global, Module } from '@nestjs/common';
import { GoogleUsageService } from './google-usage.service.js';
import { GoogleMapsController } from './google-maps.controller.js';

// Lo usado de Google Maps y su tope: lo comparten Transporte y Pedagogía
@Global()
@Module({
  controllers: [GoogleMapsController],
  providers: [GoogleUsageService],
  exports: [GoogleUsageService],
})
export class GoogleMapsModule {}
