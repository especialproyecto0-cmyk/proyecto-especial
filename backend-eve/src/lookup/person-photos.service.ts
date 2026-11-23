import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { buildPersonPhotos, PersonPhoto, PersonPhotoRows } from './person-photos.js';
import { photoThumbUrl, photoViewUrl } from '../storage/photo-storage.js';

const fullName = (alias: string) => `NULLIF(TRIM(COALESCE(${alias}."firstName", '') || ' ' || COALESCE(${alias}."lastName", '')), '')`;

// Fotos de una cédula para la ficha (ver person-photos.ts). Tres consultas
// chicas por cédula; las URLs se firman aquí mismo (es un cálculo local, no
// una llamada a Amazon), y el navegador solo descarga las imágenes cuando
// se despliega el renglón de fotos.
@Injectable()
export class PersonPhotosService {
  constructor(@InjectRepository(Affiliate) private readonly affiliatesRepository: Repository<Affiliate>) {}

  async getPhotos(cedula: string, role: string): Promise<PersonPhoto[]> {
    const m = this.affiliatesRepository.manager;
    const [registry, affiliateRows, notes, rounds, activities] = await Promise.all([
      // La de registro: la que tomó el coordinador (o el digitador) en cada registro suyo que entró
      m.query(
        `SELECT d.id, d."photoPath", coalesce(d."photoAt", d."createdAt") AS "photoAt", coalesce(s."enteredByName", s."enteredBy") AS "byName"
           FROM digitizer_drafts d JOIN digitizer_sheets s ON s.id = d."sheetId"
          WHERE d."personCedula" = $1 AND d."photoPath" IS NOT NULL AND d.result IN ('new', 'existing')
          ORDER BY d.id DESC
          LIMIT 20`,
        [cedula],
      ),
      m.query(`SELECT "photoPath", "photoStatus", "uploadedAt" FROM affiliates WHERE "personCedula" = $1`, [cedula]),
      m.query(
        `SELECT n.id, n."createdAt", n.status, n."leaderPhotoPath", n."housePhotoPath", ${fullName('p')} AS "pedagogoName"
           FROM pedagogy_notes n LEFT JOIN persons p ON p.cedula = n."reviewedByCedula"
          WHERE n."leaderCedula" = $1 AND (n."leaderPhotoPath" IS NOT NULL OR n."housePhotoPath" IS NOT NULL)
          ORDER BY n."createdAt" DESC, n.id DESC`,
        [cedula],
      ),
      m.query(
        `SELECT ph.id, ph."photoPath", ph."uploadedAt", r.name AS "roundName", ${fullName('p')} AS "pedagogoName"
           FROM affiliate_pedagogy_photos ph
           LEFT JOIN affiliate_pedagogy_rounds r ON r.id = ph."roundId"
           LEFT JOIN persons p ON p.cedula = ph."pedagogoCedula"
          WHERE ph."affiliateCedula" = $1
          ORDER BY ph."uploadedAt" DESC, ph.id DESC`,
        [cedula],
      ),
      // Las entregas de Actividades (punto 64), las más nuevas primero
      m.query(
        `SELECT d.id, d."photoPath", d."deliveredAt", d."updatedAt", a.name AS "activityName", d."deliveredByName" AS "byName", d."deliveredByRole" AS "byRole"
           FROM activity_deliveries d JOIN activities a ON a.id = d."activityId"
          WHERE d."leaderCedula" = $1
          ORDER BY d."deliveredAt" DESC, d.id DESC
          LIMIT 50`,
        [cedula],
      ),
    ]);
    const rows: PersonPhotoRows = { registry, affiliate: affiliateRows[0] ?? null, notes, rounds, activities };
    const hasAny =
      registry.length > 0 || (rows.affiliate?.photoPath && role === 'admin') || notes.length > 0 || rounds.length > 0 || activities.length > 0;
    if (!hasAny) return [];

    // Las direcciones se firman antes (es asíncrono) y el armado las toma de aquí
    const pairs: Array<[string, Date | string | null]> = [];
    for (const r of registry as NonNullable<PersonPhotoRows['registry']>) pairs.push([r.photoPath, r.photoAt]);
    if (rows.affiliate?.photoPath) pairs.push([rows.affiliate.photoPath, rows.affiliate.uploadedAt]);
    for (const n of notes as PersonPhotoRows['notes']) {
      if (n.leaderPhotoPath) pairs.push([n.leaderPhotoPath, n.createdAt]);
      if (n.housePhotoPath) pairs.push([n.housePhotoPath, n.createdAt]);
    }
    for (const r of rounds as PersonPhotoRows['rounds']) pairs.push([r.photoPath, r.uploadedAt]);
    for (const a of activities as NonNullable<PersonPhotoRows['activities']>) pairs.push([a.photoPath, a.updatedAt]);
    const urls = new Map<string, string | null>();
    const thumbs = new Map<string, string | null>();
    await Promise.all(
      pairs.map(async ([path, at]) => {
        urls.set(path, await photoViewUrl(path, at));
        thumbs.set(path, await photoThumbUrl(path, at));
      }),
    );
    return buildPersonPhotos(
      rows,
      (path) => urls.get(path) ?? null,
      role === 'admin',
      (path) => thumbs.get(path) ?? null,
    );
  }
}
