import {
  campaignPhotoPrefix,
  deletePhotoPrefix,
} from '../storage/photo-storage.js';

// Las fotos de una campaña viven bajo c<id>/ en el bucket de fotos de Amazon
// (ver storage/photo-storage.ts). Se borran recién cuando vence el respaldo
// que se guardó antes de eliminarla (ver BackupsService.prune): mientras ese
// respaldo exista, la campaña se puede restaurar con sus fotos. Si falla,
// queda en el log y no afecta nada más.
export async function deleteCampaignPhotos(id: number): Promise<void> {
  try {
    await deletePhotoPrefix(campaignPhotoPrefix(id));
  } catch (err) {
    console.warn(
      `Campaña ${id}: no se pudieron borrar sus fotos de Amazon —`,
      err instanceof Error ? err.message : String(err),
    );
  }
}
