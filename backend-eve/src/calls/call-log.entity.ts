import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn, Index } from 'typeorm';
import { Person } from '../people/person.entity.js';

export type CallResult =
  | 'no_contesta'
  | 'no_conoce_candidato'
  | 'grosero'
  | 'otro_compromiso'
  | 'confirmado'
  | 'numero_equivocado'
  | 'buzon'
  | 'no_molestar'
  | 'volver_a_llamar'
  | 'otro';

export const CALL_RESULT_LABELS: Record<CallResult, string> = {
  no_contesta: 'No contestó',
  no_conoce_candidato: 'No conoce al candidato',
  grosero: 'Grosero / maltrato',
  otro_compromiso: 'Tiene otro compromiso',
  confirmado: 'Confirmado — sí apoya',
  numero_equivocado: 'Número equivocado o no existe',
  buzon: 'Buzón de voz / no suena',
  no_molestar: 'Pidió que no lo llamen más',
  volver_a_llamar: 'Volver a llamar después',
  otro: 'Otro',
};

export const CALL_RESULTS = Object.keys(CALL_RESULT_LABELS) as CallResult[];

// Registro de UNA llamada a un Afiliado — nunca se actualiza, solo se crea
// uno nuevo por cada intento, así queda el historial completo (ver
// CallsService). personCedula apunta a Person (no a Affiliate) porque Person
// nunca se borra (ver AffiliatesService.remove — solo borra la fila de
// affiliates, no la Persona), así que el historial de llamadas de una cédula
// sobrevive aunque el Afiliado se borre y se vuelva a cargar después.
@Entity('call_logs')
export class CallLog {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column()
  personCedula: string;

  @ManyToOne(() => Person)
  @JoinColumn({ name: 'personCedula' })
  person: Person;

  @Column({ type: 'text' })
  result: CallResult;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  // Para el resultado "volver_a_llamar" — cuándo reintentar, si quien llamó lo anotó.
  @Column({ type: 'timestamp', nullable: true })
  callbackAt: Date | null;

  // Quién hizo la llamada — llave foránea real a persons, igual que
  // flaggedByCedula en affiliate-pedagogy-flag.entity.ts: ese dato debe
  // quedar permanente.
  @Index()
  @Column()
  callerCedula: string;

  @ManyToOne(() => Person)
  @JoinColumn({ name: 'callerCedula' })
  caller: Person;

  @CreateDateColumn()
  calledAt: Date;
}
