import {
  Entity,
  PrimaryColumn,
  Column,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Person } from '../people/person.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import type { PedagogyFlagReason } from '../affiliates/affiliate.entity.js';

// Espejo de las columnas pedagogyFlag* de Affiliate — se escribe/borra junto
// con ellas (ver flagAffiliate/clearFlag en affiliate-pedagogy.service.ts),
// pero affiliateCedula va SUELTO (createForeignKeyConstraints: false, mismo
// patrón que affiliate-pedagogy-photo.entity.ts): si el Afiliado se borra (uno
// por uno, o "Borrar TODO"/wipeCoordinator/wipeLeader en Configuración), esta
// fila sobrevive, y si esa cédula se vuelve a subir, la marca se reconecta
// sola (ver AffiliatesService.reconnectPedagogyFlags) en vez de nacer "sin
// marca" como si nunca hubiera pasado nada.
@Entity('affiliate_pedagogy_flags')
export class AffiliatePedagogyFlag {
  @PrimaryColumn()
  affiliateCedula: string;

  @ManyToOne(() => Affiliate, { createForeignKeyConstraints: false })
  @JoinColumn({ name: 'affiliateCedula' })
  affiliate: Affiliate;

  @Column({ type: 'text' })
  reason: PedagogyFlagReason;

  @Column({ type: 'text', nullable: true })
  comment: string | null;

  @Column({ type: 'timestamp' })
  flaggedAt: Date;

  // Quién lo marcó — llave foránea REAL a persons (a propósito, igual que
  // pedagogoCedula en affiliate-pedagogy-photo.entity.ts): ese dato debe
  // quedar permanente, así que wipeAll() excluye a estas personas de su
  // limpieza de Personas sin credencial. Con índice, como toda llave foránea
  // a persons (ver reviewedByCedula en pedagogy-note.entity.ts).
  @Index()
  @Column()
  flaggedByCedula: string;

  @ManyToOne(() => Person)
  @JoinColumn({ name: 'flaggedByCedula' })
  flaggedBy: Person;

  @Column({ type: 'int', nullable: true })
  flaggedRoundId: number | null;
}
