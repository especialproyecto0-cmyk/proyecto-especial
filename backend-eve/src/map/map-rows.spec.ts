import { describe, it, expect } from 'vitest';
import { toMapAffiliate, AffiliateSqlRow } from './map-rows.js';

const row = (over: Partial<AffiliateSqlRow> = {}): AffiliateSqlRow => ({
  cedula: '1',
  firstName: 'ANA',
  lastName: 'PEREZ',
  phone: '3001112233',
  mesa: 4,
  photoStatus: 'approved',
  uploadedAt: null,
  leaderCedula: 'L1',
  leaderFirstName: 'LIDER',
  leaderLastName: 'UNO',
  coordinatorCedula: 'C1',
  coordinatorFirstName: 'COORD',
  coordinatorLastName: 'UNO',
  ...over,
});

describe('toMapAffiliate', () => {
  it('arma el afiliado con su mesa, líder y coordinador', () => {
    expect(toMapAffiliate(row())).toEqual({
      cedula: '1',
      firstName: 'ANA',
      lastName: 'PEREZ',
      phone: '3001112233',
      mesa: 4,
      photoStatus: 'approved',
      uploadedAt: null,
      leader: { cedula: 'L1', name: 'LIDER UNO' },
      coordinator: { cedula: 'C1', name: 'COORD UNO' },
    });
  });

  it('convierte uploadedAt a texto ISO, para que viaje bien en JSON', () => {
    const a = toMapAffiliate(row({ uploadedAt: new Date('2026-01-15T10:00:00.000Z') }));
    expect(a.uploadedAt).toBe('2026-01-15T10:00:00.000Z');
  });

  it('deja el coordinador en null cuando el líder no tiene uno', () => {
    expect(toMapAffiliate(row({ coordinatorCedula: null, coordinatorFirstName: null, coordinatorLastName: null })).coordinator).toBeNull();
  });

  it('deja el líder en null cuando el afiliado no tiene', () => {
    expect(toMapAffiliate(row({ leaderCedula: null, leaderFirstName: null, leaderLastName: null })).leader).toBeNull();
  });

  it('normaliza teléfono y mesa ausentes a null', () => {
    const a = toMapAffiliate(row({ phone: null, mesa: null }));
    expect(a.phone).toBeNull();
    expect(a.mesa).toBeNull();
  });

  it('no deja espacios sueltos si falta el apellido', () => {
    expect(toMapAffiliate(row({ leaderLastName: null })).leader).toEqual({ cedula: 'L1', name: 'LIDER' });
  });
});
