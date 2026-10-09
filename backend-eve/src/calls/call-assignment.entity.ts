import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  Index,
} from 'typeorm';
import { Person } from '../people/person.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { Leader } from '../leaders/leader.entity.js';

// Qué le toca llamar a cada Llamador: un Coordinador completo (todos sus
// líderes y afiliados) o un Líder suelto (para repartir un coordinador grande
// entre varios). Cada fila tiene UNO de los dos. Un coordinador o un líder
// solo puede estar con un llamador a la vez (índices únicos; Postgres deja
// varias filas con NULL) — así nadie llama dos veces a la misma persona. Un
// llamador sin asignaciones no ve a nadie (ver CallsService.callerScope).
//
// Cédulas sueltas (createForeignKeyConstraints: false): se reconectan solas
// si la base se borra y se vuelve a subir, y "Borrar TODO" no choca con esta
// tabla al limpiar Personas.
@Entity('call_assignments')
export class CallAssignment {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column()
  callerCedula: string;

  @ManyToOne(() => Person, { createForeignKeyConstraints: false })
  @JoinColumn({ name: 'callerCedula' })
  caller: Person;

  @Index({ unique: true })
  @Column({ type: 'text', nullable: true })
  coordinatorCedula: string | null;

  @ManyToOne(() => Coordinator, { createForeignKeyConstraints: false })
  @JoinColumn({ name: 'coordinatorCedula' })
  coordinator: Coordinator;

  @Index({ unique: true })
  @Column({ type: 'text', nullable: true })
  leaderCedula: string | null;

  @ManyToOne(() => Leader, { createForeignKeyConstraints: false })
  @JoinColumn({ name: 'leaderCedula' })
  leader: Leader;

  @CreateDateColumn()
  createdAt: Date;
}
