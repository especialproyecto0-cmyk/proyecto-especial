// Todas las fotos que hay de una cédula, de donde vengan, para la ficha: la
// foto de registro (la que tomó el coordinador al digitarlo, de cada registro
// suyo que entró), la foto del volante del día importante (la que sube su
// Líder), las de cada visita de Pedagogía de Líderes (líder y casa) y las de
// cada ronda de Pedagogía de Afiliados y las de las entregas de Actividades (punto 64). Aquí solo
// se arma la lista (función pura); person-photos.service.ts las lee.

export type PersonPhotoKind = 'registry' | 'affiliate' | 'leaderVisit' | 'house' | 'affiliateRound' | 'activity';

export interface PersonPhoto {
  key: string;
  kind: PersonPhotoKind;
  url: string;
  // Versión liviana para la grilla (la grande se abre en el visor)
  thumbUrl: string | null;
  date: Date | string | null;
  // Contexto para la leyenda: quién la tomó (el pedagogo, o el coordinador en la de registro), estado, ronda.
  pedagogoName: string | null;
  status: string | null; // foto del afiliado: pending/approved/rejected; visita: ok/revisit/flagged
  roundName: string | null;
  // Entregas de Actividades: el nombre de la actividad y el rol de quien la entregó
  activityName?: string | null;
  byRole?: string | null;
}

export interface PersonPhotoRows {
  registry?: Array<{ id: number; photoPath: string; photoAt: Date | string | null; byName: string | null }>;
  affiliate: { photoPath: string | null; photoStatus: string | null; uploadedAt: Date | string | null } | null;
  notes: Array<{
    id: number;
    createdAt: Date | string;
    status: string;
    leaderPhotoPath: string | null;
    housePhotoPath: string | null;
    pedagogoName: string | null;
  }>;
  rounds: Array<{ id: number; photoPath: string; uploadedAt: Date | string; roundName: string | null; pedagogoName: string | null }>;
  // Las entregas de Actividades (también de cuando ya no era líder: la foto sigue con su cédula)
  activities?: Array<{
    id: number;
    photoPath: string;
    deliveredAt: Date | string;
    updatedAt: Date | string;
    activityName: string | null;
    byName: string | null;
    byRole: string | null;
  }>;
}

// sign: convierte el camino guardado en una dirección que se pueda ver (null:
// no es una foto de Amazon, no se muestra); se le pasa cuándo se subió, porque
// cambia la dirección cuando la foto se reemplaza. thumb: lo mismo para la
// miniatura. canSeeAffiliatePhoto: hoy solo el Admin (y el Líder, que no
// usa la ficha) ve la foto del afiliado; Supervisor y Visor no.
type Sign = (path: string, uploadedAt?: string | Date | null) => string | null;

export function buildPersonPhotos(rows: PersonPhotoRows, sign: Sign, canSeeAffiliatePhoto: boolean, thumb: Sign = () => null): PersonPhoto[] {
  const photos: PersonPhoto[] = [];
  const push = (photo: Omit<PersonPhoto, 'url' | 'thumbUrl'>, path: string, at: string | Date | null) => {
    const url = sign(path, at);
    if (url) photos.push({ ...photo, url, thumbUrl: thumb(path, at) });
  };
  for (const r of rows.registry ?? []) {
    push(
      { key: `registry-${r.id}`, kind: 'registry', date: r.photoAt, pedagogoName: r.byName, status: null, roundName: null },
      r.photoPath,
      r.photoAt,
    );
  }
  if (canSeeAffiliatePhoto && rows.affiliate?.photoPath) {
    push(
      { key: 'affiliate', kind: 'affiliate', date: rows.affiliate.uploadedAt, pedagogoName: null, status: rows.affiliate.photoStatus, roundName: null },
      rows.affiliate.photoPath,
      rows.affiliate.uploadedAt,
    );
  }
  for (const n of rows.notes) {
    const base = { date: n.createdAt, pedagogoName: n.pedagogoName, status: n.status, roundName: null };
    if (n.leaderPhotoPath) push({ key: `note-${n.id}-leader`, kind: 'leaderVisit', ...base }, n.leaderPhotoPath, n.createdAt);
    if (n.housePhotoPath) push({ key: `note-${n.id}-house`, kind: 'house', ...base }, n.housePhotoPath, n.createdAt);
  }
  for (const r of rows.rounds) {
    push(
      { key: `round-${r.id}`, kind: 'affiliateRound', date: r.uploadedAt, pedagogoName: r.pedagogoName, status: null, roundName: r.roundName },
      r.photoPath,
      r.uploadedAt,
    );
  }
  for (const a of rows.activities ?? []) {
    push(
      {
        key: `activity-${a.id}`,
        kind: 'activity',
        date: a.deliveredAt,
        pedagogoName: a.byName,
        status: null,
        roundName: null,
        activityName: a.activityName,
        byRole: a.byRole,
      },
      a.photoPath,
      a.updatedAt,
    );
  }
  return photos;
}
