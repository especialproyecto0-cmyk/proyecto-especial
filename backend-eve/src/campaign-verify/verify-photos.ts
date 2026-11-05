import { photoThumbUrl, photoViewUrl } from '../storage/photo-storage.js'

// La foto de la persona (la de registro, no la del volante) de cada fila de la
// lista del verificador: la pequeña para la tabla y la grande para verla al
// tocarla. Las direcciones son firmadas y duran unas horas; firmarlas no
// consulta a Amazon (se arman aquí).
export async function personPhotos(rows: Array<Record<string, any>>): Promise<Map<string, { thumb: string | null; full: string | null }>> {
  const out = new Map<string, { thumb: string | null; full: string | null }>()
  await Promise.all(
    rows
      .filter((r) => r.photoPath)
      .map(async (r) => {
        const [thumb, full] = await Promise.all([photoThumbUrl(r.photoPath, r.photoAt), photoViewUrl(r.photoPath, r.photoAt)])
        if (thumb || full) out.set(String(r.cedula), { thumb, full })
      }),
  )
  return out
}
