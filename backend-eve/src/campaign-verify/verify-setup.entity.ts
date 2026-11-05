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

  // Cómo se reparte (ver verify-rules.ts, «En equipo»): 'team' = cada uno del
  // equipo recibe su paquete solo; 'manual' = solo los coordinadores que se le
  // dieron a alguien (como antes)
  @Column({ type: 'varchar', length: 10, default: 'team' })
  mode: string;

  // Un paquete sin movimiento estos días vuelve a la bolsa
  @Column({ type: 'int', default: 2 })
  idleDays: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

// El equipo que verifica una campaña de origen: digitadores con «Verificar»
// de la campaña destino (los escoge su admin o el Super Admin)
@Entity({ name: 'campaign_verify_team', schema: 'public' })
@Index(['sourceId', 'verifierUsername'], { unique: true })
export class CampaignVerifyTeamMember {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  sourceId: number;

  @Column()
  verifierUsername: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}

// El paquete de cada verificador: las personas que apartó (hasta 200, todas
// del mismo grupo: un coordinador con sus líderes, o los afiliados de un
// líder). Nadie más las recibe mientras las tenga; las suelta al terminar el
// paquete, con «Liberar» o si pasan los días sin movimiento (ver idleDays).
@Entity({ name: 'campaign_verify_holds', schema: 'public' })
@Index(['sourceId', 'verifierUsername'])
export class CampaignVerifyHold {
  @PrimaryColumn()
  sourceId: number;

  @PrimaryColumn()
  cedula: string;

  @Column()
  verifierUsername: string;

  // El grupo del paquete: el coordinador y, si son afiliados, su líder
  @Column()
  groupCoord: string;

  @Column({ type: 'text', nullable: true })
  groupLeader: string | null;

  @Column({ type: 'timestamptz' })
  heldAt: Date;

  // La última vez que ese verificador decidió algo en esta campaña
  @Column({ type: 'timestamptz' })
  touchedAt: Date;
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
