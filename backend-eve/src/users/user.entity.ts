import { Entity, PrimaryGeneratedColumn, Column, OneToOne, JoinColumn } from 'typeorm'
import { Person } from '../people/person.entity.js'

// pedagogo_afiliados es un rol totalmente aparte de pedagogo (Pedagogía de
// Líderes) — cuenta y credenciales propias, aunque en la práctica sea la
// misma persona, porque son paneles y accesos distintos.
//
// supervisor: un "admin" recortado — ve y trabaja Organización, Informes,
// Gráficas, Comparar con otra Base de Datos, Pedagogía (Líderes y Afiliados)
// y Mapa de planeación, pero NUNCA Revisión de Fotos, Credenciales, Censo
// Electoral, Cargas ni Configuración (eso sigue siendo solo de Admin).
//
// digitador: ayuda al Admin (Edil o Concejal) a digitar su base — solo los
// afiliados de los líderes que le asignaron (y líderes o coordinadores si se
// lo permiten). Lo crea el Admin, dentro del cupo que le aprobó el Super
// Admin (ver DigitizersService). No ve nada más del sistema.
//
// ayudante: digita para UN coordinador, como él (solo sus líderes, con su
// plazo, y lo revisa el mismo verificador). Lo crea el Admin en Cargas ›
// Digitadores › Coordinadores; el coordinador no los pide ni los crea. Ver
// coordinator-helpers.service.ts.
//
// visor_aux: el Auxiliar del Visor (docs/contexto.md, punto 60; ADR 0014). Le ayuda a UN Visor
// con su libreta: crea reuniones, pasa lista, anota y agrega contactos, todo en la libreta del
// Visor y con su nombre. Ve solo las notas que escribe él y borra solo lo suyo. Lo crea el Admin
// en Credenciales › Auxiliares del Visor. No ve nada más de la campaña. Ver visor-aux.service.ts.
//
// encargado_punto: la cuenta de UN punto de transporte el día de elecciones
// (ver docs/adr/0003). La crea el admin en Transporte › Puntos; se abre en
// varios celulares a la vez y cada celular dice quién lo usa. Solo ve su
// punto y vence a la medianoche del día de elecciones (accessUntil).
export type UserRole =
  | 'admin'
  | 'coordinator'
  | 'leader'
  | 'reviewer'
  | 'pedagogo'
  | 'pedagogo_afiliados'
  | 'supervisor'
  | 'viewer'
  | 'llamador'
  | 'digitador'
  | 'ayudante'
  | 'visor_aux'
  | 'encargado_punto'

@Entity('users')
export class User {
    @PrimaryGeneratedColumn()
    id: number

    @Column()
    personCedula: string

    @OneToOne(() => Person)
    @JoinColumn({ name: 'personCedula' })
    person: Person

    @Column({ unique: true })
    username: string

    @Column()
    passwordHash: string

    @Column()
    role: UserRole

    // Se actualiza cada vez que el frontend manda un "heartbeat" mientras la
    // persona tiene la página abierta. Si esta fecha es reciente (menos de ~1
    // minuto), consideramos que está "en línea" ahora mismo.
    @Column({ nullable: true })
    lastSeenAt: Date

    // Última ubicación GPS mandada junto con el heartbeat — hoy solo la manda
    // el rol Pedagogo (ver useHeartbeat con withLocation), para el mapa de
    // Pedagogía del Admin. Se queda vacía si el navegador no dio permiso.
    @Column({ type: 'double precision', nullable: true })
    lat: number | null

    @Column({ type: 'double precision', nullable: true })
    lng: number | null

    @Column({ type: 'timestamp', nullable: true })
    locationUpdatedAt: Date | null

    // Cuenta suspendida (Credenciales › Suspender): no puede entrar y, si
    // estaba adentro, sale en su siguiente clic. No se borra nada suyo
    // (notas, fotos, asignaciones); "Reactivar" la devuelve tal cual.
    @Column({ type: 'timestamp', nullable: true })
    suspendedAt: Date | null

    // Sube cada vez que se le cambia la contraseña o se suspende: los pases
    // (tokens) firmados con un número anterior dejan de servir al instante —
    // antes, con la contraseña restablecida, seguía adentro hasta 8 horas.
    @Column({ type: 'int', default: 0 })
    sessionVersion: number

    // Plazo de acceso (Credenciales › Plazo): pasada esta fecha y hora no
    // puede entrar y, si estaba adentro, sale en su siguiente clic ("Tu plazo
    // de acceso terminó."). null = sin plazo. Ampliarlo lo deja entrar otra
    // vez con la misma contraseña; nada suyo se borra.
    @Column({ type: 'timestamptz', nullable: true })
    accessUntil: Date | null

    // Solo para un Digitador: qué puede digitar, separado por comas
    // ("affiliates", "leaders", "coordinators"). Ver digitizer-rules.ts.
    @Column({ type: 'text', nullable: true })
    digitizerScope: string | null

    // Solo para un Admin: la tarjeta de Digitadores de Cargas › Manual que
    // cerró con la × (su clave, ej. "ask" o "pending:12"). Vuelve a salir
    // solo cuando cambia (una respuesta del Super Admin). Ver DigitizerTeamCard.
    @Column({ type: 'text', nullable: true })
    digitizerCardDismissed: string | null

    // Solo para un Ayudante: de qué coordinador es (su cédula); para un Auxiliar del
    // Visor, de qué Visor (la cédula de la persona del Visor)…
    @Column({ type: 'text', nullable: true })
    helperOf: string | null

    // …y su contraseña, cifrada con la llave del servidor (ver secret-box.ts),
    // para que el coordinador (o el Visor) y el admin se la puedan ver y pasar. Nunca sale
    // en las listas de usuarios (ver publicUser).
    @Column({ type: 'text', nullable: true })
    helperSecret: string | null

    // Solo para el Encargado de punto: de qué punto de transporte es (ver
    // transport/transport-plan.service.ts). Su contraseña va en helperSecret.
    @Column({ type: 'int', nullable: true })
    transportPointId: number | null

    // Solo para un Pedagogo de Líderes: qué ve en su celular (Pedagogía › Asignaciones; punto 64).
    // Desde el punto 87: null = Solo Visitas (sin tocar); 'both' = Visitas y Actividades;
    // 'activities' = solo Actividades (alguien que solo registra). Ver activities/activities.rules.ts.
    @Column({ type: 'text', nullable: true })
    fieldTabs: string | null
}

// Una cuenta tal como sale hacia la pantalla: nunca con la contraseña cifrada
// (passwordHash, helperSecret) ni la versión de sesión, que son solo del
// servidor. Toda lista de usuarios que se devuelva en una respuesta pasa por aquí.
export type PublicUser = Omit<User, 'passwordHash' | 'sessionVersion' | 'helperSecret'>

export function publicUser(user: User): PublicUser {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { passwordHash, sessionVersion, helperSecret, ...rest } = user
    return rest
}