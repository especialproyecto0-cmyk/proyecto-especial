import { describe, expect, it, vi } from 'vitest';
import {
  cleanOwnFieldsChange,
  cleanRequiredFieldsChange,
  effectiveFields,
  NO_REQUIRED_FIELDS,
  ownFieldsText,
  readOwnFields,
  readRequiredFields,
  requiredFieldsText,
} from './required-fields.rules.js';
import { DigitizersService } from './digitizers.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { SystemSetting } from '../system/system-setting.entity.js';
import {
  REQUIRED_FIELDS,
  REQUIRED_FIELDS_OWN,
} from '../sensitive-log/sensitive-specs.js';

// «Campos obligatorios al digitar afiliados» (punto 86 de docs/contexto.md)
describe('Campos obligatorios: las reglas', () => {
  it('lo guardado se lee con las tres listas, sin desconocidos y en el orden del formulario', () => {
    expect(readRequiredFields(null)).toEqual(NO_REQUIRED_FIELDS);
    expect(
      readRequiredFields({ coordinator: ['phone', 'neighborhood'] }),
    ).toEqual({
      coordinator: ['neighborhood', 'phone'],
      leader: ['neighborhood', 'phone'],
      digitizer: [],
    });
    expect(
      readRequiredFields({
        coordinator: ['phone', 'otro'],
        digitizer: 'phone',
      }),
    ).toEqual(NO_REQUIRED_FIELDS);
  });

  it('los líderes que digitan siguen a los coordinadores hasta que se toque su columna (punto 92)', () => {
    expect(
      readRequiredFields({ coordinator: ['phone'], digitizer: [] }).leader,
    ).toEqual(['phone']);
    expect(
      readRequiredFields({ coordinator: ['phone'], leader: [], digitizer: [] })
        .leader,
    ).toEqual([]);
    expect(
      readRequiredFields({
        coordinator: ['phone'],
        leader: ['address'],
        digitizer: [],
      }).leader,
    ).toEqual(['address']);
  });

  it('un cambio trae la lista completa de un grupo y deja los otros como estaban', () => {
    const now = {
      coordinator: ['phone' as const],
      leader: ['phone' as const],
      digitizer: ['address' as const],
    };
    expect(
      cleanRequiredFieldsChange(
        { digitizer: ['phone', 'phone', 'photo'] },
        now,
      ),
    ).toEqual({
      coordinator: ['phone'],
      leader: ['phone'],
      digitizer: ['phone', 'photo'],
    });
    expect(cleanRequiredFieldsChange({ coordinator: [] }, now)).toEqual({
      coordinator: [],
      leader: ['phone'],
      digitizer: ['address'],
    });
    expect(cleanRequiredFieldsChange({ leader: ['photo'] }, now)).toEqual({
      coordinator: ['phone'],
      leader: ['photo'],
      digitizer: ['address'],
    });
  });

  it('no acepta campos que no se pueden pedir ni un cambio vacío', () => {
    expect(
      cleanRequiredFieldsChange(
        { coordinator: ['cedula'] },
        NO_REQUIRED_FIELDS,
      ),
    ).toEqual({ error: 'Esos campos no se pueden pedir' });
    expect(
      cleanRequiredFieldsChange({ coordinator: 'phone' }, NO_REQUIRED_FIELDS),
    ).toEqual({ error: 'Esos campos no se pueden pedir' });
    expect(cleanRequiredFieldsChange({}, NO_REQUIRED_FIELDS)).toEqual({
      error: 'Falta decir qué campos se piden',
    });
    expect(cleanRequiredFieldsChange(null, NO_REQUIRED_FIELDS)).toEqual({
      error: 'Falta decir qué campos se piden',
    });
  });

  it('el texto se lee como se dice', () => {
    expect(requiredFieldsText([])).toBe('ninguno');
    expect(requiredFieldsText(['phone'])).toBe('celular');
    expect(requiredFieldsText(['neighborhood', 'phone'])).toBe(
      'barrio y celular',
    );
    expect(requiredFieldsText(['address', 'neighborhood', 'photo'])).toBe(
      'dirección, barrio y foto del afiliado',
    );
  });
});

function service(setting: Partial<SystemSetting> | null) {
  const settings = mockRepository<SystemSetting>();
  vi.mocked(settings.findOneBy).mockResolvedValue(setting as SystemSetting);
  vi.mocked(settings.create).mockImplementation((v) => v as SystemSetting);
  vi.mocked(settings.save).mockImplementation(async (v) => v as SystemSetting);
  const r = {} as any;
  const s = new DigitizersService(
    r,
    r,
    r,
    r,
    r,
    r,
    r,
    r,
    r,
    r,
    r,
    r,
    r,
    r,
    r,
    r,
    r,
    r,
    settings,
  );
  return { s, settings };
}

describe('Campos obligatorios: guardar y leer', () => {
  it('sin nada guardado no se pide nada', async () => {
    expect(await service(null).s.requiredFields()).toEqual(NO_REQUIRED_FIELDS);
  });

  it('guarda el grupo que cambia y deja los otros (también la columna de líderes, ya separada)', async () => {
    const { s, settings } = service({
      id: 1,
      requiredAffiliateFields: { coordinator: ['phone'], digitizer: [] },
    });
    expect(await s.updateRequiredFields({ digitizer: ['phone'] })).toEqual({
      coordinator: ['phone'],
      leader: ['phone'],
      digitizer: ['phone'],
    });
    expect(settings.save).toHaveBeenCalledWith(
      expect.objectContaining({
        requiredAffiliateFields: {
          coordinator: ['phone'],
          leader: ['phone'],
          digitizer: ['phone'],
        },
      }),
    );
  });

  it('un cambio que no sirve no guarda nada', async () => {
    const { s, settings } = service({ id: 1 });
    await expect(
      s.updateRequiredFields({ coordinator: ['email'] }),
    ).rejects.toThrow('Esos campos no se pueden pedir');
    expect(settings.save).not.toHaveBeenCalled();
  });
});

describe('Campos obligatorios: el Historial', () => {
  const ctx = (prior: any, res: any) => ({
    prior,
    res,
    campaignId: 1,
    req: {},
    log: {} as any,
  });

  it('anota lo de antes y lo de ahora, con el código de seguridad', async () => {
    const entry: any = await REQUIRED_FIELDS.after(
      ctx(
        { coordinator: [], leader: [], digitizer: [] },
        {
          coordinator: ['neighborhood', 'phone'],
          leader: ['phone'],
          digitizer: ['phone'],
        },
      ),
    );
    expect(entry.kind).toBe('config');
    expect(entry.title).toBe(
      'Cambió los campos obligatorios al digitar afiliados',
    );
    expect(entry.tags).toEqual(['Con el código de seguridad']);
    expect(entry.facts).toContainEqual([
      'Antes',
      'Coordinadores: ninguno · Líderes que digitan: ninguno · Digitadores: ninguno',
    ]);
    expect(entry.facts).toContainEqual([
      'Ahora',
      'Coordinadores: barrio y celular · Líderes que digitan: celular · Digitadores: celular',
    ]);
  });

  it('si no cambió nada, no anota', async () => {
    const same = { coordinator: ['phone'], digitizer: [] };
    expect(await REQUIRED_FIELDS.after(ctx(same, same))).toBeNull();
  });
});

// «A la medida de cada persona» (punto 92)
describe('Campos obligatorios a la medida de cada persona', () => {
  it('lo de la persona va encima de lo de su grupo', () => {
    expect(effectiveFields(['neighborhood', 'phone'], {})).toEqual([
      'neighborhood',
      'phone',
    ]);
    expect(
      effectiveFields(['neighborhood', 'phone'], {
        neighborhood: 'skip',
        photo: 'require',
      }),
    ).toEqual(['phone', 'photo']);
    expect(effectiveFields([], { address: 'require' })).toEqual(['address']);
    expect(effectiveFields(['phone'], null)).toEqual(['phone']);
  });

  it('lo guardado se lee sin campos ni valores raros, y se dice en palabras', () => {
    expect(
      readOwnFields({
        neighborhood: 'skip',
        photo: 'require',
        email: 'require',
        phone: 'otro',
      }),
    ).toEqual({ neighborhood: 'skip', photo: 'require' });
    expect(readOwnFields(null)).toEqual({});
    expect(ownFieldsText({ neighborhood: 'skip', photo: 'require' })).toBe(
      'No se le pide: barrio · Se le pide: foto del afiliado',
    );
    expect(ownFieldsText({ address: 'skip', neighborhood: 'skip' })).toBe(
      'No se le pide: dirección y barrio',
    );
    expect(ownFieldsText({})).toBe('');
  });

  it('el cambio: grupo, cédulas (de a 1.000) y cada campo como todos, pedirlo o no pedirlo', () => {
    expect(
      cleanOwnFieldsChange({
        group: 'leader',
        cedulas: ['123', '123', ' 456 '],
        fields: { neighborhood: 'skip', phone: 'group', photo: 'require' },
      }),
    ).toEqual({
      group: 'leader',
      cedulas: ['123', '456'],
      own: { neighborhood: 'skip', photo: 'require' },
    });
    // Todo «como todos»: volver a lo de todos
    expect(
      cleanOwnFieldsChange({
        group: 'digitizer',
        cedulas: ['123'],
        fields: {},
      }),
    ).toEqual({ group: 'digitizer', cedulas: ['123'], own: {} });
    expect(cleanOwnFieldsChange({ group: 'admin', cedulas: ['123'] })).toEqual({
      error: 'Falta decir de quiénes son los campos',
    });
    expect(cleanOwnFieldsChange({ group: 'leader', cedulas: [] })).toEqual({
      error: 'Marca a quién le pones sus campos',
    });
    expect(cleanOwnFieldsChange({ group: 'leader', cedulas: ['abc'] })).toEqual(
      { error: 'Marca a quién le pones sus campos' },
    );
    // El digitador no tiene cédula real: su id interno sí vale (antes no se le podía poner nada)
    expect(
      cleanOwnFieldsChange({
        group: 'digitizer',
        cedulas: ['DIG-12345678'],
        fields: { phone: 'skip' },
      }),
    ).toEqual({
      group: 'digitizer',
      cedulas: ['DIG-12345678'],
      own: { phone: 'skip' },
    });
    expect(
      cleanOwnFieldsChange({ group: 'leader', cedulas: ["1' OR '1"] }),
    ).toEqual({ error: 'Marca a quién le pones sus campos' });
    expect(
      cleanOwnFieldsChange({
        group: 'leader',
        cedulas: ['123'],
        fields: { email: 'skip' },
      }),
    ).toEqual({ error: 'Esos campos no se pueden pedir' });
    expect(
      cleanOwnFieldsChange({
        group: 'leader',
        cedulas: ['123'],
        fields: { phone: 'siempre' },
      }),
    ).toEqual({
      error: 'Cada campo va «como todos», «pedirlo» o «no pedirlo»',
    });
    const many = Array.from({ length: 1001 }, (_, i) => String(1000 + i));
    expect(cleanOwnFieldsChange({ group: 'leader', cedulas: many })).toEqual({
      error: 'Son muchos a la vez: van de a 1000',
    });
  });

  it('el Historial: a quién (nombres, sin cédulas) y qué se le pide distinto', async () => {
    const log = {
      peopleNames: vi.fn(async () => ({ names: ['ELENA SUÁREZ'] })),
    } as any;
    const ctx = (body: any, res: any) =>
      ({ req: { body }, res, campaignId: 1, log, prior: undefined }) as any;
    const put: any = await REQUIRED_FIELDS_OWN.after(
      ctx(
        { group: 'leader', cedulas: ['123'], fields: { neighborhood: 'skip' } },
        { updated: 1, cleared: 0 },
      ),
    );
    expect(put.title).toBe(
      'Le puso campos obligatorios a su medida a ELENA SUÁREZ',
    );
    expect(put.facts).toContainEqual(['Ahora', 'No se le pide: barrio']);
    expect(JSON.stringify(put)).not.toContain('123');
    const back: any = await REQUIRED_FIELDS_OWN.after(
      ctx(
        { group: 'leader', cedulas: ['123'], fields: {} },
        { updated: 0, cleared: 1 },
      ),
    );
    expect(back.title).toBe(
      'Volvió a lo de todos los campos obligatorios de ELENA SUÁREZ',
    );
    expect(
      await REQUIRED_FIELDS_OWN.after(
        ctx(
          { group: 'leader', cedulas: ['123'], fields: {} },
          { updated: 0, cleared: 0 },
        ),
      ),
    ).toBeNull();
  });
});
