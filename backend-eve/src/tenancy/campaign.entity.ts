import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from 'typeorm';

// Tipo de campaña: decide qué módulos tiene (ver Fase 2). 'concejal' = todo,
// como EVE de siempre; 'edil' = solo cargar datos y ver lo relacionado con el
// censo (sin fotos, credenciales, pedagogía, llamadas ni transporte).
export type CampaignType = 'concejal' | 'edil';
export const CAMPAIGN_TYPES: CampaignType[] = ['concejal', 'edil'];

// Código de seguridad que se pide para los borrados de Configuración y para
// restablecer la contraseña de un Admin. Era uno solo para todo EVE; ahora
// cada campaña tiene el suyo (lo pone el Super Admin). Desde el hallazgo n.º 74
// ya no vale para ninguna campaña (la que no tenga el suyo recibe uno al azar al
// arrancar): solo queda para las pruebas que arman un servicio sin campañas.
export const LEGACY_SECURITY_CODE = '189220';
export const SECURITY_CODE_PATTERN = /^[A-Za-z0-9]{4,12}$/;

// Una campaña es un "universo" aparte: sus coordinadores, líderes, afiliados,
// usuarios y configuración viven en su propio espacio de la base de datos
// (un schema de Postgres: campaign_<id>, ver tenancy.service.ts), así una
// campaña nunca ve los datos de otra. Lo que sí se comparte entre todas
// (censo, puestos de votación) vive en el schema public, junto a esta tabla.
@Entity({ name: 'campaigns', schema: 'public' })
export class Campaign {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  name: string;

  @Column({ type: 'text', default: 'concejal' })
  type: CampaignType;

  // Suspendida = nadie de esa campaña puede entrar (ver Fase 3).
  @Column({ default: true })
  active: boolean;

  // null = sin código propio: no vale ninguno (hallazgo n.º 74; al arrancar se le pone uno). Se guarda tal cual, sin
  // cifrar, para que el Super Admin lo pueda ver: no es la contraseña para
  // entrar, solo la segunda traba de los borrados.
  @Column({ type: 'varchar', nullable: true })
  securityCode: string | null;

  // Cuántos Digitadores puede tener (lo aprueba el Super Admin, ver
  // DigitizersService). 0 = ninguno: el Admin los pide desde Cargas.
  @Column({ type: 'int', default: 0 })
  digitizerQuota: number;

  // Si el Admin puede solicitar usuarios de digitación (lo apaga el Super
  // Admin): apagado, no ve la invitación de Cargas › Manual ni puede pedir.
  @Column({ default: true })
  digitizerRequestsEnabled: boolean;

  // Modo planilla (ver digitizer-sheets.service.ts): el Super Admin lo
  // habilita por campaña; con él, el Admin escoge si lo que digitan entra
  // directo a la base o queda en planillas que él revisa antes.
  @Column({ default: false })
  digitizerSheetsEnabled: boolean;

  // Lo que escogió el Admin: 'direct' o 'sheets'. Solo cuenta si está habilitado.
  @Column({ type: 'text', default: 'direct' })
  digitizerMode: string;

  // Columnas del Excel de las planillas, en orden (null = las de la carga masiva)
  @Column({ type: 'jsonb', nullable: true })
  digitizerExcelColumns: string[] | null;

  // Modo discreto de antes, por campaña (ADR 0011). Ya no se usa: el modo discreto es uno
  // solo para toda la app (ADR 0015, platform_settings). Se queda para pasar lo de antes la
  // primera vez (ver TenancyService.refreshLook); quitarla borraría ese dato al arrancar.
  @Column({ default: false })
  discreet: boolean;

  // El nombre que veía esa gente (también de antes). null = «Registro».
  @Column({ type: 'varchar', nullable: true })
  discreetName: string | null;

  // Verificación en dos pasos del Admin (docs/contexto.md, punto 48): la prende o la apaga el
  // Super Admin. Las campañas nuevas la traen prendida (PlatformService.createCampaign); las de
  // antes quedaron apagadas.
  @Column({ default: false })
  adminTwoFactor: boolean;

  // Si tiene el cruce con el censo (docs/contexto.md, punto 67; ADR 0018). El Super Admin se lo
  // quita (sus afiliados quedan sin puesto ni mesa y no puede volver a cruzar) o se lo devuelve
  // (se cruza de una vez). censusOffAt: desde cuándo está sin censo.
  @Column({ default: true })
  censusEnabled: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  censusOffAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;
}
