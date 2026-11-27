import { Column, Entity, PrimaryColumn } from 'typeorm';

// Los intentos de entrar con un usuario (ver LoginAttempts): cuántos lleva
// seguidos y, si se pasó, hasta cuándo está en pausa. Vive en public y no en
// la memoria de un servidor, para que con varios servidores la cuenta sea una
// sola (si no, cada servidor daría sus propios 5 intentos).
@Entity({ name: 'login_attempts', schema: 'public' })
export class LoginAttempt {
  // "u:" y el usuario tal como lo escribieron, en minúsculas (ver loginKey).
  // También los que no existen: así la pantalla responde igual y no deja
  // averiguar qué usuarios son de verdad. Las de "ip:…" son conexiones de
  // internet (la marca, nunca la IP: ver clientConnection) y las de
  // "codigo-seguridad:…", el código de seguridad de cada cuenta.
  @PrimaryColumn({ type: 'varchar', length: 120 })
  key: string;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  @Column({ type: 'timestamptz' })
  lastAttemptAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  lockedUntil: Date | null;
}
