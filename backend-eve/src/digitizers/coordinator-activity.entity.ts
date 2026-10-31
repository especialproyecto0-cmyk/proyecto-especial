import { Entity, PrimaryGeneratedColumn, Column, Index } from 'typeorm';

// El calendario de actividad de cada coordinador (Cargas › Digitadores ›
// Coordinadores › 📅): un renglón por día, por coordinador y por quien hizo
// algo con lo suyo, que va sumando. Lo digitó y corrigió el coordinador; lo
// aprobó, dejó por fuera o devolvió el verificador; lo integró el admin. Ver
// coordinator-activity.ts.
//
// Cédulas y usuarios sueltos, sin llaves foráneas (como digitizer_sheets).
@Entity('coordinator_activity')
@Index(['day', 'coordinatorCedula', 'actorUsername', 'actorRole'], { unique: true })
@Index(['coordinatorCedula', 'day'])
export class CoordinatorActivity {
  @PrimaryGeneratedColumn()
  id: number;

  // El día en Colombia, "2026-10-19"
  @Column({ type: 'varchar', length: 10 })
  day: string;

  // De quién son los registros (el coordinador que los digitó)
  @Column()
  coordinatorCedula: string;

  // Quién hizo algo ese día con lo de ese coordinador
  @Column()
  actorUsername: string;

  @Column({ type: 'text', nullable: true })
  actorName: string | null;

  // 'coordinator' · 'verifier' · 'admin'
  @Column({ type: 'varchar', length: 20 })
  actorRole: string;

  @Column({ type: 'int', default: 0 })
  typed: number;

  // Corrigió lo que le devolvieron
  @Column({ type: 'int', default: 0 })
  corrected: number;

  // ✓ entra o ⚠ entra para verificar después
  @Column({ type: 'int', default: 0 })
  approved: number;

  // ✗ no entra
  @Column({ type: 'int', default: 0 })
  notIn: number;

  // Devuelto para corregir
  @Column({ type: 'int', default: 0 })
  returned: number;

  // Quedó en la base al integrar la planilla
  @Column({ type: 'int', default: 0 })
  integrated: number;

  // Entró a EVE ese día (el coordinador)
  @Column({ default: false })
  login: boolean;

  // A qué hora digitó el primero y el último del día
  @Column({ type: 'timestamptz', nullable: true })
  firstAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastAt: Date | null;
}
