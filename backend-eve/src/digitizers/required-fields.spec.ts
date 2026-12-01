import { describe, expect, it, vi } from 'vitest';
import { cleanRequiredFieldsChange, NO_REQUIRED_FIELDS, readRequiredFields, requiredFieldsText } from './required-fields.rules.js';
import { DigitizersService } from './digitizers.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { SystemSetting } from '../system/system-setting.entity.js';
import { REQUIRED_FIELDS } from '../sensitive-log/sensitive-specs.js';

// «Campos obligatorios al digitar afiliados» (punto 86 de docs/contexto.md)
describe('Campos obligatorios: las reglas', () => {
  it('lo guardado se lee con las dos listas, sin desconocidos y en el orden del formulario', () => {
    expect(readRequiredFields(null)).toEqual(NO_REQUIRED_FIELDS);
    expect(readRequiredFields({ coordinator: ['phone', 'neighborhood'] })).toEqual({ coordinator: ['neighborhood', 'phone'], digitizer: [] });
    expect(readRequiredFields({ coordinator: ['phone', 'otro'], digitizer: 'phone' })).toEqual(NO_REQUIRED_FIELDS);
  });

  it('un cambio trae la lista completa de un grupo y deja el otro como estaba', () => {
    const now = { coordinator: ['phone' as const], digitizer: ['address' as const] };
    expect(cleanRequiredFieldsChange({ digitizer: ['phone', 'phone', 'photo'] }, now)).toEqual({ coordinator: ['phone'], digitizer: ['phone', 'photo'] });
    expect(cleanRequiredFieldsChange({ coordinator: [] }, now)).toEqual({ coordinator: [], digitizer: ['address'] });
  });

  it('no acepta campos que no se pueden pedir ni un cambio vacío', () => {
    expect(cleanRequiredFieldsChange({ coordinator: ['cedula'] }, NO_REQUIRED_FIELDS)).toEqual({ error: 'Esos campos no se pueden pedir' });
    expect(cleanRequiredFieldsChange({ coordinator: 'phone' }, NO_REQUIRED_FIELDS)).toEqual({ error: 'Esos campos no se pueden pedir' });
    expect(cleanRequiredFieldsChange({}, NO_REQUIRED_FIELDS)).toEqual({ error: 'Falta decir qué campos se piden' });
    expect(cleanRequiredFieldsChange(null, NO_REQUIRED_FIELDS)).toEqual({ error: 'Falta decir qué campos se piden' });
  });

  it('el texto se lee como se dice', () => {
    expect(requiredFieldsText([])).toBe('ninguno');
    expect(requiredFieldsText(['phone'])).toBe('celular');
    expect(requiredFieldsText(['neighborhood', 'phone'])).toBe('barrio y celular');
    expect(requiredFieldsText(['address', 'neighborhood', 'photo'])).toBe('dirección, barrio y foto del afiliado');
  });
});

function service(setting: Partial<SystemSetting> | null) {
  const settings = mockRepository<SystemSetting>();
  vi.mocked(settings.findOneBy).mockResolvedValue(setting as SystemSetting);
  vi.mocked(settings.create).mockImplementation((v) => v as SystemSetting);
  vi.mocked(settings.save).mockImplementation(async (v) => v as SystemSetting);
  const r = {} as any;
  const s = new DigitizersService(r, r, r, r, r, r, r, r, r, r, r, r, r, r, r, r, r, r, settings);
  return { s, settings };
}

describe('Campos obligatorios: guardar y leer', () => {
  it('sin nada guardado no se pide nada', async () => {
    expect(await service(null).s.requiredFields()).toEqual(NO_REQUIRED_FIELDS);
  });

  it('guarda el grupo que cambia y deja el otro', async () => {
    const { s, settings } = service({ id: 1, requiredAffiliateFields: { coordinator: ['phone'], digitizer: [] } });
    expect(await s.updateRequiredFields({ digitizer: ['phone'] })).toEqual({ coordinator: ['phone'], digitizer: ['phone'] });
    expect(settings.save).toHaveBeenCalledWith(expect.objectContaining({ requiredAffiliateFields: { coordinator: ['phone'], digitizer: ['phone'] } }));
  });

  it('un cambio que no sirve no guarda nada', async () => {
    const { s, settings } = service({ id: 1 });
    await expect(s.updateRequiredFields({ coordinator: ['email'] })).rejects.toThrow('Esos campos no se pueden pedir');
    expect(settings.save).not.toHaveBeenCalled();
  });
});

describe('Campos obligatorios: el Historial', () => {
  const ctx = (prior: any, res: any) => ({ prior, res, campaignId: 1, req: {}, log: {} as any });

  it('anota lo de antes y lo de ahora, con el código de seguridad', async () => {
    const entry: any = await REQUIRED_FIELDS.after(ctx({ coordinator: [], digitizer: [] }, { coordinator: ['neighborhood', 'phone'], digitizer: ['phone'] }));
    expect(entry.kind).toBe('config');
    expect(entry.title).toBe('Cambió los campos obligatorios al digitar afiliados');
    expect(entry.tags).toEqual(['Con el código de seguridad']);
    expect(entry.facts).toContainEqual(['Antes', 'Coordinadores: ninguno · Digitadores: ninguno']);
    expect(entry.facts).toContainEqual(['Ahora', 'Coordinadores: barrio y celular · Digitadores: celular']);
  });

  it('si no cambió nada, no anota', async () => {
    const same = { coordinator: ['phone'], digitizer: [] };
    expect(await REQUIRED_FIELDS.after(ctx(same, same))).toBeNull();
  });
});
