import { Entity, PrimaryGeneratedColumn, Column, Index } from 'typeorm';

// Cada plazo para entrar que tuvo un digitador (su cuenta: «entra hasta
// el…», o sin fecha límite), de cuando se abrió a cuando venció, lo
// suspendieron o lo apagaron. Alargar o acortar la fecha de un plazo abierto
// es el mismo plazo; volver a dejarlo entrar cuando ya se cerró es uno nuevo.
// El calendario de actividad del digitador los muestra (ver digitizer-activity.ts).
@Entity('digitizer_periods')
@Index(['username', 'startedAt'])
export class DigitizerPeriod {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  username: string;

  @Column({ type: 'timestamptz' })
  startedAt: Date;

  // La fecha límite de su cuenta (null: sin fecha límite)
  @Column({ type: 'timestamptz', nullable: true })
  until: Date | null;

  // Cuándo lo suspendieron (null: no lo suspendieron)
  @Column({ type: 'timestamptz', nullable: true })
  endedAt: Date | null;

  // Armado con lo que ya estaba guardado (antes no se anotaban los plazos)
  @Column({ default: false })
  inferred: boolean;
}
