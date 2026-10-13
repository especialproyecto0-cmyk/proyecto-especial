import { describe, it, expect, vi } from 'vitest';
import { PedagogyController } from './pedagogy.controller.js';
import { PedagogyService } from './pedagogy.service.js';

describe('PedagogyController', () => {
  // La nota del Pedagogo llega completa al servicio: si un campo nuevo no se
  // pasa aquí, la pantalla lo manda pero nunca se guarda.
  it('pasa el barrio y "no vive aquí" de la nota al servicio', async () => {
    const createNote = vi.fn().mockResolvedValue({});
    const controller = new PedagogyController({
      createNote,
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
  });
});
