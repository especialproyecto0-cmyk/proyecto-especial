import { describe, it, expect, vi } from 'vitest';
import { PedagogyController } from './pedagogy.controller.js';
import { PedagogyService } from './pedagogy.service.js';

describe('PedagogyController', () => {
  // La nota del Pedagogo llega completa al servicio: si un campo nuevo no se
  // pasa aquí, la pantalla lo manda pero nunca se guarda.
  it('pasa el barrio, "no vive aquí" y "no sé el número" de la nota al servicio', async () => {
    const createNote = vi.fn().mockResolvedValue({});
    const controller = new PedagogyController({
      createNote,
      assertVisitsTab: vi.fn().mockResolvedValue(undefined),
    } as unknown as PedagogyService);
    const req = { user: { personCedula: 'ped-1' } };

    await controller.createNote(
      {
        leaderCedula: '100',
        status: 'ok',
        addressCorrect: false,
        suggestedAddress: 'CL 1 # 2-3',
        suggestedNeighborhood: 'CENTRO',
      },
      req,
    );
    expect(createNote).toHaveBeenLastCalledWith(
      'ped-1',
      expect.objectContaining({
        suggestedAddress: 'CL 1 # 2-3',
        suggestedNeighborhood: 'CENTRO',
        addressUnknown: false,
      }),
    );

    await controller.createNote(
      {
        leaderCedula: '100',
        status: 'revisit',
        addressCorrect: false,
        addressUnknown: true,
      },
      req,
    );
    expect(createNote).toHaveBeenLastCalledWith(
      'ped-1',
      expect.objectContaining({
        addressCorrect: false,
        addressUnknown: true,
        suggestedAddress: null,
        suggestedNeighborhood: null,
      }),
    );

    await controller.createNote(
      {
        leaderCedula: '100',
        status: 'revisit',
        addressCorrect: true,
        phoneCorrect: false,
        phoneUnknown: true,
      },
      req,
    );
    expect(createNote).toHaveBeenLastCalledWith(
      'ped-1',
      expect.objectContaining({
        phoneCorrect: false,
        phoneUnknown: true,
        suggestedPhone: null,
      }),
    );
  });

  it('"Ya lo resolví" del teléfono va con field phone; sin field es la dirección', async () => {
    const resolveUnknown = vi.fn().mockResolvedValue({ resolved: true });
    const controller = new PedagogyController({
      resolveUnknown,
    } as unknown as PedagogyService);
    await controller.resolveUnknown(4, { field: 'phone' });
    expect(resolveUnknown).toHaveBeenLastCalledWith(4, 'phone');
    await controller.resolveUnknown(4, {});
    expect(resolveUnknown).toHaveBeenLastCalledWith(4, 'address');
  });

  // Punto 64: el pedagogo que el Admin dejó en «Solo Actividades» no usa las visitas
  it('«Solo Actividades»: las visitas no se le entregan', async () => {
    const getMyLeaders = vi.fn().mockResolvedValue([]);
    const assertVisitsTab = vi.fn().mockRejectedValue(new Error('solo actividades'));
    const controller = new PedagogyController({ getMyLeaders, assertVisitsTab } as unknown as PedagogyService);
    await expect(controller.getMyLeaders({ user: { userId: 7, personCedula: 'ped-1' } })).rejects.toThrow('solo actividades');
    expect(assertVisitsTab).toHaveBeenCalledWith(7);
    expect(getMyLeaders).not.toHaveBeenCalled();
  });
});
