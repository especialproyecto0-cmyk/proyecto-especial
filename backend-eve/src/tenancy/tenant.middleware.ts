import type { Request, Response, NextFunction } from 'express';
import { JwtService } from '@nestjs/jwt';
import { jwtSecret } from '../auth/jwt-secret.js';
import { describeDevice } from '../auth/session-device.js';
import { TenancyService } from './tenancy.service.js';
import { isRouteAllowedForCampaign } from './campaign-features.js';
import { CLIENT_MODE_DENIED, clientMode, ownerOnlyInClientMode } from './client-mode.js';
import type { Campaign } from './campaign.entity.js';

// Cada petición con token corre "dentro" de su campaña (ver TenancyService.run):
// el token dice cuál es (cid). Los tokens de antes de las campañas no traen
// cid → son de la campaña de siempre (la primera). El token se verifica aquí
// solo para saber la campaña; quién es y qué puede hacer lo sigue decidiendo
// el guard de siempre (JwtAuthGuard + RolesGuard).
// Sin token (ej. el login) o con un token del Super Admin, no hay campaña
// activa: esas rutas no tocan datos de ninguna campaña directamente.
export function tenantMiddleware(tenancy: TenancyService) {
  const jwt = new JwtService({ secret: jwtSecret() });
  return (req: Request, res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return next();

    let payload: { role?: string; cid?: number; username?: string; imp?: string } | null = null;
    try {
      payload = jwt.verify(token);
    } catch {
      return next(); // token inválido o vencido: el guard responde 401
    }
    if (!payload || payload.role === 'superadmin') return next();

    const campaignId = Number(payload.cid ?? tenancy.defaultCampaignId());
    // imp: el Super Admin dando soporte (para anotar quién fue, ver movements.service.ts)
    const user =
      payload.username && payload.role
        ? {
            username: payload.username,
            role: payload.role,
            ...(payload.imp ? { impersonatedBy: payload.imp } : {}),
            // Desde qué equipo (para el historial de lo delicado, ver sensitive-log): sin la IP
            device: describeDevice(req.headers['user-agent']),
          }
        : undefined;
    const enter = (campaign: Campaign | undefined) => {
      if (!campaign) {
        res.status(401).json({ message: 'Tu campaña ya no existe. Vuelve a iniciar sesión.' });
        return;
      }
      if (!isRouteAllowedForCampaign(campaign.type, req.method, req.path)) {
        res.status(403).json({ message: 'Esta función no está incluida en tu campaña.' });
        return;
      }
      // Una instalación vendida: lo que es solo del dueño (hallazgo n.º 90). El Super Admin dando soporte sí entra
      if (clientMode() && !payload.imp && ownerOnlyInClientMode(req.method, req.path, payload.role)) {
        res.status(403).json({ message: CLIENT_MODE_DENIED });
        return;
      }
      // Mientras el Super Admin la restaura (tanda A4, hallazgo n.º 177)
      if (tenancy.isRestoring(campaignId)) {
        res.status(503).json({ message: 'La campaña se está restaurando. Vuelve a intentar en unos minutos.' });
        return;
      }
      tenancy.run(campaignId, () => next(), user).catch(next);
    };
    // Si este servidor no la conoce (ej. se creó hace un momento en otro), se
    // repasa la lista antes de decir que no existe
    const known = tenancy.findCampaign(campaignId);
    if (known) enter(known);
    else tenancy.findCampaignFresh(campaignId).then(enter, next);
  };
}
