import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from 'typeorm';

// Un digitador consultó más rápido de lo humano y lo frenó el límite (ver
// digitizer-rate.ts): una fila por racha, no por cada consulta frenada. El
// Admin lo ve en la tarjeta del digitador (Cargas › Digitadores).
@Entity('digitizer_alerts')
export class DigitizerAlert {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column()
  username: string;

  // 'check' (revisar cédula) · 'cross' (anotar cruce) · 'excel' (revisar su Excel)
  @Column()
  kind: string;

  @CreateDateColumn({ type: 'timestamptz' })
  at: Date;
}
