import { Entity, PrimaryColumn, Column } from 'typeorm'

// Un puesto de votación de divipol.DBF. lat/lng/precision los llena el script
// geocode-puestos; covered lo marca el usuario desde el mapa de planeación.
@Entity('voting_places')
export class VotingPlace {
  // Llave divipol "dep-mun-zon-pue" (ej. "03-001-90-01") cuando el puesto viene del
  // catálogo geocodificado; si no, una llave derivada "X|MUNICIPIO|NOMBRE"
  // (ver place-match.ts), que no tiene códigos divipol y por eso deja dep/mun/pue en null.
  @PrimaryColumn()
  key: string

  @Column({ type: 'text', nullable: true })
  dep: string | null

  @Column({ type: 'text', nullable: true })
  mun: string | null

  @Column({ type: 'text', nullable: true })
  zon: string | null

  @Column({ type: 'text', nullable: true })
  pue: string | null

  @Column({ nullable: true })
  department: string

  @Column({ nullable: true })
  municipality: string

  @Column({ nullable: true })
  locality: string

  @Column({ nullable: true })
  name: string

  @Column({ nullable: true })
  address: string

  @Column({ nullable: true })
  addressNormalized: string

  @Column({ nullable: true })
  barrio: string

  @Column({ type: 'real', nullable: true })
  lat: number | null

  @Column({ type: 'real', nullable: true })
  lng: number | null

  // 'exacto' | 'calle' | 'no encontrado'
  @Column({ nullable: true })
  precision: string

  @Column({ nullable: true })
  matchedBy: string

  @Column({ nullable: true })
  osmName: string

  @Column({ default: false })
  covered: boolean

  @Column({ nullable: true })
  geocodedAt: string
}
