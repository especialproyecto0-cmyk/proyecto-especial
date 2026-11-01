import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

// «Verificar antes de integrar» (Super Admin › Integrar): qué campaña (la de
// origen) se verifica para entrar a cuál (la destino). Una por campaña de
// origen. Vive en public: la ven el Super Admin, los verificadores de la
// destino y el admin de la de origen («Por corregir»).
@Entity({ name: 'campaign_verify_setups', schema: 'public' })
export class CampaignVerifySetup {
  @PrimaryColumn()
  sourceId: number;

  @Column()
  destinationId: number;

  @Column({ default: false })
  enabled: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

// Quién verifica a cada coordinador de la campaña de origen: un digitador con
// el permiso «Verificar» de la campaña destino (su usuario)
@Entity({ name: 'campaign_verify_assignments', schema: 'public' })
@Index(['sourceId', 'coordinatorCedula'], { unique: true })
@Index(['verifierUsername'])
export class CampaignVerifyAssignment {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  sourceId: number;

  @Column()
  coordinatorCedula: string;

  @Column()
  verifierUsername: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
