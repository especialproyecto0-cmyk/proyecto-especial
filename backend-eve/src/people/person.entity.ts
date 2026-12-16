import { Entity, PrimaryColumn, Column, Index, BeforeInsert, BeforeUpdate } from 'typeorm'
import { PERSON_NAME_ORDER_INDEX, PERSON_SEARCH_INDEX } from './person-search.js'
import { cleanBirthDate } from './birth-date.js'

// El índice de búsqueda y el de las listas por nombre los arma
// ensureSearchIndex (TypeORM no sabe armar unos así); synchronize: false para
// que tampoco los borre al arrancar.
@Entity('persons')
@Index(PERSON_SEARCH_INDEX, { synchronize: false })
@Index(PERSON_NAME_ORDER_INDEX, { synchronize: false })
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

  // Cuántas veces seguidas Google no encontró esta misma dirección (hallazgo n.º 23, ver pedagogy/geocode-retry.ts):
  // con 3, «Reintentar» ya no la vuelve a pagar hasta que la corrijan. Vuelve a 0 cuando se ubica.
  @Column({ type: 'int', default: 0 })
  geocodeMisses: number

  // Qué tan exacta quedó la ubicación (ver google-maps.rules.ts › precisionOf):
  // 'exact' (la casa o la esquina), 'street', 'barrio', 'city' (Google no encontró
  // la casa) o 'manual' (el admin puso el punto en el mapa). null: se ubicó antes
  // de guardar esto (Transporte la vuelve a ubicar para saberlo).
  @Column({ type: 'text', nullable: true })
  geoPrecision: string | null

  // La foto de la persona: una por cédula, la misma si es coordinador, líder y
  // afiliado a la vez (no es la foto del volante que valida el Revisor). La
  // ponen el Admin o el Supervisor desde la ficha (el Admin también en bloque,
  // Cargas › Fotos de personas) y el coordinador desde Digitar: la suya y la de
  // sus líderes, solo si no tienen. En Amazon (ver personPhotoKey).
  // Ver people/person-photo.service.ts.
  @Column({ type: 'text', nullable: true })
  photoPath: string | null

  @Index()
  @Column({ type: 'timestamptz', nullable: true })
  photoAt: Date | null

  // Quién la puso: su nombre (para la ficha, aunque luego se borre su cuenta),
  // su rol ('admin', 'supervisor' o 'coordinator') y su cédula (para filtrar
  // «Puestas por coordinadores» por coordinador)
  @Column({ type: 'text', nullable: true })
  photoByName: string | null

  @Column({ type: 'text', nullable: true })
  photoByRole: string | null

  @Index()
  @Column({ type: 'text', nullable: true })
  photoByCedula: string | null

  // Si se trajo de un respaldo (Super Admin › Respaldos › «Restaurar
  // personas»): cuándo, de qué respaldo y quién. La ficha lo dice.
  @Column({ type: 'timestamptz', nullable: true })
  restoredAt: Date | null

  @Column({ type: 'text', nullable: true })
  restoredFrom: string | null

  // Nunca sale en las respuestas (select: false): en lo restaurado antes del 27 nov aquí quedó el usuario del Super
  // Admin, y las listas y la búsqueda lo devolvían tal cual. La ficha dice «Soporte de EVE» (hallazgos n.º 84 y 119)
  @Column({ type: 'text', nullable: true, select: false })
  restoredBy: string | null

  // Antes de guardar: una fecha de nacimiento que no es fecha responde «no es válida»
  // (400) en vez de un error interno de la base (ver birth-date.ts)
  @BeforeInsert()
  @BeforeUpdate()
  checkBirthDate() {
    const clean = cleanBirthDate(this.birthDate)
    if (clean !== undefined) this.birthDate = clean as string
  }
}
