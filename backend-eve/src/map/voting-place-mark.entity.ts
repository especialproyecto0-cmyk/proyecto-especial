import { Entity, PrimaryColumn, Column } from 'typeorm';

// Lo que cada campaña anota de un puesto en el Mapa de planeación (punto 55):
// si está cubierto (y quién lo cambió por última vez y cuándo) y una nota.
//
// Es de cada campaña (schema campaign_N). Antes «Cubierto» iba en la tabla de
// puestos, que es una sola para toda la plataforma: lo que marcaba una campaña
// lo veían y lo podían quitar las demás (docs/seguridad/hallazgos.md, n.º 1).
// Lo de antes se pasó una sola vez a cada campaña con afiliados en ese puesto
// (moveCoveredToCampaigns en tenancy.bootstrap.ts).
//
// Sin llave foránea al puesto: la tabla de puestos es de public y se puede
// volver a importar; si un puesto desaparece, su marca simplemente no se ve.
@Entity('voting_place_marks')
export class VotingPlaceMark {
  @PrimaryColumn({ type: 'text' })
  placeKey: string;

  @Column({ default: false })
  covered: boolean;

  // Quién lo marcó o lo quitó por última vez, como se llamaba ese día
  @Column({ type: 'text', nullable: true })
  coveredBy: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  coveredAt: Date | null;

  // «El rector colabora; entrar por la calle 54»
  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ type: 'text', nullable: true })
  noteBy: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  noteAt: Date | null;

  // Dónde lo puso a mano esta campaña en Transporte › Puestos (hallazgo n.º 9): solo para ella. Antes se movía en la
  // tabla de puestos y cambiaba el mapa y las distancias de todas, con el nombre de quien lo movió a la vista.
  // Vacío: vale el punto de la tabla de puestos (ver voting-places/campaign-places.ts).
  // real, como en la tabla de puestos: así el punto sale igual que antes y la huella de la distancia a pie
  // (WALK_KEY_SQL) no cambia para los puestos que nadie movió (si cambiara, se volverían a pagar todas a Google)
  @Column({ type: 'real', nullable: true })
  lat: number | null;

  @Column({ type: 'real', nullable: true })
  lng: number | null;

  @Column({ type: 'text', nullable: true })
  placedBy: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  placedAt: Date | null;
}
