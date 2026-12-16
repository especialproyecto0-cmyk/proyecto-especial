import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from 'typeorm';

// El rastro de un afiliado que se eliminó a propósito (ver ADR 0008 y
// affiliate-removals.service.ts): por Pedagogía de Afiliados, uno por uno
// desde la ficha, o con una lista de cédulas. No lo dejan los que se van al
// borrar a su líder o a su coordinador, y «Borrar TODO» lo vacía (si se borra
// la base y se sube otra vez, no hay nada que avisar).
//
// Si esa cédula vuelve a entrar como afiliado, se anota quién y cómo
// (returned*): lo que viene de otro (digitado) le sale al Admin en «Volvieron
// a entrar» hasta que decida; lo que sube o crea el Admin queda revisado. Y
// mientras está por verificar (coordinadores, planillas), el verificador ve
// la alerta «Ya se eliminó…». Sin llaves foráneas: queda lo que era ese día.

// otra_vez: «Eliminar otra vez» desde Validación › Eliminados (uno o varios; punto 77)
export type RemovalSource = 'pedagogia' | 'ficha' | 'lista' | 'otra_vez';
export type RemovalReason = 'fallecio' | 'no_vive_aqui' | 'otro_compromiso' | 'no_ubicado' | 'repetido' | 'otro';
export type ReturnVia = 'admin' | 'digitado';
// Cómo volvió (punto 77, para Validación › Eliminados): directo = un digitador en modo directo (o su Excel sin
// internet); planilla = una planilla de digitador que integró el Admin; coordinador = lo que digitó un coordinador,
// verificado e integrado; excel = la carga masiva del Admin; manual = el Admin uno por uno; libreta = un contacto de
// la libreta del Visor que agregó el Admin. Los de antes del punto 77 no lo tienen (se sabe solo admin o digitado).
// lider: se registró como líder y con eso volvió a ser su propio afiliado (n.º 83)
export type ReturnHow = 'directo' | 'planilla' | 'coordinador' | 'excel' | 'manual' | 'libreta' | 'lider';

@Entity('affiliate_removals')
@Index(['personCedula', 'removedAt'])
@Index(['returnedVia', 'reviewedAt'])
export class AffiliateRemoval {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  personCedula: string;

  // Como estaba ese día
  @Column({ type: 'text', default: '' })
  name: string;

  @Column({ type: 'text', nullable: true })
  leaderCedula: string | null;

  @Column({ type: 'text', nullable: true })
  leaderName: string | null;

  @Column({ type: 'text', nullable: true })
  coordinatorName: string | null;

  @Column({ type: 'text' })
  source: RemovalSource;

  // El motivo (opcional en la ficha y por lista; en Pedagogía, el que puso el pedagogo)
  @Column({ type: 'text', nullable: true })
  reason: RemovalReason | null;

  @Column({ type: 'text', nullable: true })
  reasonNote: string | null;

  // Pedagogía: la ronda y quién lo marcó
  @Column({ type: 'text', nullable: true })
  roundName: string | null;

  @Column({ type: 'text', nullable: true })
  flaggedByName: string | null;

  @Column({ type: 'text', default: '' })
  removedByName: string;

  @CreateDateColumn({ type: 'timestamptz' })
  removedAt: Date;

  // Volvió a entrar como afiliado
  @Column({ type: 'timestamptz', nullable: true })
  returnedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  returnedVia: ReturnVia | null;

  @Column({ type: 'text', nullable: true })
  returnedByName: string | null;

  @Column({ type: 'text', nullable: true })
  returnedHow: ReturnHow | null;

  // El Admin ya lo vio («Dejarlo»), o lo volvió a subir él mismo
  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt: Date | null;
}
