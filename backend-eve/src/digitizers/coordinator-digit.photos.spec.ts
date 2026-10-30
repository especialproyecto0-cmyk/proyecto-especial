import { describe, expect, it, vi } from 'vitest';
import { CoordinatorDigitService } from './coordinator-digit.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { SystemSetting } from '../system/system-setting.entity.js';
import { Person } from '../people/person.entity.js';

// La foto de registro de lo que ya había entrado: se llena una sola vez por
// campaña (si después el Admin quita una, no vuelve a aparecer sola)
function build(setting: Partial<SystemSetting> | null) {
  const people = mockRepository<Person>();
  const settings = mockRepository<SystemSetting>();
  vi.mocked(settings.findOneBy).mockResolvedValue(setting as SystemSetting);
  vi.mocked(settings.create).mockImplementation((v) => v as SystemSetting);
  vi.mocked(settings.save).mockImplementation(async (v) => v as SystemSetting);
  (people as any).query = vi.fn().mockResolvedValue([[{ cedula: '1' }, { cedula: '2' }], 2]);
  const r = mockRepository();
  const service = new CoordinatorDigitService(r as any, people, r as any, r as any, r as any, r as any, r as any, settings, {} as any, {} as any, {} as any, {} as any);
  return { service, people, settings };
}

describe('Las fotos de registro de lo que ya entró', () => {
  it('se llenan una vez: solo a quien no tiene foto, y queda anotado', async () => {
    const { service, people, settings } = build({ id: 1 });
    const now = new Date('2026-10-30T20:00:00Z');
    expect(await service.fillRegistryPhotos(now)).toBe(2);
    const sql = String(vi.mocked((people as any).query).mock.calls[0][0]);
    expect(sql).toContain('p."photoPath" IS NULL');
    expect(sql).toContain(`d.result IN ('new', 'existing')`);
    expect(settings.save).toHaveBeenCalledWith(expect.objectContaining({ registryPhotosFilledAt: now }));
  });

  it('ya llenadas, no se vuelven a llenar', async () => {
    const { service, people } = build({ id: 1, registryPhotosFilledAt: new Date('2026-10-01') });
    expect(await service.fillRegistryPhotos()).toBe(0);
    expect((people as any).query).not.toHaveBeenCalled();
  });
});
