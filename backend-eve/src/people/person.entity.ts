import { Entity, PrimaryColumn, Column, Index } from 'typeorm'
import { PERSON_SEARCH_INDEX } from './person-search.js'

// El índice de búsqueda lo arma ensureSearchIndex (TypeORM no sabe armar uno
// así); synchronize: false para que tampoco lo borre al arrancar.
@Entity('persons')
@Index(PERSON_SEARCH_INDEX, { synchronize: false })
export class Person {
  @PrimaryColumn()
  cedula: string

  @Column()
  firstName: string

  @Column()
  lastName: string

  @Column({ nullable: true })
  phone: string

  @Column({ nullable: true })
  phone2: string // Segundo teléfono (TELEFONO2)

  @Column({ nullable: true })
  email: string

  @Column({ nullable: true })
  address: string

  @Column({ nullable: true })
  neighborhood: string // Barrio

  @Column({ nullable: true })
  municipality: string // Municipio de residencia (distinto del municipio de votación)

  @Column({ type: 'date', nullable: true })
  birthDate: string // Fecha de nacimiento (FECNAC)

  @Column({ nullable: true })
  sex: string // Sexo (SEXO) — mismo formato de Excel que Elector, texto libre

  // Coordenadas de `address`, geocodificadas con Nominatim (ver PedagogyService.
  // geocodeLeaderAddresses) — hoy solo se usan para ubicar Líderes en el mapa de
  // Pedagogía, pero quedan aquí (no en Leader) porque le pertenecen a la dirección
  // de la Persona, sin importar qué rol tenga.
  @Column({ type: 'double precision', nullable: true })
  lat: number | null

  @Column({ type: 'double precision', nullable: true })
  lng: number | null

  @Column({ type: 'timestamp', nullable: true })
  geocodedAt: Date | null

  // La dirección que de verdad se geocodificó la última vez — para poder
  // detectar si `address` cambió DESPUÉS de ese intento (ej. alguien corrigió
  // una dirección mal escrita) y así saber que hay que volver a ubicarla, en
  // vez de quedarnos con una coordenada vieja apuntando a la dirección anterior.
  @Column({ type: 'text', nullable: true })
  geocodedAddress: string | null
}