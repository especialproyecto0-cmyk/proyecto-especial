import {
  Entity,
  PrimaryColumn,
  Column,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Person } from '../people/person.entity.js';

// Última decisión de Revisión de Fotos para un afiliado — separada de la fila
// del propio Afiliado A PROPÓSITO: "Borrar TODO" borra esa fila, pero esta
// tabla NO se toca (sin llave foránea a affiliates), así que sobrevive y le
// permite a reconnectPhotosFromCloudinary() restaurar "aprobado"/"rechazado"
// en vez de dejar la foto reconectada como pendiente de revisar otra vez.
// No es un historial de TODAS las revisiones (eso no existe hoy ni en la
// fila del Afiliado), solo la última — igual que photoStatus/reviewedAt en
// affiliate.entity.ts, pero en una tabla que no depende del ciclo de vida del
// Afiliado.
@Entity('affiliate_photo_reviews')
export class AffiliatePhotoReview {
  @PrimaryColumn()
  affiliateCedula: string;

  @Column({ type: 'text' })
  decision: 'approved' | 'rejected';

  @Index() // llave foránea a persons (ver reviewedByCedula en pedagogy-note.entity.ts)
  @Column()
  reviewedByCedula: string;

  @ManyToOne(() => Person)
  @JoinColumn({ name: 'reviewedByCedula' })
  reviewedByPerson: Person;

  @Column()
  reviewedAt: Date;
}
