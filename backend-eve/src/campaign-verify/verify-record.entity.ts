import { Column, Entity, Index, PrimaryColumn, UpdateDateColumn } from 'typeorm';

// Verificar una campaña antes de integrarla en otra (ver verify-rules.ts):
// lo que se decidió de cada persona de ESTA campaña (la de origen). Una fila
// por cédula, solo de lo que ya se tocó: quien no tiene fila está por
// verificar. Si después de decidir cambian sus datos (nombre, celular,
// dirección…), la huella ya no coincide y vuelve a estar por verificar.
@Entity('campaign_verify_records')
@Index(['status'])
@Index(['decidedBy', 'decidedAt'])
export class VerifyRecord {
  @PrimaryColumn()
  cedula: string;

  // 'pending' | 'ok' | 'unlisted' | 'rejected' | 'returned'
  @Column({ type: 'varchar', length: 12, default: 'pending' })
  status: string;

  // No entra: el motivo (ver REJECT_REASONS) y la nota
  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  // Devuelto: qué hay que corregir ('cedula,name,…', ver CAMPAIGN_RETURN_FIELDS)
  @Column({ type: 'text', nullable: true })
  returnFields: string | null;

  // Quién decidió (usuario y nombre del verificador, de la campaña destino) y cuándo
  @Column({ type: 'text', nullable: true })
  decidedBy: string | null;

  @Column({ type: 'text', nullable: true })
  decidedByName: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  // La huella de sus datos al decidir (ver personFingerprintSql)
  @Column({ type: 'text', nullable: true })
  fingerprint: string | null;

  // Lo que el verificador corrigió: cómo estaba antes (para «Deshacer»)
  @Column({ type: 'jsonb', nullable: true })
  before: Record<string, string | null> | null;

  // Para qué campaña destino se decidió (y a cuál entró): si el Super Admin pasa la verificación a otro destino, lo
  // decidido para el de antes no se le muestra al nuevo ni al historial del viejo (hallazgo n.º 10). Lo de antes de
  // esto se llenó una vez, en noviembre; desde el hallazgo n.º 160, lo que llegue sin destino (un respaldo viejo
  // restaurado) queda por verificar.
  @Column({ type: 'int', nullable: true })
  destinationId: number | null;

  // Cuándo entró a la campaña destino (ya no se deshace)
  @Column({ type: 'timestamptz', nullable: true })
  integratedAt: Date | null;

  // La campaña de origen lo corrigió desde «Por corregir»: cuándo, quién y
  // qué se le había pedido (lo ve el verificador al volver a verificarlo)
  @Column({ type: 'timestamptz', nullable: true })
  correctedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  correctedByName: string | null;

  @Column({ type: 'text', nullable: true })
  lastReturnFields: string | null;

  @Column({ type: 'text', nullable: true })
  lastReturnNote: string | null;

  @Column({ type: 'text', nullable: true })
  lastReturnByName: string | null;

  // Si al corregir le cambiaron la cédula: la de antes
  @Column({ type: 'text', nullable: true })
  previousCedula: string | null;

  // La campaña de origen pidió revisar otra vez algo que no entró (desde
  // «Verificación › No entraron»): cuándo, su nota y qué se había decidido
  @Column({ type: 'timestamptz', nullable: true })
  reviewAskedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  reviewNote: string | null;

  @Column({ type: 'text', nullable: true })
  reviewWas: string | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
