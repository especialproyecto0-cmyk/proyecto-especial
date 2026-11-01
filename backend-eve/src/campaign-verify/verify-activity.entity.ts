import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

// Lo que cada verificador de ESTA campaña (la destino) decidió de otra
// campaña que se verifica antes de integrarla, día por día (para su
// calendario de actividad, ver digitizers/digitizer-activity.ts). Se suma al
// decidir y se resta al deshacer, en el día en que se decidió.
@Entity('campaign_verify_activity')
@Index(['day', 'username', 'sourceId'], { unique: true })
@Index(['username', 'day'])
export class CampaignVerifyActivity {
  @PrimaryGeneratedColumn()
  id: number;

  // El día en Colombia, "2026-10-19"
  @Column({ type: 'varchar', length: 10 })
  day: string;

  @Column()
  username: string;

  // La campaña que verificó (la de origen)
  @Column()
  sourceId: number;

  @Column({ default: 0 })
  approved: number;

  @Column({ default: 0 })
  notIn: number;

  @Column({ default: 0 })
  returned: number;
}
