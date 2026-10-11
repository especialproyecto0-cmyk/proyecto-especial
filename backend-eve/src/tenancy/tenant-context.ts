import { AsyncLocalStorage } from 'node:async_hooks';
import type { DataSource } from 'typeorm';

// La campaña de la operación en curso (la petición, o lo que se corrió con
// TenancyService.run). Vive aquí, suelta, para que funciones que no son
// servicios de Nest (ej. las llaves de las fotos en storage/photo-storage.ts)
// también puedan leerla.
export interface TenantStore {
  campaignId: number;
  dataSource: DataSource;
}

export const tenantStorage = new AsyncLocalStorage<TenantStore>();
