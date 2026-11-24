import { Entity, PrimaryGeneratedColumn, PrimaryColumn, Column, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

// Transporte del día de elecciones (ver docs/adr/0002 a 0005 y 0017, y los puntos
// 34 y 65 de docs/contexto.md). La empresa reparte todos los carros, los suyos y
// los que recomienda la campaña, a puntos de la ciudad; cada coordinador tiene un
// número fijo de carros en su punto; el encargado del punto se los entrega a los
// líderes que van llegando y EVE guarda cada entrega con una foto.
//
// Sin llaves foráneas a propósito (como «Mi libreta»): si se borra una persona
// o «Borrar TODO», lo del día de elecciones queda como estaba, con el nombre
// que tenía ese día.

// ---- De toda la plataforma (schema public) ----

// Un punto de la ciudad: lo crea y edita el Super Admin, con tiempo. Varias
// campañas de la misma ciudad pueden usar el mismo y no ven lo de la otra.
@Entity('transport_points')
@Index(['city', 'name'])
export class TransportPoint {
  @PrimaryGeneratedColumn()
  id: number;

  // Ciudad o municipio, en mayúsculas (ej. «BOGOTÁ»)
  @Column({ type: 'text' })
  city: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text' })
  address: string;

  // Localidad, comuna o barrio, para reconocerlo (opcional)
  @Column({ type: 'text', nullable: true })
  zone: string | null;

  // Dónde queda en el mapa (opcional)
  @Column({ type: 'double precision', nullable: true })
  lat: number | null;

  @Column({ type: 'double precision', nullable: true })
  lng: number | null;

  // Uno que alguna campaña ya usa no se borra: se desactiva y deja de salir para escoger
  @Column({ type: 'boolean', default: true })
  active: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

// ---- De cada campaña (schema campaign_<id>) ----

// Lo general de Transporte en la campaña: una sola fila (id 1)
@Entity('transport_settings')
export class TransportSettings {
  @PrimaryColumn({ default: 1 })
  id: number;

  // El día de elecciones (de Colombia), ej. «2027-10-31». Antes de ese día, lo
  // que anoten los encargados es de práctica y no cuenta.
  @Column({ type: 'date', nullable: true })
  electionDay: string | null;

  // Hasta cuándo los coordinadores recomiendan, corrigen y quitan sus carros
  @Column({ type: 'timestamptz', nullable: true })
  trustedClosesAt: Date | null;

  // Quién puede recomendar carros (punto 65, ADR 0017): 'all' todos los
  // coordinadores; 'some' solo los escogidos (transport_recommenders). null: una
  // campaña de antes que todavía no lo abrió; la primera vez pasa a 'some' con los
  // que ya podían anotar (los que tenían carros) o ya anotaron.
  @Column({ type: 'text', nullable: true })
  recommendMode: 'all' | 'some' | null;

  // La última vez que el admin descargó la lista para la empresa…
  @Column({ type: 'timestamptz', nullable: true })
  exportedAt: Date | null;

  // …y si algo cambió después (para recordarle mandarla otra vez)
  @Column({ type: 'boolean', default: false })
  changedSinceExport: boolean;
}

// Un punto que usa la campaña: su hora límite y su encargado (con el usuario
// del punto; ver docs/adr/0003)
@Entity('transport_point_plans')
export class TransportPointPlan {
  // El id del punto (public.transport_points)
  @PrimaryColumn()
  pointId: number;

  // Hora límite de llegada de los carros, «06:30»
  @Column({ type: 'text', nullable: true })
  deadline: string | null;

  @Column({ type: 'text', nullable: true })
  managerName: string | null;

  @Column({ type: 'text', nullable: true })
  managerPhone: string | null;

  // La cuenta del punto (users.id, rol encargado_punto)
  @Column({ type: 'int', nullable: true })
  userId: number | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

// Cuántos carros tiene un coordinador en un punto. Lo pone el admin; el
// coordinador lo ve y no lo cambia. Uno puede tener carros en dos puntos.
@Entity('transport_coordinator_cars')
@Index(['coordinatorCedula', 'pointId'], { unique: true })
@Index(['pointId'])
export class TransportCoordinatorCars {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  coordinatorCedula: string;

  // null: tiene carros pero todavía no tiene punto
  @Column({ type: 'int', nullable: true })
  pointId: number | null;

  @Column({ type: 'int' })
  cars: number;

  @UpdateDateColumn()
  updatedAt: Date;
}

// Los carros recomendados (antes «de confianza»; ver docs/adr/0017): gente que la
// campaña le recomienda a la empresa para que trabaje con ella. Los recomiendan los
// coordinadores habilitados (sin tope) y el Admin; no tienen punto ni se restan del
// número de nadie: la empresa los maneja como suyos. Una placa va una sola vez.
@Entity('transport_trusted_cars')
@Index(['coordinatorCedula'])
@Index(['plate'])
export class TransportTrustedCar {
  @PrimaryGeneratedColumn()
  id: number;

  // Sin espacios ni guiones, en mayúscula: «KFM482»
  @Column()
  plate: string;

  @Column({ type: 'text' })
  driverName: string;

  // La cédula del conductor (la empresa la necesita para contratarlo). Los que se
  // anotaron antes del punto 65 no la tienen: «Falta la cédula».
  @Column({ type: 'text', nullable: true })
  driverCedula: string | null;

  @Column({ type: 'text', nullable: true })
  driverPhone: string | null;

  // Quién lo recomendó: un coordinador, o null si lo agregó el Admin («La
  // campaña»). varchar como era: cambiar el tipo haría que se borre la columna.
  @Column({ type: 'varchar', nullable: true })
  coordinatorCedula: string | null;

  // Quién lo anotó (usuario)
  @Column({ type: 'text', nullable: true })
  createdBy: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

// Los coordinadores que pueden recomendar carros cuando la campaña escoge
// «Solo los que escojas» (TransportSettings.recommendMode = 'some')
@Entity('transport_recommenders')
export class TransportRecommender {
  @PrimaryColumn({ type: 'varchar' })
  coordinatorCedula: string;

  @CreateDateColumn()
  createdAt: Date;
}

// Un carro en el punto, el día de elecciones: llegó (esperando líder) o ya se
// le entregó a un líder. Con la foto, quién lo anotó y quién lo entregó.
@Entity('transport_deliveries')
@Index(['pointId', 'practice'])
@Index(['leaderCedula'])
@Index(['plate'])
export class TransportDelivery {
  @PrimaryGeneratedColumn()
  id: number;

  // Lo pone el celular: si sin señal se manda dos veces, no se guarda dos veces
  @Column({ unique: true })
  clientId: string;

  // Un carro que esperaba líder y se entregó después: el id que puso el
  // celular al entregarlo (la foto y «Corregir» lo buscan por aquí)
  @Column({ type: 'text', nullable: true, unique: true })
  deliverClientId: string | null;

  @Column()
  pointId: number;

  @Column()
  plate: string;

  // Si la placa era de un carro recomendado al anotarla
  @Column({ type: 'int', nullable: true })
  trustedCarId: number | null;

  @Column({ type: 'text', nullable: true })
  driverName: string | null;

  @Column({ type: 'text', nullable: true })
  driverPhone: string | null;

  // null mientras espera líder
  @Column({ type: 'text', nullable: true })
  leaderCedula: string | null;

  // El nombre del líder como estaba al entregar
  @Column({ type: 'text', nullable: true })
  leaderName: string | null;

  // De qué coordinador era el líder (cuenta para su número)
  @Column({ type: 'text', nullable: true })
  coordinatorCedula: string | null;

  // Ese coordinador ya había completado su número
  @Column({ type: 'boolean', default: false })
  extra: boolean;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ type: 'text', nullable: true })
  photoPath: string | null;

  // Cuándo llegó y quién lo anotó (el nombre que dio ese celular)
  @Column({ type: 'timestamptz' })
  arrivedAt: Date;

  @Column({ type: 'text' })
  arrivedBy: string;

  @Column({ type: 'timestamptz', nullable: true })
  deliveredAt: Date | null;

  @Column({ type: 'text', nullable: true })
  deliveredBy: string | null;

  // Antes del día de elecciones: práctica, no cuenta
  @Column({ type: 'boolean', default: false })
  practice: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

// «Necesito más carros»: lo pide el punto, el admin responde, y «Ya se
// solucionó» lo cierra
@Entity('transport_car_requests')
@Index(['pointId', 'practice'])
export class TransportCarRequest {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ unique: true })
  clientId: string;

  @Column()
  pointId: number;

  // Cuántos faltan (si lo saben)
  @Column({ type: 'int', nullable: true })
  howMany: number | null;

  // De qué coordinador son los líderes que esperan (null: de varios o no sabe)
  @Column({ type: 'text', nullable: true })
  coordinatorCedula: string | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ type: 'text' })
  requestedBy: string;

  @Column({ type: 'text', nullable: true })
  reply: string | null;

  @Column({ type: 'text', nullable: true })
  repliedBy: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  repliedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  resolvedBy: string | null;

  @Column({ type: 'boolean', default: false })
  practice: boolean;

  @CreateDateColumn()
  createdAt: Date;
}

// A quién avisar al celular aunque tenga EVE cerrada (Web Push; ver
// docs/adr/0004 y transport-push.service.ts): una fila por navegador
@Entity('push_subscriptions')
@Index(['userId'])
export class PushSubscription {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  userId: number;

  @Column({ unique: true })
  endpoint: string;

  @Column({ type: 'text' })
  p256dh: string;

  @Column({ type: 'text' })
  auth: string;

  // Con qué sesión se activó (hallazgo n.º 20): si esa sesión se cierra («Salir» o «Cerrar» desde otro equipo)
  // o la cuenta cambia de versión (clave nueva, suspendida, eliminada…), este equipo ya no recibe los avisos
  @Column({ type: 'varchar', length: 64, nullable: true })
  sessionId: string | null;

  @Column({ type: 'int', nullable: true })
  sessionVersion: number | null;

  @CreateDateColumn()
  createdAt: Date;
}
