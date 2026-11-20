import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';
import { Leader } from '../leaders/leader.entity.js';

// «Actividades» con los líderes (docs/contexto.md, punto 64; ADR 0016): entregas como las
// anchetas, con una foto de cada líder. Las crea el Admin y elige quién las entrega: los
// coordinadores (cada uno a sus líderes), los pedagogos de líderes (cada uno a los suyos) o los dos.
// Mientras está abierta, a quienes la hacen les sale la pestaña «Actividades» en el celular.
@Entity('activities')
export class Activity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'text' })
  name: string;

  // Qué se entrega (lo ve en el celular quien la entrega)
  @Column({ type: 'text', nullable: true })
  description: string | null;

  // Fecha límite (solo para mostrar: la actividad sigue abierta hasta que el Admin la cierre)
  @Column({ type: 'date', nullable: true })
  deadline: string | null;

  @Column({ type: 'boolean', default: true })
  forCoordinators: boolean;

  @Column({ type: 'boolean', default: false })
  forPedagogos: boolean;

  // A qué líderes: null = todos los de la campaña; si no, solo los de estos coordinadores
  // (sus cédulas, sueltas: si se borra un coordinador y se vuelve a subir, sigue entrando)
  @Column({ type: 'text', array: true, nullable: true })
  coordinatorCedulas: string[] | null;

  // Abierta: sale en los celulares y se puede entregar. Cerrada: queda todo lo hecho
  @Column({ type: 'boolean', default: true })
  open: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  closedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

// Una entrega: un líder recibió la actividad, con su foto. Una sola por líder y actividad
// (cuenta la primera: si el coordinador y un pedagogo tienen al mismo líder, al segundo le
// sale «Ya la entregó…»).
//
// leaderCedula va suelta (createForeignKeyConstraints: false), como las notas de Pedagogía: si
// se elimina el líder, la entrega y su foto quedan, y si se vuelve a subir con la misma cédula,
// se reconecta sola. Por eso se guarda también su nombre y su coordinador de ese día.
// Quién la entregó va como texto (nombre, rol y cédula): así no amarra a nadie en «Borrar TODO».
@Entity('activity_deliveries')
@Unique(['activityId', 'leaderCedula'])
@Index(['activityId', 'deliveredAt'])
@Index(['activityId', 'deliveredByCedula'])
export class ActivityDelivery {
  @PrimaryGeneratedColumn()
  id: number;

  // Lo pone el celular: si sin señal se manda dos veces, no se guarda dos veces
  @Column({ unique: true })
  clientId: string;

  @Column()
  activityId: number;

  @ManyToOne(() => Activity)
  @JoinColumn({ name: 'activityId' })
  activity: Activity;

  @Index()
  @Column()
  leaderCedula: string;

  @ManyToOne(() => Leader, { createForeignKeyConstraints: false })
  @JoinColumn({ name: 'leaderCedula' })
  leader: Leader;

  // Como estaban al entregar
  @Column({ type: 'text', nullable: true })
  leaderName: string | null;

  @Column({ type: 'text', nullable: true })
  coordinatorCedula: string | null;

  // 'coordinator' | 'pedagogo'
  @Column({ type: 'text' })
  deliveredByRole: string;

  @Column({ type: 'text' })
  deliveredByCedula: string;

  @Column({ type: 'text', nullable: true })
  deliveredByName: string | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  // Llave de la foto en Amazon (c<campaña>/actividades/…), privada con dirección firmada
  @Column({ type: 'text' })
  photoPath: string;

  // Cuándo se entregó en el celular (sin señal puede llegar después)
  @Column({ type: 'timestamptz' })
  deliveredAt: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  // Cambia al corregir la foto o la nota (la dirección firmada de la foto cambia con ella)
  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
