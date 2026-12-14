import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

// Lo que es de toda la plataforma y no de una campaña: una sola fila (id = 1),
// en public. Hoy, el modo discreto de toda la app (ver docs/adr/0015) y su
// dirección neutra (docs/adr/0011): los mensajes que se reparten la llevan.
@Entity({ name: 'platform_settings', schema: 'public' })
export class PlatformSetting {
  @PrimaryColumn({ type: 'int' })
  id: number;

  // Sin https:// ni barra, en minúsculas (ver cleanNeutralHost). null = todavía no hay.
  @Column({ type: 'varchar', nullable: true })
  neutralHost: string | null;

  // Modo discreto en toda la app: prendido, nadie (menos el Super Admin en su panel) ve el nombre
  // EVE. null = todavía no se pasó lo de las campañas discretas de antes (ver TenancyService).
  @Column({ type: 'boolean', nullable: true })
  discreet: boolean | null;

  // El nombre que ve la gente en vez de EVE. null = «Registro».
  @Column({ type: 'varchar', nullable: true })
  discreetName: string | null;

  // «Nada: solo el formulario para entrar» (punto 63): sin nombre ni ícono en la entrada, la pestaña y el menú
  @Column({ type: 'boolean', default: false })
  discreetBare: boolean;

  // El ícono que ve la gente (punto 63): uno de la galería o «propio» (lo subió el Super Admin), con su
  // color. Las imágenes van en platform_icons. null = el de siempre (las rayas, en public/neutral).
  @Column({ type: 'varchar', nullable: true })
  discreetIconId: string | null;

  @Column({ type: 'varchar', nullable: true })
  discreetIconColor: string | null;

  // Sube con cada ícono nuevo: va en las direcciones de las imágenes para que nadie se quede con el viejo
  @Column({ type: 'int', nullable: true })
  discreetIconVersion: number | null;

  // La dirección pública del servidor cuando se guardó el ícono: el aviso al celular necesita la imagen completa
  @Column({ type: 'varchar', nullable: true })
  discreetIconBase: string | null;

  // Con el modo discreto (punto 94, docs/adr/0023): la frase debajo del nombre en la entrada, y el color y el
  // fondo de la app (de una lista, ver look.ts). null = ninguna frase, el azul y el gris de siempre.
  @Column({ type: 'varchar', nullable: true })
  discreetPhrase: string | null;

  @Column({ type: 'varchar', nullable: true })
  discreetColor: string | null;

  @Column({ type: 'varchar', nullable: true })
  discreetBackground: string | null;

  // Palabras neutras para la gente de calle (punto 94): su propio interruptor, aparte del modo discreto, las
  // palabras escogidas ({ leader: 'promotor', … }) y a qué roles les aplica (null = los de entrada). Ver
  // neutral-words.ts.
  @Column({ type: 'boolean', default: false })
  neutralWords: boolean;

  @Column({ type: 'jsonb', nullable: true })
  neutralWordsChoice: Record<string, string> | null;

  @Column({ type: 'jsonb', nullable: true })
  neutralWordsRoles: string[] | null;

  @UpdateDateColumn()
  updatedAt: Date;
}
