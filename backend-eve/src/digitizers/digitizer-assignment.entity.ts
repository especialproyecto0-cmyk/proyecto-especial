import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from 'typeorm';

// Qué le toca a cada Digitador: un Coordinador completo (todos sus líderes,
// también los que se le agreguen después) o un Líder suelto. Cada fila tiene
// UNO de los dos. A diferencia de Llamadas, dos digitadores pueden tener lo
// mismo (van casa a casa por la misma zona): igual no se puede repetir una
// cédula. Sin asignaciones, el digitador no ve líderes.
//
// Cédulas sueltas, sin llaves foráneas (como call_assignments): "Borrar
// TODO" y restaurar respaldos no chocan con esta tabla.
@Entity('digitizer_assignments')
@Index(['digitizerCedula', 'coordinatorCedula'], { unique: true })
@Index(['digitizerCedula', 'leaderCedula'], { unique: true })
export class DigitizerAssignment {
  @PrimaryGeneratedColumn()
  id: number;

  // La cédula (sintética, "DIG-…") del usuario Digitador
  @Index()
  @Column()
  digitizerCedula: string;

  @Index()
  @Column({ type: 'text', nullable: true })
  coordinatorCedula: string | null;

  @Index()
  @Column({ type: 'text', nullable: true })
  leaderCedula: string | null;

  @CreateDateColumn()
  createdAt: Date;
}
