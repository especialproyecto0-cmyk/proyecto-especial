import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Observable, Subject, filter, interval, map, merge } from 'rxjs';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';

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
  kind: 'delivery' | 'request' | 'reply' | 'resolved' | 'plan';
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
      const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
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

  // Lo que le llega a una pantalla: lo de su campaña (y, si es un punto, solo lo suyo y lo de toda la campaña)
  stream(campaignId: number, pointId: number | null): Observable<{ data: TransportEvent | { kind: 'ping' } }> {
    const mine = this.events.pipe(
      filter((e) => e.campaignId === campaignId && (pointId === null || e.pointId === null || e.pointId === pointId)),
      map((e) => ({ data: e })),
    );
    const pings = interval(KEEPALIVE_MS).pipe(map(() => ({ data: { kind: 'ping' as const } })));
    return merge(mine, pings);
  }
}
