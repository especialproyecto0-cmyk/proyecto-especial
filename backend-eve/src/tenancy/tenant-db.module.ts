import { DynamicModule, Module, Provider } from '@nestjs/common';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { isGlobalEntity } from './entities.js';
import { TenancyService } from './tenancy.service.js';

// Reemplaza a TenantDbModule.forFeature([...]) en todos los módulos: entrega
// los MISMOS @InjectRepository(Entidad) de siempre, pero
// - para lo compartido (censo, puestos, campañas) → el repositorio normal;
// - para lo de cada campaña → uno que usa la campaña de la petición en curso
//   (ver TenancyService.repositoryProxy).
@Module({})
export class TenantDbModule {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
  static forFeature(entities: Function[]): DynamicModule {
    const providers: Provider[] = entities.map((entity) =>
      isGlobalEntity(entity)
        ? { provide: getRepositoryToken(entity), useFactory: (ds: DataSource) => ds.getRepository(entity), inject: [getDataSourceToken()] }
        : { provide: getRepositoryToken(entity), useFactory: (tenancy: TenancyService) => tenancy.repositoryProxy(entity), inject: [TenancyService] },
    );
    return { module: TenantDbModule, providers, exports: providers };
  }
}
