import { AdminTwoFactor } from '../auth/admin-two-factor.entities.js';
import { getMetadataArgsStorage } from 'typeorm';
import { Campaign } from './campaign.entity.js';
import { PlatformSetting } from './platform-setting.entity.js';
import { PlatformIcon } from './platform-icon.entity.js';
import { GoogleCampaignSetting, GoogleCampaignUsage, GoogleRun, GoogleSettings, GoogleUsage } from '../google-maps/google-maps.entities.js';
import { PlatformAdmin } from './platform-admin.entity.js';
import { CensusRecord } from '../census/census-record.entity.js';
import { CensusExtraRecord } from '../census/census-extra-record.entity.js';
import { VotingPlace } from '../voting-places/voting-place.entity.js';
import { Person } from '../people/person.entity.js';
import { Group } from '../groups/group.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { AffiliateClaimAttempt } from '../affiliates/affiliate-claim-attempt.entity.js';
import { AffiliatePhotoReview } from '../affiliates/affiliate-photo-review.entity.js';
import { User } from '../users/user.entity.js';
import { RemovedAccount } from '../users/removed-account.entity.js';
import { SystemSetting } from '../system/system-setting.entity.js';
import { CallLog } from '../calls/call-log.entity.js';
import { CallAssignment } from '../calls/call-assignment.entity.js';
import { PedagogyNote } from '../pedagogy/pedagogy-note.entity.js';
import { PedagogyAssignment } from '../pedagogy/pedagogy-assignment.entity.js';
import { PedagogyLeaderAssignment } from '../pedagogy/pedagogy-leader-assignment.entity.js';
import { AffiliatePedagogyRound } from '../affiliate-pedagogy/affiliate-pedagogy-round.entity.js';
import { AffiliatePedagogyAssignment } from '../affiliate-pedagogy/affiliate-pedagogy-assignment.entity.js';
import { AffiliatePedagogyPhoto } from '../affiliate-pedagogy/affiliate-pedagogy-photo.entity.js';
import { AffiliatePedagogyFlag } from '../affiliate-pedagogy/affiliate-pedagogy-flag.entity.js';
import { ReportFormat } from '../report-formats/report-format.entity.js';
import { DigitizerRequest } from '../digitizers/digitizer-request.entity.js';
import { Neighborhood } from '../neighborhoods/neighborhood.entity.js';
import { AddedMunicipality } from '../cities/added-municipality.entity.js';
import { DigitizerAssignment } from '../digitizers/digitizer-assignment.entity.js';
import { DigitizerSheet } from '../digitizers/digitizer-sheet.entity.js';
import { DigitizerDraft } from '../digitizers/digitizer-draft.entity.js';
import { DigitizerAlert } from '../digitizers/digitizer-alert.entity.js';
import { CoordinatorActivity } from '../digitizers/coordinator-activity.entity.js';
import { CoordinatorDigitPeriod } from '../digitizers/coordinator-digit-period.entity.js';
import { DigitizerPeriod } from '../digitizers/digitizer-period.entity.js';
import { RequiredFieldOverride } from '../digitizers/required-field-override.entity.js';
import { LoginDay } from '../users/login-day.entity.js';
import { BackupDownload } from '../backups/backup-download.entity.js';
import { PlatformJob } from '../jobs/platform-job.entity.js';
import { LoginAttempt } from '../auth/login-attempt.entity.js';
import { LoginSession } from '../auth/login-session.entity.js';
import { CampaignDataVersion } from './data-version.entity.js';
import {
  CampaignVerifyAssignment,
  CampaignVerifyHold,
  CampaignVerifySetup,
  CampaignVerifyTeamMember,
} from '../campaign-verify/verify-setup.entity.js';
import { VerifyRecord } from '../campaign-verify/verify-record.entity.js';
import { CampaignVerifyActivity } from '../campaign-verify/verify-activity.entity.js';
import { Meeting, MeetingAttendee, MeetingGuest, MeetingPhoto, NotebookContact, NotebookNote, NotebookNoteAccess } from '../notebook/notebook.entities.js';
import { AffiliateRemoval } from '../affiliates/affiliate-removal.entity.js';
import { VotingPlaceMark } from '../map/voting-place-mark.entity.js';
import { CampaignDayActivity, CampaignDayTotal, CampaignMovement, CampaignMovementStart } from '../movements/movement.entities.js';
import {
  TransportCarRequest,
  TransportCoordinatorCars,
  TransportDelivery,
  TransportPoint,
  TransportPointPlan,
  TransportSettings,
  TransportTrustedCar,
  TransportRecommender,
  PushSubscription,
} from '../transport/transport.entities.js';
import { SensitiveAlertSeen, SensitiveEntry } from '../sensitive-log/sensitive-log.entity.js';
import { Activity, ActivityDelivery, ActivityHandout } from '../activities/activity.entities.js';

// Compartido por TODAS las campañas (schema public): el registro de campañas,
// el Super Admin, los datos "de país" — censo, puestos de votación, la lista
// de barrios y las ciudades que agregó el Super Admin —, que son los mismos
// para todos, las descargas de respaldos, las corridas largas (censo,
// direcciones), los intentos de entrar y las sesiones abiertas (los usuarios
// son únicos entre todas las campañas).
export const GLOBAL_ENTITIES = [
  Campaign,
  PlatformAdmin,
  CensusRecord,
  CensusExtraRecord,
  VotingPlace,
  DigitizerRequest,
  Neighborhood,
  AddedMunicipality,
  BackupDownload,
  PlatformJob,
  LoginAttempt,
  LoginSession,
  CampaignDataVersion,
  CampaignVerifySetup,
  CampaignVerifyAssignment,
  CampaignVerifyTeamMember,
  CampaignVerifyHold,
  // Los puntos de transporte de la ciudad: los crea el Super Admin (ver docs/adr/0005)
  TransportPoint,
  // «Movimientos» de cada campaña (ver ADR 0010): en public para que queden aunque se borre TODO
  CampaignMovement,
  CampaignDayActivity,
  CampaignDayTotal,
  CampaignMovementStart,
  // Lo de toda la plataforma: el modo discreto, su dirección neutra y las imágenes de su ícono (ADR 0011 y 0015)
  PlatformSetting,
  PlatformIcon,
  // Google Maps con tope: lo usado del mes, cómo se gasta, por campaña y lo que se calculó (punto 44)
  GoogleUsage,
  GoogleCampaignUsage,
  GoogleSettings,
  GoogleCampaignSetting,
  GoogleRun,
  // El historial de lo delicado de cada campaña (punto 11, ADR 0012): en public, como Movimientos
  SensitiveEntry,
  SensitiveAlertSeen,
];

// De cada campaña (schema campaign_<id>): todo lo demás. Una entidad nueva
// que guarde datos de una campaña TIENE que ir aquí (si no, quedaría en public
// y la verían todas).
export const TENANT_ENTITIES = [
  AdminTwoFactor,
  Person,
  Group,
  Coordinator,
  Leader,
  Affiliate,
  AffiliateClaimAttempt,
  AffiliatePhotoReview,
  User,
  // Las cuentas de staff eliminadas, para recuperarlas (punto 49, ADR 0013)
  RemovedAccount,
  SystemSetting,
  CallLog,
  CallAssignment,
  PedagogyNote,
  PedagogyAssignment,
  PedagogyLeaderAssignment,
  AffiliatePedagogyRound,
  AffiliatePedagogyAssignment,
  AffiliatePedagogyPhoto,
  AffiliatePedagogyFlag,
  ReportFormat,
  DigitizerAssignment,
  DigitizerSheet,
  DigitizerDraft,
  DigitizerAlert,
  CoordinatorActivity,
  CoordinatorDigitPeriod,
  DigitizerPeriod,
  RequiredFieldOverride,
  LoginDay,
  VerifyRecord,
  CampaignVerifyActivity,
  // «Mi libreta» del Visor (privada de cada usuario)
  NotebookNote,
  Meeting,
  MeetingAttendee,
  MeetingGuest,
  MeetingPhoto,
  NotebookNoteAccess,
  NotebookContact,
  // El rastro de los afiliados eliminados a propósito (ver ADR 0008)
  AffiliateRemoval,
  // «Cubierto» y la nota de cada puesto en el Mapa de planeación (punto 55)
  VotingPlaceMark,
  // Transporte del día de elecciones (ver docs/adr/0002)
  TransportSettings,
  TransportPointPlan,
  TransportCoordinatorCars,
  TransportTrustedCar,
  TransportRecommender,
  TransportDelivery,
  TransportCarRequest,
  // A quién avisar al celular (Web Push; ver docs/adr/0004)
  PushSubscription,
  // «Actividades» con los líderes: la actividad y cada entrega con su foto (punto 64, ADR 0016),
  // y el reparto de las de coordinadores (punto 87)
  Activity,
  ActivityDelivery,
  ActivityHandout,
];

export const ALL_ENTITIES = [...GLOBAL_ENTITIES, ...TENANT_ENTITIES];

const globalSet = new Set<unknown>(GLOBAL_ENTITIES);
export const isGlobalEntity = (entity: unknown) => globalSet.has(entity);

// Nombres de las tablas de cada campaña (ej. 'affiliates'), según las entidades.
export function tenantTableNames(): string[] {
  const tenant = new Set<unknown>(TENANT_ENTITIES);
  return getMetadataArgsStorage()
    .tables.filter((t) => tenant.has(t.target))
    .map((t) => t.name as string);
}

// Nombre del schema de una campaña. Solo dígitos en el id → seguro para
// escribirlo dentro de una consulta (los schemas no aceptan parámetros $1).
export function schemaFor(campaignId: number): string {
  if (!Number.isInteger(campaignId) || campaignId <= 0) throw new Error(`Campaña inválida: ${campaignId}`);
  return `campaign_${campaignId}`;
}
