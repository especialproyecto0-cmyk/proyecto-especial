import { describe, it, expect, vi } from 'vitest';
import {
  DEFAULT_CHOICE,
  DEFAULT_NEUTRAL_ROLES,
  NEUTRAL_ROLES,
  WORD_OPTIONS,
  WORDS_OFF,
  cleanChoice,
  cleanRoles,
  storedChoice,
  storedRoles,
  wordsForRole,
} from './neutral-words.js';
import {
  LOOK_OFF,
  cleanAppBackground,
  cleanAppColor,
  cleanDiscreetPhrase,
  lookAnswer,
  userLook,
  type PlatformLook,
} from './look.js';
import { PlatformService } from '../platform/platform.service.js';

// Punto 94 (docs/adr/0023): palabras neutras para la gente de calle, y la frase, el color y el fondo del modo discreto
const ON = { on: true, choice: DEFAULT_CHOICE, roles: DEFAULT_NEUTRAL_ROLES };

describe('las palabras neutras', () => {
  it('de entrada: las recomendadas, para la gente de calle sin el Revisor, y apagadas', () => {
    expect(DEFAULT_CHOICE).toEqual({
      campaign: 'programa',
      coordinator: 'gestor',
      leader: 'promotor',
      affiliate: 'contacto',
      pedagogo: 'visitador',
      votingPlace: 'sede',
      table: 'grupo',
      votes: 'contactos',
      electionDay: 'día de la jornada',
    });
    expect(DEFAULT_NEUTRAL_ROLES).toEqual([
      'coordinator',
      'ayudante',
      'leader',
      'digitador',
      'llamador',
      'pedagogo',
      'pedagogo_afiliados',
      'encargado_punto',
    ]);
    expect(WORDS_OFF.on).toBe(false);
    // «gestor» nunca entre las del líder, para que no choque con el coordinador
    expect(WORD_OPTIONS.leader).not.toContain('gestor');
  });

  it('lo guardado se completa y lo que no es de las listas queda con la recomendada', () => {
    expect(storedChoice(null)).toEqual(DEFAULT_CHOICE);
    expect(
      storedChoice({ leader: 'enlace', coordinator: 'cacique', otra: 'x' }),
    ).toEqual({ ...DEFAULT_CHOICE, leader: 'enlace' });
    expect(storedRoles(null)).toEqual(DEFAULT_NEUTRAL_ROLES);
    expect(storedRoles(['leader', 'admin', 'coordinator'])).toEqual([
      'coordinator',
      'leader',
    ]);
  });

  it('el Super Admin escoge de las listas, y dos roles no quedan con la misma palabra', () => {
    expect(
      cleanChoice(
        { leader: 'referente', coordinator: 'jefe de zona' },
        DEFAULT_CHOICE,
      ),
    ).toEqual({
      ...DEFAULT_CHOICE,
      leader: 'referente',
      coordinator: 'jefe de zona',
    });
    expect(() => cleanChoice({ leader: 'jefe' }, DEFAULT_CHOICE)).toThrow(
      'de su lista',
    );
    expect(() => cleanChoice({ leader: 'gestor' }, DEFAULT_CHOICE)).toThrow(
      'de su lista',
    );
    expect(() => cleanChoice({ alcalde: 'x' }, DEFAULT_CHOICE)).toThrow(
      'no se puede cambiar',
    );
    expect(() => cleanChoice('promotor', DEFAULT_CHOICE)).toThrow(
      'Faltan las palabras',
    );
    // Si algún día dos listas comparten una palabra, no se deja guardar la misma para dos roles
    const shared = { ...DEFAULT_CHOICE, leader: 'gestor' };
    expect(() => cleanChoice({ coordinator: 'gestor' }, shared)).toThrow(
      'misma palabra',
    );
  });

  it('solo se pueden marcar los roles de calle y el Revisor; el Admin, el Supervisor y el Visor nunca', () => {
    expect(cleanRoles(['leader', 'reviewer', 'leader', 'coordinator'])).toEqual(
      ['coordinator', 'leader', 'reviewer'],
    );
    expect(cleanRoles([])).toEqual([]);
    for (const role of [
      'admin',
      'supervisor',
      'viewer',
      'superadmin',
      'visor_aux',
    ])
      expect(() => cleanRoles([role])).toThrow('no puede ver');
    expect(() => cleanRoles('leader')).toThrow('Faltan los roles');
    expect(NEUTRAL_ROLES).not.toContain('admin');
  });

  it('las recibe quien tiene su rol marcado y el interruptor prendido', () => {
    expect(wordsForRole(ON, 'leader')).toEqual(DEFAULT_CHOICE);
    expect(wordsForRole(ON, 'reviewer')).toBeNull();
    expect(
      wordsForRole(
        { ...ON, roles: [...DEFAULT_NEUTRAL_ROLES, 'reviewer'] },
        'reviewer',
      ),
    ).toEqual(DEFAULT_CHOICE);
    expect(wordsForRole({ ...ON, on: false }, 'leader')).toBeNull();
    // Aunque alguien guardara el Admin en la base, no se le mandan
    for (const role of ['admin', 'supervisor', 'viewer', 'superadmin'])
      expect(wordsForRole({ ...ON, roles: [role] }, role)).toBeNull();
    expect(
      userLook(
        {
          ...LOOK_OFF,
          words: { ...ON, roles: storedRoles(['admin', 'leader']) },
        },
        'admin',
      ).neutralWords,
    ).toBeNull();
    expect(wordsForRole(ON, undefined)).toBeNull();
  });

  it('van aparte del modo discreto: con este apagado, igual las recibe', () => {
    const look = userLook({ ...LOOK_OFF, words: ON }, 'coordinator');
    expect(look).toMatchObject({
      discreet: false,
      neutralWords: { coordinator: 'gestor' },
      neutralWordsOn: true,
    });
    expect(userLook({ ...LOOK_OFF, words: ON }, 'admin')).toMatchObject({
      neutralWords: null,
      neutralWordsOn: true,
    });
  });
});

describe('la frase, el color y el fondo del modo discreto', () => {
  it('la frase: opcional, corta, sin EVE ni nada de la campaña', () => {
    expect(cleanDiscreetPhrase('  Registro   de visitas ')).toBe(
      'Registro de visitas',
    );
    expect(cleanDiscreetPhrase('')).toBeNull();
    expect(cleanDiscreetPhrase(null)).toBeNull();
    expect(() => cleanDiscreetPhrase('x'.repeat(41))).toThrow('hasta 40');
    expect(() => cleanDiscreetPhrase('Hola <b>')).toThrow('solo puede tener');
    expect(() => cleanDiscreetPhrase('Con EVE')).toThrow('EVE');
    for (const bad of [
      'Mis líderes',
      'Coordinadores',
      'La campaña',
      'Afiliados',
      'Tu voto',
      'Elecciones 2027',
      'Mesa 3',
    ])
      expect(() => cleanDiscreetPhrase(bad)).toThrow('nada de la campaña');
  });

  it('el color y el fondo, de las listas; el de siempre queda vacío', () => {
    expect(cleanAppColor('verde')).toBe('verde');
    expect(cleanAppColor('azul')).toBeNull();
    expect(cleanAppColor(null)).toBeNull();
    expect(() => cleanAppColor('#ff0000')).toThrow('de la lista');
    expect(cleanAppBackground('crema')).toBe('crema');
    expect(cleanAppBackground('gris')).toBeNull();
    expect(() => cleanAppBackground('negro')).toThrow('de la lista');
  });

  it('solo con el modo prendido llegan a la entrada y a la app; «sin nada» no lleva frase', () => {
    const dressed: PlatformLook = {
      ...LOOK_OFF,
      phrase: 'Registro de visitas',
      color: 'verde',
      background: 'crema',
    };
    expect(lookAnswer('x.com', dressed)).toMatchObject({
      phrase: null,
      color: null,
      background: null,
    });
    expect(userLook(dressed, 'leader')).toMatchObject({
      discreetPhrase: null,
      discreetColor: null,
      discreetBackground: null,
    });
    const on = { ...dressed, discreet: true };
    expect(lookAnswer('x.com', on)).toMatchObject({
      phrase: 'Registro de visitas',
      color: 'verde',
      background: 'crema',
    });
    expect(userLook(on, 'admin')).toMatchObject({
      discreetPhrase: 'Registro de visitas',
      discreetColor: 'verde',
      discreetBackground: 'crema',
    });
    expect(lookAnswer('x.com', { ...on, bare: true })).toMatchObject({
      phrase: null,
      color: 'verde',
      background: 'crema',
    });
  });
});

describe('PlatformService: el Super Admin maneja las palabras, la frase, el color y el fondo', () => {
  function build() {
    let look: PlatformLook = { ...LOOK_OFF };
    const tenancy = {
      look: () => look,
      setDiscreet: vi
        .fn()
        .mockImplementation((patch: Partial<PlatformLook>) =>
          Promise.resolve((look = { ...look, ...patch })),
        ),
      setNeutralWords: vi
        .fn()
        .mockImplementation((words: PlatformLook['words']) =>
          Promise.resolve((look = { ...look, words })),
        ),
    };
    const service = new PlatformService(
      tenancy as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    return { service, tenancy };
  }

  it('prender las palabras, cambiarlas y escoger los roles', async () => {
    const { service, tenancy } = build();
    expect(service.neutralWords()).toMatchObject({
      on: false,
      words: DEFAULT_CHOICE,
      roles: DEFAULT_NEUTRAL_ROLES,
      options: WORD_OPTIONS,
    });
    expect(await service.setNeutralWords({ on: true })).toMatchObject({
      on: true,
    });
    const after = await service.setNeutralWords({
      words: { leader: 'enlace' },
      roles: ['leader', 'reviewer'],
    });
    expect(after).toMatchObject({
      on: true,
      words: { ...DEFAULT_CHOICE, leader: 'enlace' },
      roles: ['leader', 'reviewer'],
    });
    await expect(service.setNeutralWords({ on: 'sí' })).rejects.toThrow(
      'prenden o se apagan',
    );
    await expect(service.setNeutralWords({ roles: ['admin'] })).rejects.toThrow(
      'no puede ver',
    );
    expect(tenancy.setNeutralWords).toHaveBeenCalledTimes(2);
  });

  it('la frase, el color y el fondo, limpios', async () => {
    const { service } = build();
    expect(
      await service.setDiscreetMode({
        phrase: ' Registro de visitas ',
        color: 'vino',
        background: 'lila',
      }),
    ).toMatchObject({
      phrase: 'Registro de visitas',
      color: 'vino',
      background: 'lila',
    });
    expect(
      await service.setDiscreetMode({
        phrase: '',
        color: 'azul',
        background: 'gris',
      }),
    ).toMatchObject({ phrase: null, color: 'azul', background: 'gris' });
    await expect(service.setDiscreetMode({ color: 'rojo' })).rejects.toThrow(
      'de la lista',
    );
  });
});
