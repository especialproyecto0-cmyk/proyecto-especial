import { Entity, PrimaryColumn, Column } from 'typeorm';

// Una sola fila (id fijo en 1) con los interruptores globales del sistema —
// se arma así, en vez de una tabla clave-valor genérica, porque hoy solo hay
// UNA bandera; si aparecen más adelante, ahí sí se justifica generalizar.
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
}
