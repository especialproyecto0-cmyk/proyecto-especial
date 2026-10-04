import { Entity, PrimaryColumn, Column } from 'typeorm';

// Un renglón normalizado del Censo.DBF oficial (~2 millones de filas) — vive
// en Postgres en vez de en el archivo .dbf porque crossAffiliates() antes
// cargaba el .dbf ENTERO en memoria cada vez que alguien daba "Cruzar Censo",
// y eso revienta la RAM del servidor en producción (Railway da ~512 MB).
//
// Se llena de dos formas:
//  - Subiendo Censo.DBF desde el panel (CensusService.startCensoImport, que
//    lee el archivo por lotes, sin cargarlo completo en memoria).
//  - `npm run import:censo` desde tu propia PC (más rápido para el primer
//    cargue del archivo completo, sin pasar por Railway).
@Entity({ name: 'census_records', schema: 'public' })
export class CensusRecord {
  @PrimaryColumn()
  cedula: string;

  @Column() depCode: string;
  @Column() munCode: string;
  @Column() zonCode: string;
  @Column() pueCode: string;

  // `type: 'text'` explícito a propósito: con un tipo unión (`string | null`)
  // TypeORM no puede adivinar solo la columna de Postgres a partir del tipo
  // de TypeScript (llega como "Object" genérico) y revienta al arrancar con
  // DataTypeNotSupportedError — mismo patrón ya usado en Person.geocodedAddress.
  @Column({ type: 'text', nullable: true })
  mesa: string | null;

  // Marca de qué corrida de importación dejó esta fila. Al final de cada
  // importación completa se borra todo lo que quedó de una corrida ANTERIOR
  // (una cédula que salió del censo nuevo desaparece de aquí también), sin
  // necesidad de un TRUNCATE que deje la tabla vacía a mitad de importar.
  @Column()
  importRunId: string;
}
