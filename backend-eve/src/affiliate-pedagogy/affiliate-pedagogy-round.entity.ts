import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from 'typeorm';

// Una "ronda" de visitas de Pedagogía a Afiliados (Ronda 1, Ronda 2, "Día
// importante", ...) — las crea el Admin, tantas como haga falta. Este panel es
// independiente del de Pedagogía de Líderes: acá cada afiliado tiene como
// mucho UNA foto por ronda (ver AffiliatePedagogyPhoto).
@Entity('affiliate_pedagogy_rounds')
export class AffiliatePedagogyRound {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  name: string;

  @CreateDateColumn()
  createdAt: Date;
}
