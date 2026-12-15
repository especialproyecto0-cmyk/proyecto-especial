import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Person } from './person.entity.js';
import { findInParts } from '../shared/in-parts.js';
import { colombiaDayStart } from '../digitizers/digitizer-rules.js';
import {
  campaignPhotoPrefix,
  currentCampaignId,
  deletePhoto,
  isPersonPhotoKey,
  isRegistryPhotoKey,
  personPhotoKey,
  photoThumbUrl,
  photoUploadTicket,
  photoViewUrl,
  isS3Key,
  readPhoto,
} from '../storage/photo-storage.js';

// La foto de la persona: una por cédula, la misma si es coordinador, líder y
// afiliado a la vez (no tiene nada que ver con la foto del volante que valida
// el Revisor). La ponen:
// - el Admin o el Supervisor, desde la ficha: ponerla, cambiarla o quitarla;
// - el Admin en bloque (Cargas › Fotos de personas), con la cédula como nombre
//   de cada archivo: solo a quien no tiene, salvo que diga «Reemplazar esas»;
// - el coordinador desde Digitar: la suya y la de sus líderes, solo si no
//   tienen (ver CoordinatorDigitService). Después solo el Admin la cambia;
// - el digitador, al digitar a alguien (opcional): la de esa persona, solo
//   si no tiene (ver DigitizersService.savePersonPhoto); en modo planilla va
//   con el registro y queda como foto de registro al integrarla;
// - y la foto de registro: la que tomó el coordinador (o el digitador, en
//   modo planilla) al digitar a un afiliado, cuando ese registro entra a la
//   base y la persona no tenía (ver DigitizerSheetsService.integrate). Esa sigue siendo la del registro: al
//   cambiarla o quitarla no se borra el archivo (ver isRegistryPhotoKey).
// El navegador la sube directo a Amazon con un permiso firmado y después se
// guarda aquí el camino (ver personPhotoKey).

export type PhotoByRole = 'admin' | 'supervisor' | 'coordinator' | 'digitador' | 'leader';
export interface PhotoBy {
  name: string;
  role: PhotoByRole;
  cedula: string | null;
}

export interface PersonPhotoView {
  url: string | null;
  thumbUrl: string | null;
  at: Date | null;
  byName: string | null;
  byRole: string | null;
  // 'registro': la que tomó el coordinador al digitarlo; 'persona': la pusieron aparte
  kind: 'registro' | 'persona';
}

export const ALREADY_HAS_PHOTO = 'Ya tiene foto. Para cambiarla, comunícate con el admin.';
const MAX_CHECK = 20_000;
const MAX_BATCH = 50;
const MAX_IMAGES = 30;
// El camino es de esta campaña (c<campaña>/…). Uno guardado con el camino de otra campaña no se muestra, no se lee ni
// se borra desde aquí (hallazgo n.º 150: la ruta que lo dejaba guardar ya no está, y esto cuida lo que ya hubiera)
function ownKey(key: string | null | undefined): key is string {
  try {
    return isS3Key(key) && key.startsWith(campaignPhotoPrefix(currentCampaignId()));
  } catch {
    return false;
  }
}
const fullName = (first?: string | null, last?: string | null) => (first ? `${first} ${last ?? ''}`.trim() : '');

// Las cédulas de una lista que manda la pantalla (sin repetir ni vacías)
export function cleanCedulaList(input: unknown, max: number): string[] | { error: string } {
  const list = [...new Set((Array.isArray(input) ? input : []).map((c) => String(c ?? '').trim()).filter(Boolean))];
  if (list.length === 0) return { error: 'No llegó ninguna cédula' };
  if (list.length > max) return { error: `Máximo ${max.toLocaleString('es-CO')} a la vez` };
  return list;
}

@Injectable()
export class PersonPhotoService {
  constructor(@InjectRepository(Person) private readonly peopleRepository: Repository<Person>) {}

  // Quién la pone (Admin o Supervisor), con su nombre para la ficha
  async byOf(me: { username: string; role: string; personCedula: string }): Promise<PhotoBy> {
    const p = await this.peopleRepository.findOne({ where: { cedula: me.personCedula }, select: ['cedula', 'firstName', 'lastName'] });
    return { name: fullName(p?.firstName, p?.lastName) || me.username, role: me.role as PhotoByRole, cedula: me.personCedula ?? null };
  }

  // Lo que muestra la pantalla de una foto (null si no tiene)
  async view(p: Pick<Person, 'photoPath' | 'photoAt' | 'photoByName' | 'photoByRole'> | null | undefined): Promise<PersonPhotoView | null> {
    if (!ownKey(p?.photoPath)) return null;
    const [url, thumbUrl] = await Promise.all([photoViewUrl(p.photoPath, p.photoAt), photoThumbUrl(p.photoPath, p.photoAt)]);
    return {
      url,
      thumbUrl,
      at: p.photoAt ?? null,
      byName: p.photoByName ?? null,
      byRole: p.photoByRole ?? null,
      kind: isRegistryPhotoKey(p.photoPath) ? 'registro' : 'persona',
    };
  }

  async photoOf(cedula: string) {
    const person = await this.peopleRepository.findOne({
      where: { cedula },
      select: ['cedula', 'photoPath', 'photoAt', 'photoByName', 'photoByRole'],
    });
    if (!person) throw new NotFoundException('No hay nadie con esa cédula');
    return { photo: await this.view(person) };
  }

  // La foto para el PDF de la ficha (que se arma en el navegador): la
  // miniatura, como «data:image/jpeg;base64,…». image null si no tiene.
  async image(cedula: string) {
    const person = await this.peopleRepository.findOne({ where: { cedula }, select: ['cedula', 'photoPath'] });
    if (!person) throw new NotFoundException('No hay nadie con esa cédula');
    const bytes = ownKey(person.photoPath) ? await readPhoto(person.photoPath).catch(() => null) : null;
    if (!bytes) return { image: null };
    return { image: `data:image/jpeg;base64,${bytes.toString('base64')}`, kind: isRegistryPhotoKey(person.photoPath) ? 'registro' : 'persona' };
  }

  // Permiso para subir una foto nueva de esa persona (cada una con su propio camino)
  async ticket(cedula: string, { onlyIfEmpty = false } = {}) {
    const person = await this.peopleRepository.findOne({ where: { cedula }, select: ['cedula', 'photoPath'] });
    if (!person) throw new NotFoundException('No hay nadie con esa cédula');
    if (onlyIfEmpty && person.photoPath) throw new ConflictException(ALREADY_HAS_PHOTO);
    return photoUploadTicket(personPhotoKey(cedula));
  }

  // Guarda la foto que ya se subió. replace: false (el coordinador y la carga
  // en bloque sin «Reemplazar») solo la pone si no tenía: si en el camino otro
  // la puso, la que acaba de subir se borra y no pisa la que quedó.
  async save(cedula: string, key: unknown, by: PhotoBy, { replace }: { replace: boolean }, now = new Date()) {
    if (!isPersonPhotoKey(key, cedula)) throw new BadRequestException('Foto inválida');
    const patch = { photoPath: key, photoAt: now, photoByName: by.name, photoByRole: by.role, photoByCedula: by.cedula };
    if (!replace) {
      const result = await this.peopleRepository
        .createQueryBuilder()
        .update(Person)
        .set(patch)
        .where('cedula = :cedula AND "photoPath" IS NULL', { cedula })
        .execute();
      if (result.affected) return { saved: true, at: now };
      const current = await this.peopleRepository.findOne({ where: { cedula }, select: ['cedula', 'photoPath'] });
      // Se borra solo lo que acaba de subir: nunca la foto que ya tiene (aunque le manden su mismo camino;
      // hallazgo n.º 43)
      if (current?.photoPath !== key) await this.removeFiles(key);
      if (!current) throw new NotFoundException('No hay nadie con esa cédula');
      throw new ConflictException(ALREADY_HAS_PHOTO);
    }
    const before = await this.peopleRepository.findOne({ where: { cedula }, select: ['cedula', 'photoPath'] });
    if (!before) {
      await this.removeFiles(key);
      throw new NotFoundException('No hay nadie con esa cédula');
    }
    await this.peopleRepository.update({ cedula }, patch);
    if (before.photoPath && before.photoPath !== key) await this.removeFiles(before.photoPath);
    return { saved: true, at: now };
  }

  async remove(cedula: string) {
    const before = await this.peopleRepository.findOne({ where: { cedula }, select: ['cedula', 'photoPath'] });
    if (!before) throw new NotFoundException('No hay nadie con esa cédula');
    if (!before.photoPath) return { removed: true };
    await this.peopleRepository.update({ cedula }, { photoPath: null, photoAt: null, photoByName: null, photoByRole: null, photoByCedula: null });
    await this.removeFiles(before.photoPath);
    return { removed: true };
  }

  // La foto y su miniatura. Si Amazon no responde, quedan sueltas pero nadie
  // las usa. La de un registro no: el registro la sigue usando.
  async removeFiles(key: string) {
    if (isRegistryPhotoKey(key) || !ownKey(key)) return;
    await deletePhoto(key).catch(() => undefined);
  }

  // ---------------- Las fotos de los líderes de un coordinador ----------------

  // Para la ficha del coordinador («📷 Fotos de sus líderes»): cada líder con
  // su foto (enlaces firmados, la miniatura y la grande), ordenados por
  // nombre. Las fotos las carga el navegador a medida que se ven.
  async leadersOf(cedula: string) {
    const rows: Array<Record<string, any>> = await this.peopleRepository.query(
      `SELECT p.cedula, p."firstName", p."lastName", p.phone, p."photoPath", p."photoAt", p."photoByName", p."photoByRole"
         FROM leaders l JOIN persons p ON p.cedula = l."personCedula"
        WHERE l."coordinatorCedula" = $1
        ORDER BY p."firstName", p."lastName", p.cedula`,
      [cedula],
    );
    if (rows.length === 0 && !(await this.peopleRepository.query(`SELECT 1 FROM coordinators WHERE "personCedula" = $1`, [cedula])).length) {
      throw new NotFoundException('Ese coordinador no está en la campaña');
    }
    const leaders = await Promise.all(
      rows.map(async (r) => ({ cedula: r.cedula, name: fullName(r.firstName, r.lastName) || r.cedula, phone: r.phone ?? null, photo: await this.view(r as Person) })),
    );
    return { leaders, total: leaders.length, withPhoto: leaders.filter((l) => l.photo).length };
  }

  // Las miniaturas de varias personas, para armar un PDF en el navegador (la
  // hoja de fotos de los líderes). De a pocas: image null si no tiene o no está.
  async images(cedulasInput: unknown) {
    const cedulas = cleanCedulaList(cedulasInput, MAX_IMAGES);
    if ('error' in cedulas) throw new BadRequestException(cedulas.error);
    const people = await this.peopleRepository.find({ where: { cedula: In(cedulas) }, select: ['cedula', 'photoPath'] });
    const paths = new Map(people.map((p) => [p.cedula, p.photoPath]));
    const out: Array<{ cedula: string; image: string | null }> = [];
    for (let i = 0; i < cedulas.length; i += 8) {
      out.push(
        ...(await Promise.all(
          cedulas.slice(i, i + 8).map(async (cedula) => {
            const path = paths.get(cedula);
            const bytes = path ? await readPhoto(path, 600 * 1024).catch(() => null) : null;
            return { cedula, image: bytes ? `data:image/jpeg;base64,${bytes.toString('base64')}` : null };
          }),
        )),
      );
    }
    return { images: out };
  }

  // ---------------- En bloque (Cargas › Fotos de personas) ----------------

  // Antes de subir: de las cédulas de los archivos, cuáles son de alguien de
  // la campaña y si ya tienen foto (la lista puede ser de miles: por partes)
  async bulkCheck(cedulasInput: unknown) {
    const cedulas = cleanCedulaList(cedulasInput, MAX_CHECK);
    if ('error' in cedulas) throw new BadRequestException(cedulas.error);
    const found = await findInParts(cedulas, (part) =>
      this.peopleRepository.find({ where: { cedula: In(part) }, select: ['cedula', 'firstName', 'lastName', 'photoPath'] }),
    );
    const byCedula = new Map(found.map((p) => [p.cedula, p]));
    return {
      people: cedulas
        .filter((c) => byCedula.has(c))
        .map((c) => {
          const p = byCedula.get(c)!;
          return { cedula: c, name: fullName(p.firstName, p.lastName), hasPhoto: !!p.photoPath };
        }),
      missing: cedulas.filter((c) => !byCedula.has(c)),
    };
  }

  // Permisos para subir un grupo de fotos (de a pocas, para que aguante miles)
  async bulkTickets(cedulasInput: unknown) {
    const cedulas = cleanCedulaList(cedulasInput, MAX_BATCH);
    if ('error' in cedulas) throw new BadRequestException(cedulas.error);
    const found = await this.peopleRepository.find({ where: { cedula: In(cedulas) }, select: ['cedula'] });
    const exists = new Set(found.map((p) => p.cedula));
    const tickets = await Promise.all(cedulas.filter((c) => exists.has(c)).map(async (c) => ({ cedula: c, ...(await photoUploadTicket(personPhotoKey(c))) })));
    return { tickets };
  }

  // Guarda un grupo ya subido. Cada una dice cómo le fue.
  async bulkSave(input: unknown, by: PhotoBy) {
    const obj = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
    const items = (Array.isArray(obj.items) ? obj.items : []) as Array<{ cedula?: unknown; photoPath?: unknown }>;
    if (items.length === 0) throw new BadRequestException('No llegó ninguna foto');
    if (items.length > MAX_BATCH) throw new BadRequestException(`Máximo ${MAX_BATCH} fotos a la vez`);
    const replace = obj.replace === true;
    const results: Array<{ cedula: string; status: 'saved' | 'had-photo' | 'missing' | 'invalid' }> = [];
    for (const item of items) {
      const raw = item?.cedula;
      const cedula = typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : '';
      try {
        await this.save(cedula, item?.photoPath, by, { replace });
        results.push({ cedula, status: 'saved' });
      } catch (err) {
        if (err instanceof ConflictException) results.push({ cedula, status: 'had-photo' });
        else if (err instanceof NotFoundException) results.push({ cedula, status: 'missing' });
        else results.push({ cedula, status: 'invalid' });
      }
    }
    return { results };
  }

  // ---------------- Puestas por coordinadores ----------------

  // Las últimas que pusieron los coordinadores (las más nuevas primero), para
  // revisarlas de un vistazo y cambiar las malas. range: today | week | all.
  async recent(query: Record<string, unknown>, now = new Date()) {
    const range = query.range === 'week' || query.range === 'all' ? query.range : 'today';
    const coordinator = typeof query.coordinator === 'string' ? query.coordinator.trim() : '';
    const limit = Math.min(Math.max(Number(query.limit) || 60, 1), 200);
    const offset = Math.max(Number(query.offset) || 0, 0);
    const since = range === 'all' ? null : new Date(colombiaDayStart(now).getTime() - (range === 'week' ? 6 * 24 * 3600 * 1000 : 0));

    const where = [`p."photoByRole" = 'coordinator'`, `p."photoPath" IS NOT NULL`];
    const params: unknown[] = [];
    if (since) {
      params.push(since);
      where.push(`p."photoAt" >= $${params.length}`);
    }
    const base = where.join(' AND ');
    // El filtro de coordinadores sale de las mismas fotos (con el rango, sin el coordinador)
    const coordinators: Array<Record<string, any>> = await this.peopleRepository.query(
      `SELECT p."photoByCedula" AS cedula, max(p."photoByName") AS name, count(*)::int AS photos
         FROM persons p WHERE ${base} GROUP BY p."photoByCedula" ORDER BY 2`,
      params,
    );
    if (coordinator) {
      params.push(coordinator);
      where.push(`p."photoByCedula" = $${params.length}`);
    }
    const filtered = where.join(' AND ');
    const [{ total }] = await this.peopleRepository.query(`SELECT count(*)::int AS total FROM persons p WHERE ${filtered}`, params);
    const rows: Array<Record<string, any>> = await this.peopleRepository.query(
      `SELECT p.cedula, p."firstName", p."lastName", p."photoPath", p."photoAt", p."photoByName", p."photoByCedula",
              EXISTS (SELECT 1 FROM coordinators c WHERE c."personCedula" = p.cedula) AS "isCoordinator",
              EXISTS (SELECT 1 FROM leaders l WHERE l."personCedula" = p.cedula) AS "isLeader",
              EXISTS (SELECT 1 FROM affiliates a WHERE a."personCedula" = p.cedula) AS "isAffiliate"
         FROM persons p WHERE ${filtered}
        ORDER BY p."photoAt" DESC, p.cedula
        LIMIT ${limit} OFFSET ${offset}`,
      params,
    );
    return {
      total,
      coordinators: coordinators.map((c) => ({ cedula: c.cedula, name: c.name ?? c.cedula, photos: c.photos })),
      rows: await Promise.all(
        rows.map(async (r) => ({
          cedula: r.cedula,
          name: fullName(r.firstName, r.lastName) || r.cedula,
          role: r.isCoordinator ? 'coordinator' : r.isLeader ? 'leader' : r.isAffiliate ? 'affiliate' : null,
          fromDigit: isRegistryPhotoKey(r.photoPath),
          byName: r.photoByName ?? null,
          byCedula: r.photoByCedula ?? null,
          selfie: r.photoByCedula === r.cedula,
          at: r.photoAt,
          thumbUrl: await photoThumbUrl(r.photoPath, r.photoAt),
          url: await photoViewUrl(r.photoPath, r.photoAt),
        })),
      ),
    };
  }
}
