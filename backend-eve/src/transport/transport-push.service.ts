import { BadRequestException, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import webpush from 'web-push';
import { PushSubscription } from './transport.entities.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { schemaFor } from '../tenancy/entities.js';

// Notificaciones al celular aunque EVE esté cerrada o el celular bloqueado
// (Web Push con claves VAPID; ver docs/adr/0004). Solo para lo importante: un
// punto pide carros (al admin) y el admin le responde (al punto). Las claves
// van en Railway (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY y VAPID_SUBJECT); si
// faltan, no se manda nada y lo demás sigue igual (avisos con la app abierta).

export interface PushMessage {
  title: string;
  body: string;
  tag: string;
  // El ícono del aviso (sw.js usa el de siempre si no viene)
  icon?: string;
}

// El ícono sin letras de las campañas discretas (ver docs/adr/0011)
export const NEUTRAL_PUSH_ICON = '/neutral/icon-192.png';

const MAX_PER_USER = 10;

// A dónde se mandan los avisos (hallazgo n.º 25): solo a los servicios de avisos de los navegadores (Chrome y los que
// usan el de Google, Edge, Firefox, Safari). El servidor no llama a cualquier dirección que diga el equipo.
const PUSH_HOSTS = ['fcm.googleapis.com', 'android.googleapis.com', 'updates.push.services.mozilla.com'];
const PUSH_HOST_ENDINGS = ['.push.apple.com', '.notify.windows.com'];
export const PUSH_UNSUPPORTED = 'Este navegador no puede recibir los avisos de EVE. Usa Chrome, Edge, Firefox o Safari.';

// Escrita tal cual la deja el navegador: sin «\», «@», espacios ni otros caracteres raros, y sin nada que cambie al
// leerla. La librería que manda el aviso la lee a su manera: con esos caracteres, una dirección que aquí parecía de
// Google llevaba al servidor a otra dirección, también a una interna (hallazgo n.º 45).
const PLAIN_ENDPOINT = /^https:\/\/[a-z0-9.-]+\/[A-Za-z0-9._~!$&'()*+,;=:%\/?-]*$/;

export function isPushEndpoint(raw: unknown): boolean {
  if (typeof raw !== 'string' || raw.length >= 1000 || !PLAIN_ENDPOINT.test(raw)) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.href !== raw) return false;
  if (url.protocol !== 'https:' || url.port !== '' || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOSTS.includes(host) || PUSH_HOST_ENDINGS.some((end) => host.endsWith(end));
}

export interface PushOwner {
  userId: number;
  sessionId?: string | null;
  sessionVersion?: number;
  impersonatedBy?: string | null;
}

// A quién se le manda (hallazgo n.º 20): la cuenta sigue activa y en la misma versión de cuando activó los avisos
// (si cambió la clave, la suspendieron o la eliminaron, ya no), y la sesión con la que los activó sigue ahí sin
// cerrar (al «Salir» o con «Cerrar» desde otro equipo). Una sesión que solo se venció (8 horas) sigue recibiendo: es
// la misma persona en su equipo; al volver a entrar se vuelve a atar (ver pushState en las pantallas). Si la fila de
// la sesión ya no está (se limpian a los 30 días), tampoco: antes una cerrada volvía a recibir (hallazgo n.º 47).
// Las cuentas sin lista de sesiones (encargado de punto) no llevan sesión y no cambian.
const SESSION_STILL_THERE = `EXISTS (SELECT 1 FROM public.login_sessions ls WHERE ls.id::text = s."sessionId" AND ls."closedAt" IS NULL)`;

export const LIVE_SUBSCRIPTIONS = `SELECT s.* FROM push_subscriptions s
  JOIN users u ON u.id = s."userId"
  WHERE u."suspendedAt" IS NULL AND s."sessionVersion" = COALESCE(u."sessionVersion", 0)
    AND (s."sessionId" IS NULL OR ${SESSION_STILL_THERE})`;

export const STALE_SUBSCRIPTIONS = `DELETE FROM push_subscriptions s
  WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = s."userId" AND COALESCE(u."sessionVersion", 0) = s."sessionVersion")
     OR (s."sessionId" IS NOT NULL AND NOT ${SESSION_STILL_THERE})`;

export function pushKeys() {
  const publicKey = process.env.VAPID_PUBLIC_KEY ?? '';
  const privateKey = process.env.VAPID_PRIVATE_KEY ?? '';
  const subject = process.env.VAPID_SUBJECT ?? '';
  return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null;
}

@Injectable()
export class TransportPushService {
  private readonly logger = new Logger('TransportPush');

  constructor(
    @InjectRepository(PushSubscription) private readonly subs: Repository<PushSubscription>,
    @Optional() private readonly tenancy?: TenancyService,
  ) {}

  publicKey() {
    const keys = pushKeys();
    return { enabled: !!keys, publicKey: keys?.publicKey ?? null };
  }

  // Quién activa los avisos en este equipo: la cuenta y su sesión (ver PushSubscription.sessionId)
  async subscribe(who: PushOwner, input: unknown) {
    if (who.impersonatedBy) throw new BadRequestException('Dando soporte no se activan los avisos en este equipo');
    const obj = (input && typeof input === 'object' ? input : {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
    const endpoint = typeof obj.endpoint === 'string' && obj.endpoint.startsWith('https://') && obj.endpoint.length < 1000 ? obj.endpoint : '';
    const p256dh = typeof obj.keys?.p256dh === 'string' ? obj.keys.p256dh : '';
    const auth = typeof obj.keys?.auth === 'string' ? obj.keys.auth : '';
    if (!endpoint || !p256dh || !auth) throw new BadRequestException('Este celular no dio permiso para avisos');
    if (!isPushEndpoint(endpoint)) throw new BadRequestException(PUSH_UNSUPPORTED);
    const { userId } = who;
    await this.subs.delete({ endpoint });
    await this.subs.save(
      this.subs.create({ userId, endpoint, p256dh, auth, sessionId: who.sessionId ?? null, sessionVersion: who.sessionVersion ?? 0 }),
    );
    // Ese navegador ya no recibe los de otra campaña: en un navegador compartido, los avisos son de quien los activó
    // último (antes seguían llegando los de la cuenta de antes; hallazgo n.º 46)
    await this.forgetInOtherCampaigns(endpoint);
    // Cada usuario guarda hasta 10 navegadores: los más viejos salen
    const extra: Array<{ id: number }> = await this.subs.query(`SELECT id FROM push_subscriptions WHERE "userId" = $1 ORDER BY "createdAt" DESC OFFSET ${MAX_PER_USER}`, [userId]);
    if (extra.length) await this.subs.delete(extra.map((e) => e.id));
    return { saved: true };
  }

  private async forgetInOtherCampaigns(endpoint: string) {
    const current = this.tenancy?.currentCampaignId?.();
    for (const campaign of this.tenancy?.listCampaigns?.() ?? []) {
      if (campaign.id === current) continue;
      await this.subs
        .query(`DELETE FROM "${schemaFor(campaign.id)}".push_subscriptions WHERE endpoint = $1`, [endpoint])
        .catch((err: unknown) => this.logger.warn(`No se pudo soltar un navegador de otra campaña: ${String(err)}`));
    }
  }

  async unsubscribe(userId: number, endpoint: unknown) {
    if (typeof endpoint === 'string') await this.subs.delete({ userId, endpoint });
    return { removed: true };
  }

  // Con el modo discreto de toda la app prendido, el ícono que escogió el Super Admin (si se sabe la dirección del
  // servidor; si no, el de siempre, sin letras). Para el punto (gente de fuera) y también para el Admin (n.º 21):
  // sin esto el aviso del Admin salía con el ícono de EVE en la pantalla bloqueada.
  private withLook(message: PushMessage): PushMessage {
    const look = this.tenancy?.look?.();
    if (look?.discreet !== true) return message;
    const own = look.icon && look.iconBase ? `${look.iconBase}/look/icon/192.png?v=${look.icon.v}` : null;
    return { ...message, icon: own ?? NEUTRAL_PUSH_ICON };
  }

  notifyAdmins(message: PushMessage) {
    return this.send(`${LIVE_SUBSCRIPTIONS} AND u.role = 'admin'`, [], this.withLook(message));
  }

  notifyPoint(pointId: number, message: PushMessage) {
    return this.send(`${LIVE_SUBSCRIPTIONS} AND u."transportPointId" = $1`, [pointId], this.withLook(message));
  }

  private async send(sql: string, params: unknown[], message: PushMessage) {
    const keys = pushKeys();
    if (!keys) return;
    try {
      // Las de equipos que ya no deben recibir se borran (el endpoint de un celular es un dato que no hace falta guardar)
      await this.subs.query(STALE_SUBSCRIPTIONS);
      const rows: PushSubscription[] = await this.subs.query(sql, params);
      // Las que se guardaron antes de revisar a dónde van (hallazgo n.º 25): se borran sin mandarles nada
      const foreign = rows.filter((s) => !isPushEndpoint(s.endpoint));
      if (foreign.length) await this.subs.delete(foreign.map((s) => s.id));
      const payload = JSON.stringify({ ...message, url: '/' });
      await Promise.all(
        rows.filter((s) => isPushEndpoint(s.endpoint)).map((s) =>
          webpush
            .sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
              vapidDetails: { subject: keys.subject, publicKey: keys.publicKey, privateKey: keys.privateKey },
              TTL: 3600,
              urgency: 'high',
            })
            .catch(async (e: { statusCode?: number }) => {
              // El navegador ya no recibe (lo desinstalaron o quitaron el permiso)
              if (e?.statusCode === 404 || e?.statusCode === 410) await this.subs.delete({ id: s.id });
            }),
        ),
      );
    } catch (e) {
      // Un aviso que no sale nunca tumba lo que se estaba guardando
      this.logger.warn(`No se pudo mandar el aviso: ${(e as Error).message}`);
    }
  }
}
