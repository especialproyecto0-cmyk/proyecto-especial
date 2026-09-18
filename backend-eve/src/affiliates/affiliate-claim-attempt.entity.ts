import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from 'typeorm'

// Un intento de un Líder de quedarse con un Afiliado que YA era de otro Líder.
// Se guarda una fila aquí solo cuando el intento pierde — gana quien lo tenía
// primero (ver AffiliatesService.create / processBatch), así affiliates.leaderCedula
// nunca se pisa en silencio y queda un rastro para los reportes de "Cruzado
// ingresado" / "Cruzado no ingresado" en Organización.
@Entity('affiliate_claim_attempts')
export class AffiliateClaimAttempt {
  @PrimaryGeneratedColumn()
  id: number

  @Index()
  @Column()
  personCedula: string

  @Index()
  @Column()
  attemptedLeaderCedula: string

  @CreateDateColumn()
  attemptedAt: Date
}
