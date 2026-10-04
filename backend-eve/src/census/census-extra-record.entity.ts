import { Entity, PrimaryColumn, Column, CreateDateColumn, UpdateDateColumn } from 'typeorm';

// Registros de censo "a mano" — para cédulas que el censo.dbf/divipol.dbf
// oficiales no traen (o traen desactualizadas), subidas por Excel con el
// puesto ya resuelto por NOMBRE (departamento, municipio, puesto, dirección,
// mesa), no por código divipol. Viven aparte de censo.dbf/divipol.dbf a
// propósito: no hay forma de escribirle un registro suelto a un .dbf sin
// arriesgar el archivo, y esto es mucho más simple de mantener.
//
// CensusService.crossAffiliates() las aplica DESPUÉS del cruce oficial y
// SIEMPRE ganan sobre lo que haya salido de censo.dbf/divipol.dbf para esa
// cédula — así, si ya estaba en el censo oficial, este registro actualiza su
// puesto; si no estaba, lo agrega como encontrado. La localidad NO se guarda
// aquí: se resuelve fresca en cada cruce contra el divipol.dbf que esté
// cargado en ese momento (por nombre de municipio+puesto), para que si subes
// un divipol.dbf más completo más adelante, la próxima vez que cruces se
// aproveche solo, sin tener que volver a subir estos registros.
@Entity({ name: 'census_extra_records', schema: 'public' })
export class CensusExtraRecord {
  @PrimaryColumn()
  cedula: string;

  @Column()
  departmentName: string;

  @Column()
  municipalityName: string;

  @Column()
  placeName: string;

  @Column({ type: 'text', nullable: true })
  address: string | null;

  @Column({ type: 'text', nullable: true })
  mesa: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
