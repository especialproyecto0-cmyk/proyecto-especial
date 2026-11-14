import { AsyncLocalStorage } from 'node:async_hooks';
import type { DataSource } from 'typeorm';
import type { DeviceDescription } from '../auth/session-device.js';

// La campaña de la operación en curso (la petición, o lo que se corrió con
// TenancyService.run). Vive aquí, suelta, para que funciones que no son
// servicios de Nest (ej. las llaves de las fotos en storage/photo-storage.ts)
// también puedan leerla.
export interface TenantStore {
  campaignId: number;
  dataSource: DataSource;
  // Quién hizo la petición (del token), si la hizo alguien: ej. para anotar
  // quién escribió un barrio nuevo (ver neighborhoods/neighborhood-registry.ts)
  user?: { username: string; role: string; impersonatedBy?: string; device?: DeviceDescription };
}

export const tenantStorage = new AsyncLocalStorage<TenantStore>();
