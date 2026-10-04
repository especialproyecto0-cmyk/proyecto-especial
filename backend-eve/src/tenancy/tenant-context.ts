import { AsyncLocalStorage } from 'node:async_hooks';
import type { DataSource } from 'typeorm';

// La campaña de la operación en curso (la petición, o lo que se corrió con
// TenancyService.run). Vive aquí, suelta, para que funciones que no son
// servicios de Nest (ej. campaignFolder) también puedan leerla.
export interface TenantStore {
  campaignId: number;
  dataSource: DataSource;
  // La campaña de siempre (la primera): guarda sus fotos donde siempre.
  isDefault: boolean;
}

export const tenantStorage = new AsyncLocalStorage<TenantStore>();

// Carpeta de Cloudinary de la campaña activa. Las fotos se guardan por cédula
// (eve-afiliados/<cédula>), y la misma cédula puede estar en dos campañas: sin
// carpeta propia, una campaña "reconectaría" la foto de otra. La campaña de
// siempre sigue usando las carpetas de siempre (sus fotos ya están ahí).
export function campaignFolder(base: string): string {
  const store = tenantStorage.getStore();
  return !store || store.isDefault ? base : `${base}-c${store.campaignId}`;
}
