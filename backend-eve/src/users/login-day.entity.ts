import { Entity, PrimaryGeneratedColumn, Column, Index } from 'typeorm';

// Los días que un digitador entró a EVE (uno por día, al primer aviso de
// «sigo aquí» del día). El calendario de actividad del digitador los muestra
// (ver digitizers/digitizer-activity.ts). Los coordinadores lo anotan en su
// propio calendario (coordinator_activity).
@Entity('login_days')
@Index(['username', 'day'], { unique: true })
export class LoginDay {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  username: string;

  // El día en Colombia, "2026-10-19"
  @Column({ type: 'varchar', length: 10 })
  day: string;
}
