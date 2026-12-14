import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

// «A la medida de cada persona» (punto 92 de docs/contexto.md): los campos obligatorios al digitar
// afiliados que se le piden distinto a una persona que a su grupo. Una fila por persona y grupo
// ('coordinator' con su ayudante, 'leader' que digita su propia gente, 'digitizer'); en fields
// solo los campos que no van «como todos»: { neighborhood: 'skip', photo: 'require' }. Sin fila,
// va como todos. Ver required-fields.rules.ts.
@Entity('required_field_overrides')
@Index(['group', 'personCedula'], { unique: true })
export class RequiredFieldOverride {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'text' })
  group: string;

  @Column({ type: 'text' })
  personCedula: string;

  @Column({ type: 'jsonb' })
  fields: Record<string, string>;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  updatedAt: Date;
}
