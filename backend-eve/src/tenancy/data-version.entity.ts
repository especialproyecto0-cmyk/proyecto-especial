import { Column, Entity, PrimaryColumn } from 'typeorm';

// La "versión" de los datos de cada campaña (ver DataVersions): sube cada vez
// que algo los cambia. Vive en public y no en la memoria de un servidor, para
// que con varios servidores todos se enteren a la vez.
@Entity({ name: 'campaign_data_versions', schema: 'public' })
export class CampaignDataVersion {
  @PrimaryColumn({ type: 'int' })
  campaignId: number;

  @Column({ type: 'bigint', default: 0 })
  version: string;
}
