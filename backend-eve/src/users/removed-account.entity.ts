import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import type { UserRole } from './user.entity.js';

// Una cuenta de staff que el Admin eliminó (punto 49, ver docs/adr/0013): el
// pedagogo, llamador, supervisor, visor, revisor, digitador o ayudante que no
// tiene cédula real (EVE le puso una identificación interna). La cuenta sale
// de `users` (no puede entrar) y queda aquí, para que «Recuperar» la devuelva
// con su mismo usuario, su historial y lo que tenía asignado. Líderes y
// coordinadores no pasan por aquí: su cuenta va con su cédula real y vuelven
// con «Generar credenciales».
//
// El usuario queda reservado: nadie más lo recibe (ver TenancyService).
@Entity('removed_users')
@Index(['removedAt'])
@Index(['role'])
export class RemovedAccount {
  @PrimaryGeneratedColumn()
  id: number;

  // Su id de antes: vuelve con el mismo (la Libreta del Visor va por él)
  @Column({ type: 'int' })
  userId: number;

  // Su identificación interna (PED-…, LLA-…): lo que hizo va amarrado a ella
  @Column()
  personCedula: string;

  @Column({ unique: true })
  username: string;

  @Column({ type: 'varchar' })
  role: UserRole;

  // Su nombre, por si su persona ya no está (ej. una versión vieja borraba la del ayudante)
  @Column({ type: 'varchar' })
  firstName: string;

  @Column({ type: 'varchar', default: '' })
  lastName: string;

  @Column({ type: 'text', nullable: true })
  digitizerScope: string | null;

  @Column({ type: 'text', nullable: true })
  helperOf: string | null;

  @Column({ type: 'int', default: 0 })
  sessionVersion: number;

  // Solo el digitador: al eliminarlo se le quitan sus asignaciones (para que
  // no estorben); se guardan aquí y vuelven al recuperarlo. Las de pedagogos y
  // llamadores se quedan donde estaban y vuelven solas.
  @Column({ type: 'jsonb', nullable: true })
  assignments: { coordinators: string[]; leaders: string[] } | null;

  @CreateDateColumn({ type: 'timestamptz' })
  removedAt: Date;

  // Quién la eliminó (usuario y nombre) y cómo: una por una o con «Borrar TODAS las credenciales»
  @Column({ type: 'text', nullable: true })
  removedBy: string | null;

  @Column({ type: 'text', nullable: true })
  removedByName: string | null;

  @Column({ type: 'varchar', length: 10, default: 'una' })
  via: 'una' | 'todas';
}
