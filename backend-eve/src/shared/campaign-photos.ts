// Las fotos de una campaña (que no es la principal) viven en sus propias
// carpetas de Cloudinary (ver campaignFolder). Se borran recién cuando vence
// el respaldo que se guardó antes de eliminarla (ver BackupsService.prune):
// mientras ese respaldo exista, la campaña se puede restaurar con sus fotos.
// Si falla, queda en el log y no afecta nada más.
export async function deleteCampaignPhotos(id: number): Promise<void> {
  try {
    const { cloudinary } = await import('./cloudinary.util.js');
    for (const base of [
      'eve-afiliados',
      'eve-pedagogia',
      'eve-pedagogia-afiliados',
    ]) {
      for (const type of ['authenticated', 'upload']) {
        for (let round = 0; round < 50; round++) {
          const res = await cloudinary.api.delete_resources_by_prefix(
            `${base}-c${id}/`,
            { type },
          );
          if (!res.partial) break;
        }
      }
    }
  } catch (err) {
    // El SDK de Cloudinary rechaza con { error: { message } }, no con un Error.
    const e = err as { message?: string; error?: { message?: string } };
    console.warn(
      `Campaña ${id}: no se pudieron borrar sus fotos de Cloudinary —`,
      e.message ?? e.error?.message ?? String(err),
    );
  }
}
