import { Entity, PrimaryColumn, Column } from 'typeorm';

// Una sola fila (id fijo en 1) con los interruptores globales del sistema —
// se arma así, en vez de una tabla clave-valor genérica, porque son pocas
// banderas; si siguen apareciendo muchas más, ahí sí se justifica generalizar.
@Entity('system_settings')
export class SystemSetting {
  @PrimaryColumn({ default: 1 })
  id: number;

  // Si está en true, los afiliados con crossStatus 'not_found' desaparecen de
  // GET /affiliates/by-leader/:cedula — la vista de "mis afiliados" del Líder
  // (y la de cada uno de sus líderes dentro del panel del Coordinador). En
  // Organización, Informes y Exportar (todos sobre /affiliates completo)
  // siguen apareciendo siempre — ahí es donde Jorge quiere seguir viendo
  // TODOS los registros que ingresó cada líder, sin excepción.
  @Column({ default: false })
  hideNotFoundFromLeaders: boolean;

  // «Los líderes solo ven nombre y cédula» (punto 42 del contexto): en
  // GET /affiliates/by-leader/:cedula pedido por un Líder (también el
  // coordinador que entra como líder), cada afiliado va solo con su nombre, su
  // cédula y lo de la foto del volante: sin teléfono, dirección, barrio,
  // ciudad, puesto ni mesa. Lo prende y lo apaga el Admin en Configuración. El
  // Coordinador, el Admin, el Supervisor y el Visor siguen viendo todo.
  @Column({ default: false })
  leadersOnlyNameAndCedula: boolean;

  // El aviso de descargas grandes en el Inicio del Admin (punto 11 del contexto, ADR 0012): sale cuando
  // otra persona descarga, imprime o comparte más de estas personas con celular o dirección. 0 = no avisar.
  @Column({ type: 'int', default: 1000 })
  bigDownloadAlert: number;

  // Con un municipio (ej. "BARRANQUILLA"), los Líderes solo ven a los
  // afiliados que según el censo votan ahí — mismo alcance que
  // hideNotFoundFromLeaders (sus listas y el panel del Coordinador). Vacío: se
  // ven los de todos los municipios.
  @Column({ type: 'text', nullable: true })
  leadersMunicipality: string | null;

  // Si está en true, Pedagogo de Líderes y Pedagogo de Afiliados NO pueden
  // entrar a su panel sin antes dar permiso de ubicación (ver LocationGate.jsx
  // en el frontend) — así el Admin los ve en el mapa de "dónde están". En
  // false, entran sin que se les pida nada; simplemente no van a aparecer en
  // ese mapa. Por defecto en true porque así funcionaba ya Pedagogía de
  // Líderes antes de que existiera este interruptor.
  @Column({ default: true })
  requireLocation: boolean;

  // Si el Pedagogo de Líderes ve, en cada líder, las visitas anteriores (lo que
  // se anotó, las fotos y quién fue). Apagado (lo de siempre desde nov 2026, lo
  // pidió el usuario): solo ve el estado del líder y cuántas veces lo visitó él
  // mismo; el servidor no le da las notas. El Admin lo prende en Configuración.
  @Column({ default: false })
  pedagogosSeeHistory: boolean;

  // «Foto obligatoria para digitar» (Cargas › Digitadores › Coordinadores):
  // el coordinador que digita pone primero su foto y la de cada líder antes de
  // digitarle. Lo pide la pantalla; el servidor no rechaza afiliados por eso,
  // para que nunca se pierda lo digitado sin señal. Ver coordinator-digit.service.ts.
  @Column({ default: true })
  coordinatorPhotoRequired: boolean;

  // «Campos obligatorios al digitar afiliados» (Cargas › Digitadores › Equipo, punto 86): qué
  // campos no se pueden dejar vacíos, aparte para coordinadores y digitadores. null = ninguno.
  // Lo pide la pantalla; el servidor no rechaza por esto. Ver digitizers/required-fields.rules.ts.
  @Column({ type: 'jsonb', nullable: true })
  requiredAffiliateFields: { coordinator: string[]; leader?: string[]; digitizer: string[] } | null;

  // Los números de las alertas de datos raros de los coordinadores (desde
  // cuántos iguales se avisa); sin tocar, los de siempre. Ver
  // digitizers/coordinator-alerts.ts.
  @Column({ type: 'jsonb', nullable: true })
  coordinatorAlerts: Record<string, number> | null;

  // Cuándo se llenó, una sola vez, la foto de la persona con la foto de
  // registro de lo que ya había entrado antes de que existiera (ver
  // CoordinatorDigitService.fillRegistryPhotos). Si después el Admin quita
  // una, no vuelve a aparecer sola.
  @Column({ type: 'timestamptz', nullable: true })
  registryPhotosFilledAt: Date | null;

  // El calendario de actividad de los coordinadores (ver
  // digitizers/coordinator-activity.ts): desde cuándo se anota cada cosa al
  // pasar, y cuándo se armó, una sola vez, lo de antes con lo que ya estaba
  // guardado (todo lo anterior a activitySince).
  @Column({ type: 'timestamptz', nullable: true })
  activitySince: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  activityFilledAt: Date | null;

  // Desde cuándo se anotan los días que entra cada digitador (login_days;
  // antes no se sabe). Ver digitizers/digitizer-activity.ts.
  @Column({ type: 'timestamptz', nullable: true })
  loginDaysSince: Date | null;
}
