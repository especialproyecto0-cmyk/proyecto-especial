import { describe, it, expect, vi } from 'vitest';
import { PlatformService } from './platform.service.js';

// Eliminar campañas: cualquiera, también la primera ("Campaña principal"),
// menos la única que quede; siempre suspendida, con su nombre y con respaldo antes.
function build(campaigns: Array<{ id: number; name: string; active: boolean }>) {
  const tenancy = {
    findCampaign: (id: number) => campaigns.find((c) => c.id === id),
    listCampaigns: () => campaigns,
    defaultCampaignId: () => campaigns[0]?.id ?? null,
    deleteCampaign: vi.fn().mockResolvedValue(undefined),
  };
  const backups = { create: vi.fn().mockResolvedValue({ id: '2026-10-12_10-00-00_antes-de-cambio_x_abcd' }) };
  const service = new PlatformService(tenancy as never, {} as never, {} as never, {} as never, {} as never, {} as never, backups as never);
  return { service, tenancy, backups };
}

describe('PlatformService.deleteCampaign', () => {
  it('la Campaña principal (la primera) ya se puede eliminar, con respaldo antes', async () => {
    const { service, tenancy, backups } = build([
      { id: 1, name: 'Campaña principal', active: false },
      { id: 4, name: 'Campaña Real', active: true },
    ]);
    const result = await service.deleteCampaign(1, 'Campaña principal', 'jorge.super');
    expect(result).toMatchObject({ id: 1, deleted: true });
    expect(backups.create).toHaveBeenCalledWith(expect.objectContaining({ kind: 'before', campaignIds: [1], deletedCampaignId: 1 }));
    expect(tenancy.deleteCampaign).toHaveBeenCalledWith(1);
  });

  it('la única campaña que queda no se puede eliminar', async () => {
    const { service, tenancy, backups } = build([{ id: 4, name: 'Campaña Real', active: false }]);
    await expect(service.deleteCampaign(4, 'Campaña Real')).rejects.toThrow('Es la única campaña que queda');
    expect(backups.create).not.toHaveBeenCalled();
    expect(tenancy.deleteCampaign).not.toHaveBeenCalled();
  });

  it('sigue pidiendo que esté suspendida y que el nombre coincida', async () => {
    const { service, tenancy } = build([
      { id: 1, name: 'Campaña principal', active: true },
      { id: 2, name: 'Edil Carlos', active: false },
    ]);
    await expect(service.deleteCampaign(1, 'Campaña principal')).rejects.toThrow('Primero suspende');
    await expect(service.deleteCampaign(2, 'Edil')).rejects.toThrow('no coincide');
    expect(tenancy.deleteCampaign).not.toHaveBeenCalled();
  });
});
