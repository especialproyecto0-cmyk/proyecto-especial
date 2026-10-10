import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { buildPersonPhotos, PersonPhoto, PersonPhotoRows } from './person-photos.js';
import { photoVersion } from '../shared/photo-version.js';

const fullName = (alias: string) => `NULLIF(TRIM(COALESCE(${alias}."firstName", '') || ' ' || COALESCE(${alias}."lastName", '')), '')`;

// Fotos de una cédula para la ficha (ver person-photos.ts). Tres consultas
// chicas por cédula; las URLs se firman aquí mismo (es un cálculo local, no
// una llamada a Cloudinary), y el navegador solo descarga las imágenes cuando
// se despliega el renglón de fotos.
@Injectable()
export class PersonPhotosService {
  constructor(@InjectRepository(Affiliate) private readonly affiliatesRepository: Repository<Affiliate>) {}

  async getPhotos(cedula: string, role: string): Promise<PersonPhoto[]> {
    const m = this.affiliatesRepository.manager;
    const [affiliateRows, notes, rounds] = await Promise.all([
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
    ]);
    const rows: PersonPhotoRows = { affiliate: affiliateRows[0] ?? null, notes, rounds };
    const hasAny = (rows.affiliate?.photoPath && role === 'admin') || notes.length > 0 || rounds.length > 0;
    if (!hasAny) return [];

    const { cloudinary } = await import('../shared/cloudinary.util.js');
    // Fotos de antes de las fotos privadas quedaron como URL pública completa:
    // esas van tal cual (igual que en GET /affiliates/:cedula/photo-url).
    const sign = (path: string, uploadedAt?: string | Date) =>
      path.startsWith('http')
        ? path
        : cloudinary.url(path, { type: 'authenticated', sign_url: true, secure: true, version: photoVersion(uploadedAt) });
    return buildPersonPhotos(rows, sign, role === 'admin');
  }
}
