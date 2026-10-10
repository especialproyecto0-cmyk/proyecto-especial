// Cloudinary entrega una foto con cualquier número de versión en la URL (no
// entra en la firma), así que se usa el momento en que se subió: una foto que
// se reemplazó en el mismo public_id (overwrite) sale con URL nueva y ni el
// CDN ni el navegador muestran la vieja que tenían guardada.
export function photoVersion(
  uploadedAt: Date | string | null | undefined,
): number | undefined {
  const ms = uploadedAt ? new Date(uploadedAt).getTime() : NaN;
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : undefined;
}
