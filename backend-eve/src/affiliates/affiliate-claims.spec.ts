import { describe, it, expect } from 'vitest';
import { toNoIngresados, toIngresados, toClaimConflicts } from './affiliate-claims.js';

describe('toNoIngresados', () => {
  it('arma el nombre completo del afiliado y del dueño actual', () => {
    const [entry] = toNoIngresados([
      {
        cedula: '111',
        firstName: 'Juan',
        lastName: 'Pérez',
        attemptedAt: '2026-09-18T10:00:00.000Z',
        ownerCedula: '222',
        ownerFirstName: 'Luisa',
        ownerLastName: 'Gómez',
        ownerCoordinatorFirstName: 'Ana',
        ownerCoordinatorLastName: 'Ruiz',
      },
    ]);

    expect(entry.cedula).toBe('111');
    expect(entry.name).toBe('Juan Pérez');
    expect(entry.owner).toEqual({ cedula: '222', name: 'Luisa Gómez', coordinatorName: 'Ana Ruiz' });
  });

  it('deja coordinatorName en null si no vino', () => {
    const [entry] = toNoIngresados([
      { cedula: '1', firstName: 'A', lastName: 'B', attemptedAt: 'x', ownerCedula: '2', ownerFirstName: 'C', ownerLastName: 'D' },
    ]);
    expect(entry.owner.coordinatorName).toBeNull();
  });
});

describe('toIngresados', () => {
  it('agrupa varios intentos perdidos bajo la misma cédula', () => {
    const rows = toIngresados([
      {
        cedula: '111', firstName: 'Juan', lastName: 'Pérez', leaderCedula: '999', leaderFirstName: 'Jorge', leaderLastName: 'Z',
        otherLeaderCedula: '222', otherLeaderFirstName: 'Luisa', otherLeaderLastName: 'Gómez', attemptedAt: '2026-09-18T10:00:00.000Z',
      },
      {
        cedula: '111', firstName: 'Juan', lastName: 'Pérez', leaderCedula: '999', leaderFirstName: 'Jorge', leaderLastName: 'Z',
        otherLeaderCedula: '333', otherLeaderFirstName: 'Pedro', otherLeaderLastName: 'Muñoz', attemptedAt: '2026-09-19T10:00:00.000Z',
      },
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0].leader).toEqual({ cedula: '999', name: 'Jorge Z' });
    expect(rows[0].otherLeaders).toHaveLength(2);
    expect(rows[0].otherLeaders.map((l) => l.cedula)).toEqual(['222', '333']);
  });

  it('separa cédulas distintas en entradas distintas', () => {
    const rows = toIngresados([
      { cedula: '1', firstName: 'A', lastName: 'B', otherLeaderCedula: '9', otherLeaderFirstName: 'X', otherLeaderLastName: 'Y', attemptedAt: 't' },
      { cedula: '2', firstName: 'C', lastName: 'D', otherLeaderCedula: '9', otherLeaderFirstName: 'X', otherLeaderLastName: 'Y', attemptedAt: 't' },
    ]);
    expect(rows).toHaveLength(2);
  });
});

describe('toClaimConflicts', () => {
  it('arma los dos lados del conflicto con sus coordinadores', () => {
    const [c] = toClaimConflicts([
      {
        cedula: '1', firstName: 'Juan', lastName: 'Pérez', attemptedAt: '2026-09-18T10:00:00.000Z',
        winnerCedula: '10', winnerFirstName: 'Jorge', winnerLastName: 'Z',
        winnerCoordinatorCedula: '100', winnerCoordinatorFirstName: 'Ana', winnerCoordinatorLastName: 'Ruiz',
        loserCedula: '20', loserFirstName: 'Luisa', loserLastName: 'Gómez',
        loserCoordinatorCedula: '200', loserCoordinatorFirstName: 'Pedro', loserCoordinatorLastName: 'Muñoz',
      },
    ]);

    expect(c.name).toBe('Juan Pérez');
    expect(c.winner).toEqual({ cedula: '10', name: 'Jorge Z', coordinatorCedula: '100', coordinatorName: 'Ana Ruiz' });
    expect(c.loser).toEqual({ cedula: '20', name: 'Luisa Gómez', coordinatorCedula: '200', coordinatorName: 'Pedro Muñoz' });
  });
});
