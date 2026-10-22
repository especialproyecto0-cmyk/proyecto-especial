import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { errorText } from '../backups/backup-format.js';

// Mientras corre, se renueva cada minuto; si un servidor se cae a mitad de
// una corrida, a los 5 minutos sin renovarse se da por terminada y se puede
// volver a arrancar.
const TOUCH_MS = 60_000;
export const STALE_SECONDS = 5 * 60;

export interface JobStatus {
  running: boolean;
  progress: Record<string, number> | null;
}

// Corridas largas que arranca un pedido y siguen solas (importar el censo,
// ubicar direcciones): si hay una en curso y cuánto lleva, anotado en la base
// (public.platform_jobs, ver PlatformJob) — no en la memoria de un servidor —
// para que con varios servidores cualquiera lo vea y no arranquen dos a la vez.
@Injectable()
export class PlatformJobs {
  private readonly logger = new Logger('Corridas');

  constructor(private readonly main: DataSource) {}

  // Aparta la corrida: true si no había otra (o la que había se cayó).
  async tryStart(key: string): Promise<boolean> {
    const rows: unknown[] = await this.main.query(
      `INSERT INTO public.platform_jobs (key, running, progress, "startedAt", "updatedAt")
       VALUES ($1, true, NULL, now(), now())
       ON CONFLICT (key) DO UPDATE SET running = true, progress = NULL, "startedAt" = now(), "updatedAt" = now()
        WHERE platform_jobs.running = false OR platform_jobs."updatedAt" < now() - make_interval(secs => $2)
       RETURNING key`,
      [key, STALE_SECONDS],
    );
    return rows.length > 0;
  }

  // Lo que lleva (también la renueva)
  async progress(key: string, progress: Record<string, number>): Promise<void> {
    await this.main.query(
      `UPDATE public.platform_jobs SET progress = $2, "updatedAt" = now() WHERE key = $1`,
      [key, JSON.stringify(progress)],
    );
  }

  async finish(key: string): Promise<void> {
    await this.main.query(
      `UPDATE public.platform_jobs SET running = false, "updatedAt" = now() WHERE key = $1`,
      [key],
    );
  }

  async status(key: string): Promise<JobStatus> {
    const rows: Array<{
      running: boolean;
      progress: Record<string, number> | null;
    }> = await this.main.query(
      `SELECT running AND "updatedAt" >= now() - make_interval(secs => $2) AS running, progress
         FROM public.platform_jobs WHERE key = $1`,
      [key, STALE_SECONDS],
    );
    return {
      running: rows[0]?.running ?? false,
      progress: rows[0]?.progress ?? null,
    };
  }

  // La corrida ya apartada sigue sola: se renueva cada minuto y se suelta al
  // terminar, bien o mal. No se espera aquí.
  runApart(key: string, label: string, work: () => Promise<void>): void {
    const timer = setInterval(() => {
      this.main
        .query(
          `UPDATE public.platform_jobs SET "updatedAt" = now() WHERE key = $1 AND running`,
          [key],
        )
        .catch(() => undefined);
    }, TOUCH_MS);
    timer.unref();
    work()
      .catch((err) =>
        this.logger.warn(`${label}: la corrida falló: ${errorText(err)}`),
      )
      .finally(() => {
        clearInterval(timer);
        this.finish(key).catch((err) =>
          this.logger.warn(
            `${label}: no se pudo marcar como terminada: ${errorText(err)}`,
          ),
        );
      });
  }
}

// Lo que usan el censo, Transporte y Pedagogía de PlatformJobs
export type Jobs = Pick<
  PlatformJobs,
  'tryStart' | 'progress' | 'finish' | 'status' | 'runApart'
>;

// Igual que PlatformJobs pero en memoria: para las pruebas (que arman los
// servicios sin base de datos). La app siempre usa PlatformJobs.
export class InMemoryJobs implements Jobs {
  private readonly jobs = new Map<string, JobStatus>();

  tryStart(key: string): Promise<boolean> {
    if (this.jobs.get(key)?.running) return Promise.resolve(false);
    this.jobs.set(key, { running: true, progress: null });
    return Promise.resolve(true);
  }

  progress(key: string, progress: Record<string, number>): Promise<void> {
    this.jobs.set(key, {
      running: this.jobs.get(key)?.running ?? false,
      progress,
    });
    return Promise.resolve();
  }

  finish(key: string): Promise<void> {
    const job = this.jobs.get(key);
    if (job) job.running = false;
    return Promise.resolve();
  }

  status(key: string): Promise<JobStatus> {
    return Promise.resolve(
      this.jobs.get(key) ?? { running: false, progress: null },
    );
  }

  runApart(key: string, _label: string, work: () => Promise<void>): void {
    work()
      .catch(() => undefined)
      .finally(() => void this.finish(key));
  }
}
