import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { EMPTY, Observable, Subject, filter, finalize, interval, map, merge, takeUntil, timer } from 'rxjs';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { databaseSsl } from '../shared/database-ssl.js';

// Avisos al instante de Transporte (ver docs/adr/0004): cuando un punto
// entrega un carro, pide carros o el admin responde, las pantallas abiertas se
// enteran en el momento por una conexión abierta (eventos del servidor). Con
// dos servidores, el que guarda el cambio lo anuncia con NOTIFY de Postgres y
// los demás lo escuchan con LISTEN, en una conexión aparte (fuera del pool).
// Si esa conexión no se puede abrir, cada servidor avisa solo a los suyos y las
// pantallas igual preguntan cada 60 segundos.

export interface TransportEvent {
  campaignId: number;
  // null: algo de toda la campaña (planeación)
  pointId: number | null;
  // close: cerrar las conexiones de una cuenta (nunca le llega a la pantalla)
  kind: 'delivery' | 'request' | 'reply' | 'resolved' | 'plan' | 'close';
  username?: string;
}

// Hallazgo n.º 152: las conexiones no tenían tope ni vida máxima, una que no lee iba guardando en la memoria del
// servidor cada aviso, y seguían abiertas aunque al punto le cambiaran la clave. Ahora:
// - cada una dura como mucho LIVE_MAX_MS: la pantalla se vuelve a conectar sola (useTransportStream) y, al hacerlo, se
//   revisa otra vez el pase (si cambió la clave, ya no entra);
// - por cuenta, como mucho LIVE_PER_ACCOUNT (la de un punto la comparten varios celulares): con una más, se cierra la
//   más vieja de esa cuenta; por campaña y en el servidor también hay tope (con más, no se abre: la pantalla pregunta
//   cada minuto igual);
// - cambiar la clave del punto (o quitarlo) cierra enseguida sus conexiones (closeAccount).
export const LIVE_MAX_MS = 30 * 60_000;
export const LIVE_PER_ACCOUNT = 10;
export const LIVE_PER_CAMPAIGN = 300;
export const LIVE_TOTAL = 3_000;

interface LiveConnection {
  campaignId: number;
  account: string;
  close: Subject<void>;
}

const CHANNEL = 'eve_transport';
// Señal de vida para que Railway (o un proxy) no corte la conexión
const KEEPALIVE_MS = 25_000;

@Injectable()
export class TransportEventsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('TransportEvents');
  private readonly events = new Subject<TransportEvent>();
  private readonly origin = randomUUID();
  private listener: Client | null = null;
  private closing = false;
  // Las conexiones abiertas en este servidor, en orden de llegada
  private readonly live = new Set<LiveConnection>();

  async onModuleInit() {
    if (!process.env.DATABASE_URL || process.env.NODE_ENV === 'test') return;
    await this.listen();
  }

  async onModuleDestroy() {
    this.closing = true;
    await this.listener?.end().catch(() => undefined);
  }

  private async listen() {
    try {
      const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: databaseSsl() });
      client.on('notification', (msg) => {
        if (msg.channel !== CHANNEL || !msg.payload) return;
        try {
          const { origin, ...event } = JSON.parse(msg.payload) as TransportEvent & { origin: string };
          if (origin !== this.origin) this.events.next(event);
        } catch {
          // Un aviso que no se entiende no tumba nada
        }
      });
      client.on('error', () => this.retry());
      client.on('end', () => this.retry());
      await client.connect();
      await client.query(`LISTEN ${CHANNEL}`);
      this.listener = client;
    } catch (e) {
      this.logger.warn(`No se pudo escuchar los avisos entre servidores: ${(e as Error).message}`);
      this.retry();
    }
  }

  private retry() {
    if (this.closing) return;
    this.listener = null;
    setTimeout(() => void this.listen(), 10_000).unref?.();
  }

  // Avisa a las pantallas de este servidor y, por Postgres, a las de los demás
  emit(event: TransportEvent) {
    this.events.next(event);
    const client = this.listener;
    if (!client) return;
    client.query('SELECT pg_notify($1, $2)', [CHANNEL, JSON.stringify({ ...event, origin: this.origin })]).catch(() => undefined);
  }

  // Cerrar las conexiones de una cuenta (en este servidor y, por Postgres, en los demás)
  closeAccount(campaignId: number, username: string) {
    this.emit({ campaignId, pointId: null, kind: 'close', username: username.toLowerCase() });
  }

  // Cuántas hay abiertas (para las pruebas y los registros)
  get liveCount(): number {
    return this.live.size;
  }

  // Lo que le llega a una pantalla: lo de su campaña (y, si es un punto, solo lo suyo y lo de toda la campaña).
  // account: el usuario de quien la abre.
  stream(
    campaignId: number,
    pointId: number | null,
    account = '',
  ): Observable<{ data: TransportEvent | { kind: 'ping' } }> {
    const key = account.toLowerCase();
    const inCampaign = [...this.live].filter((c) => c.campaignId === campaignId).length;
    if (this.live.size >= LIVE_TOTAL || inCampaign >= LIVE_PER_CAMPAIGN) return EMPTY;
    // Con una más de las que deja esa cuenta, se cierra la más vieja suya
    const ofAccount = [...this.live].filter((c) => c.campaignId === campaignId && c.account === key);
    if (ofAccount.length >= LIVE_PER_ACCOUNT) ofAccount[0].close.next();

    const conn: LiveConnection = { campaignId, account: key, close: new Subject<void>() };
    this.live.add(conn);
    const closeMine = this.events.pipe(
      filter((e) => e.kind === 'close' && e.campaignId === campaignId && e.username === key),
    );
    const mine = this.events.pipe(
      filter(
        (e) =>
          e.kind !== 'close' &&
          e.campaignId === campaignId &&
          (pointId === null || e.pointId === null || e.pointId === pointId),
      ),
      map((e) => ({ data: e })),
    );
    const pings = interval(KEEPALIVE_MS).pipe(map(() => ({ data: { kind: 'ping' as const } })));
    return merge(mine, pings).pipe(
      takeUntil(merge(conn.close, closeMine, timer(LIVE_MAX_MS))),
      finalize(() => this.live.delete(conn)),
    );
  }
}
