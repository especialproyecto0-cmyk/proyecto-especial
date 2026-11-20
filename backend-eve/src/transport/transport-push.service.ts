import { BadRequestException, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import webpush from 'web-push';
import { PushSubscription } from './transport.entities.js';
import { TenancyService } from '../tenancy/tenancy.service.js';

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

  async subscribe(userId: number, input: unknown) {
    const obj = (input && typeof input === 'object' ? input : {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
    const endpoint = typeof obj.endpoint === 'string' && obj.endpoint.startsWith('https://') && obj.endpoint.length < 1000 ? obj.endpoint : '';
    const p256dh = typeof obj.keys?.p256dh === 'string' ? obj.keys.p256dh : '';
    const auth = typeof obj.keys?.auth === 'string' ? obj.keys.auth : '';
    if (!endpoint || !p256dh || !auth) throw new BadRequestException('Este celular no dio permiso para avisos');
    await this.subs.delete({ endpoint });
    await this.subs.save(this.subs.create({ userId, endpoint, p256dh, auth }));
    // Cada usuario guarda hasta 10 navegadores: los más viejos salen
    const extra: Array<{ id: number }> = await this.subs.query(`SELECT id FROM push_subscriptions WHERE "userId" = $1 ORDER BY "createdAt" DESC OFFSET ${MAX_PER_USER}`, [userId]);
    if (extra.length) await this.subs.delete(extra.map((e) => e.id));
    return { saved: true };
  }

  async unsubscribe(userId: number, endpoint: unknown) {
    if (typeof endpoint === 'string') await this.subs.delete({ userId, endpoint });
    return { removed: true };
  }

  notifyAdmins(message: PushMessage) {
    return this.send(`SELECT s.* FROM push_subscriptions s JOIN users u ON u.id = s."userId" WHERE u.role = 'admin' AND u."suspendedAt" IS NULL`, [], message);
  }

  // Al punto (gente de fuera): con el modo discreto de toda la app prendido, con su ícono (el que escogió
  // el Super Admin, si se sabe la dirección del servidor; si no, el de siempre, sin letras)
  notifyPoint(pointId: number, message: PushMessage) {
    const look = this.tenancy?.look?.();
    const own = look?.icon && look.iconBase ? `${look.iconBase}/look/icon/192.png?v=${look.icon.v}` : null;
    const withIcon = look?.discreet === true ? { ...message, icon: own ?? NEUTRAL_PUSH_ICON } : message;
    return this.send(`SELECT s.* FROM push_subscriptions s JOIN users u ON u.id = s."userId" WHERE u."transportPointId" = $1`, [pointId], withIcon);
  }

  private async send(sql: string, params: unknown[], message: PushMessage) {
    const keys = pushKeys();
    if (!keys) return;
    try {
      const rows: PushSubscription[] = await this.subs.query(sql, params);
      const payload = JSON.stringify({ ...message, url: '/' });
      await Promise.all(
        rows.map((s) =>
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
