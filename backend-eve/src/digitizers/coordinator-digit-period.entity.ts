import { Entity, PrimaryGeneratedColumn, Column, Index } from 'typeorm';

// Cada plazo para digitar que el Admin le dio a un coordinador (Cargas ›
// Digitadores › Coordinadores): desde que lo prendió hasta la fecha límite,
// o hasta que lo apagó. Alargar o acortar la fecha de un plazo abierto es el
// mismo plazo; prenderlo otra vez cuando ya se cerró es uno nuevo. El
// calendario de actividad los muestra (ver coordinator-activity.ts).
@Entity('coordinator_digit_periods')
@Index(['coordinatorCedula', 'startedAt'])
export class CoordinatorDigitPeriod {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  coordinatorCedula: string;

  @Column({ type: 'timestamptz' })
  startedAt: Date;

  // La fecha límite (null: sin fecha límite)
  @Column({ type: 'timestamptz', nullable: true })
  until: Date | null;

  // Cuándo lo apagó el Admin (null: no lo apagó)
  @Column({ type: 'timestamptz', nullable: true })
  endedAt: Date | null;

  // Armado con lo que ya estaba guardado cuando empezó el calendario (las
  // fechas son aproximadas: antes no se anotaban los plazos)
  @Column({ default: false })
  inferred: boolean;
}
