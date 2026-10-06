import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
} from 'typeorm';

// Un "formato" de Informes: cómo sale un informe (orden, agrupación, columnas,
// papel) guardado con un nombre, para abrirlo con un clic. Es de la campaña:
// lo ve todo el equipo que entra a Informes. No guarda filtros (grupo,
// coordinador…): esos se eligen cada vez.
@Entity('report_formats')
export class ReportFormat {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  name: string;

  // La palabra del informe en la URL (ej. 'planillas', 'consolidado')
  @Column()
  reportSlug: string;

  // Lo que va en la URL del informe: orden, orden2, grupos, agrupar, tipo…
  @Column({ type: 'jsonb', default: {} })
  params: Record<string, string>;

  // Papel, letra y columnas de la vista previa (ver exportOptions.js en el frontend)
  @Column({ type: 'jsonb', nullable: true })
  output: { key: string; options: unknown } | null;

  @Column()
  createdBy: string;

  @CreateDateColumn()
  createdAt: Date;
}
