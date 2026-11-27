import { describe, expect, it } from 'vitest';
import { pedagogoLocation } from './pedagogo-location.js';
import type { User } from '../users/user.entity.js';

// Hallazgo n.º 34: el mapa de «dónde están» trae solo lo que muestra, nunca la cuenta
describe('el mapa de los pedagogos', () => {
  it('solo el nombre, la ubicación y cuándo', () => {
    const user = {
      id: 9,
      username: 'pedro.ped',
      passwordHash: '$2b$10$secreto',
      sessionVersion: 3,
      helperSecret: 'cifrada',
      role: 'pedagogo',
      personCedula: 'PED-1',
      person: { cedula: 'PED-1', firstName: 'PEDRO', lastName: 'MAPA', phone: '3000000000', address: 'CALLE 1' },
      lat: 10.98,
      lng: -74.8,
      lastSeenAt: new Date('2026-11-27T12:00:00Z'),
      locationUpdatedAt: new Date('2026-11-27T11:59:00Z'),
    } as unknown as User;
    const row = pedagogoLocation(user);
    expect(row).toEqual({
      personCedula: 'PED-1',
      person: { firstName: 'PEDRO', lastName: 'MAPA' },
      lat: 10.98,
      lng: -74.8,
      lastSeenAt: new Date('2026-11-27T12:00:00Z'),
      locationUpdatedAt: new Date('2026-11-27T11:59:00Z'),
    });
    expect(JSON.stringify(row)).not.toMatch(/secreto|cifrada|pedro\.ped|3000000000|CALLE/);
  });
});
