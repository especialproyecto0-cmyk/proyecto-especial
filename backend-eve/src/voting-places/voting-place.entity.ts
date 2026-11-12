import { Entity, PrimaryColumn, Column } from 'typeorm'

export type VotingPlaceSource = 'catalog' | 'derived'

// Un puesto de votación de divipol.DBF. lat/lng/precision los llena el script
// geocode-puestos; covered lo marca el usuario desde el mapa de planeación.
@Entity({ name: 'voting_places', schema: 'public' })
export class VotingPlace {
  // Llave divipol "dep-mun-zon-pue" (ej. "03-001-90-01") cuando el puesto viene del
  // catálogo geocodificado; si no, una llave derivada "X|MUNICIPIO|NOMBRE"
  // (ver place-match.ts), que no tiene códigos divipol y por eso deja dep/mun/pue en null.
  @PrimaryColumn()
  key: string

  // De dónde salió esta fila — antes esto solo se podía adivinar mirando si
  // `key` empezaba con "X|" o si `dep` era null. 'catalog': viene del Excel
  // geocodificado (npm run import:puestos), con lat/lng reales. 'derived':
  // lo creó automáticamente el cruce del censo para un puesto fuera del
  // catálogo (ver CensusService) — sin coordenadas hasta que se geocodifique.
  @Column({ type: 'text', default: 'derived' })
  source: VotingPlaceSource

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

  // 'exacto' | 'calle' | 'no encontrado' (OpenStreetMap o Google) | 'manual' (lo
  // movió un admin en el mapa). Para medir el camino a pie, solo 'exacto' y 'manual'.
  @Column({ nullable: true })
  precision: string

  // Quién lo ubicó la última vez («Google», «Ana Gómez (Admin)») y cuándo
  @Column({ type: 'text', nullable: true })
  placedBy: string | null

  @Column({ type: 'timestamptz', nullable: true })
  placedAt: Date | null

  // La última vez que se le preguntó a Google (para no volver a preguntar lo mismo cada vez)
  @Column({ type: 'timestamptz', nullable: true })
  googleTriedAt: Date | null

  @Column({ nullable: true })
  matchedBy: string

  @Column({ nullable: true })
  osmName: string

  @Column({ default: false })
  covered: boolean

  @Column({ nullable: true })
  geocodedAt: string

  // Cuántos votantes tiene registrados el censo en este puesto en total (no
  // solo nuestros afiliados) — lo llena CensusService en cada cruce, contando
  // el censo.dbf agrupado por el mismo código dep-mun-zon-pue de este puesto.
  // Sirve para calcular % de cobertura (afiliados / total de votantes aquí).
  @Column({ type: 'int', nullable: true })
  registeredVoters: number | null
}
