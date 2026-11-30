import { describe, expect, it } from 'vitest';
import {
  cleanCarsSplit,
  cleanClientId,
  cleanDeadline,
  cleanElectionDay,
  cleanHowMany,
  cleanPhone,
  cleanPointInput,
  colombiaClock,
  colombiaDayStart,
  colombiaToday,
  cleanDriverCedula,
  cleanRecommendMode,
  dayEnd,
  dayStart,
  isErr,
  isPractice,
  normalizePlate,
  plateLabel,
  pointDayCounts,
  plateTakenText,
  pointUsernameBase,
  quietFor,
} from './transport.rules.js';
import { pointRouteAllowed } from '../auth/roles.guard.js';
import { coordinatorRouteAllowed } from '../digitizers/coordinator-digit.rules.js';

describe('placas', () => {
  it('quita espacios y guiones y la pone en mayúscula', () => {
    expect(normalizePlate('kfm-482')).toBe('KFM482');
    expect(normalizePlate(' KFM 482 ')).toBe('KFM482');
    expect(normalizePlate('abc12d')).toBe('ABC12D');
  });
  it('rechaza lo que no parece placa', () => {
    expect(isErr(normalizePlate(''))).toBe(true);
    expect(isErr(normalizePlate('ABCDEF'))).toBe(true);
    expect(isErr(normalizePlate('123456'))).toBe(true);
    expect(isErr(normalizePlate('AB1'))).toBe(true);
    expect(isErr(normalizePlate(482))).toBe(true);
  });
  it('se ve con espacio', () => {
    expect(plateLabel('KFM482')).toBe('KFM 482');
    expect(plateLabel('ABC12D')).toBe('ABC 12D');
  });
});

describe('textos y horas', () => {
  it('celular: solo números, de 7 a 10', () => {
    expect(cleanPhone('300 555 0142')).toBe('3005550142');
    expect(cleanPhone('')).toBeNull();
    expect(isErr(cleanPhone('12'))).toBe(true);
  });
  it('hora límite', () => {
    expect(cleanDeadline('6:30')).toBe('06:30');
    expect(cleanDeadline('')).toBeNull();
    expect(isErr(cleanDeadline('25:00'))).toBe(true);
    expect(isErr(cleanDeadline('6.30'))).toBe(true);
  });
  it('día de elecciones', () => {
    expect(cleanElectionDay('2027-10-31')).toBe('2027-10-31');
    expect(isErr(cleanElectionDay('2027-02-30'))).toBe(true);
    expect(cleanElectionDay(null)).toBeNull();
  });
  it('cuántos carros más: de 1 a 99 o nada', () => {
    expect(cleanHowMany(5)).toBe(5);
    expect(cleanHowMany('')).toBeNull();
    expect(isErr(cleanHowMany(0))).toBe(true);
    expect(isErr(cleanHowMany(2.5))).toBe(true);
  });
  it('id del celular', () => {
    expect(cleanClientId('abc_1234-XY')).toBe('abc_1234-XY');
    expect(isErr(cleanClientId('corto'))).toBe(true);
    expect(isErr(cleanClientId('con espacio 123'))).toBe(true);
  });
});

describe('el día de elecciones, en hora de Colombia', () => {
  const day = '2027-10-31';
  it('empieza y termina a las 12 de la noche de Colombia', () => {
    expect(dayStart(day).toISOString()).toBe('2027-10-31T05:00:00.000Z');
    expect(dayEnd(day).toISOString()).toBe('2027-11-01T05:00:00.000Z');
  });
  it('antes del día es práctica; ese día ya no', () => {
    expect(isPractice(day, new Date('2027-10-31T04:59:00Z'))).toBe(true);
    expect(isPractice(day, new Date('2027-10-31T05:00:00Z'))).toBe(false);
    expect(isPractice(null)).toBe(true);
  });
  it('el día de hoy en Colombia', () => {
    expect(colombiaToday(new Date('2027-11-01T03:00:00Z'))).toBe('2027-10-31');
  });
});

describe('puntos del Super Admin', () => {
  it('limpia y pone la ciudad en mayúscula', () => {
    expect(cleanPointInput({ city: ' bogotá ', name: 'Parque Las Américas', address: 'Cra 71D con Cl 6 Sur', zone: 'Kennedy', lat: 4.62, lng: -74.13 })).toEqual({
      city: 'BOGOTÁ',
      name: 'Parque Las Américas',
      address: 'Cra 71D con Cl 6 Sur',
      zone: 'Kennedy',
      lat: 4.62,
      lng: -74.13,
    });
  });
  it('pide nombre y dirección, y la ubicación completa o nada', () => {
    expect(isErr(cleanPointInput({ city: 'BOGOTÁ', address: 'x' }))).toBe(true);
    expect(isErr(cleanPointInput({ city: 'BOGOTÁ', name: 'A', address: 'x', lat: 4 }))).toBe(true);
    expect(isErr(cleanPointInput({ city: 'BOGOTÁ', name: 'A', address: 'x', lat: 400, lng: 1 }))).toBe(true);
  });
});

describe('carros por coordinador', () => {
  it('reparte en puntos, quita los de 0 y no repite punto', () => {
    expect(cleanCarsSplit([{ pointId: 3, cars: 8 }, { pointId: 5, cars: 4 }, { pointId: 7, cars: 0 }])).toEqual([
      { pointId: 3, cars: 8 },
      { pointId: 5, cars: 4 },
    ]);
    expect(cleanCarsSplit([{ pointId: null, cars: 5 }])).toEqual([{ pointId: null, cars: 5 }]);
    expect(isErr(cleanCarsSplit([{ pointId: 3, cars: 2 }, { pointId: 3, cars: 1 }]))).toBe(true);
    expect(isErr(cleanCarsSplit([{ pointId: 3, cars: -1 }]))).toBe(true);
    expect(isErr(cleanCarsSplit('10'))).toBe(true);
  });
  it('la cédula del conductor: solo los números, con o sin puntos', () => {
    expect(cleanDriverCedula('79.123.456')).toBe('79123456');
    expect(cleanDriverCedula(' 1019 876 543 ')).toBe('1019876543');
    expect(cleanDriverCedula(52987654)).toBe('52987654');
    expect(isErr(cleanDriverCedula(''))).toBe(true);
    expect(isErr(cleanDriverCedula(null))).toBe(true);
    expect(isErr(cleanDriverCedula('1234'))).toBe(true);
    expect(isErr(cleanDriverCedula('123456789012'))).toBe(true);
    expect(isErr(cleanDriverCedula('CC 7912'))).toBe(true);
  });
  it('quién puede recomendar: todos o los escogidos', () => {
    expect(cleanRecommendMode('all')).toBe('all');
    expect(cleanRecommendMode('some')).toBe('some');
    expect(isErr(cleanRecommendMode('withCars'))).toBe(true);
    expect(isErr(cleanRecommendMode(undefined))).toBe(true);
  });
  it('usuario del punto sin tildes', () => {
    expect(pointUsernameBase('Parque Las Américas')).toBe('punto.parquelasamerica');
    expect(pointUsernameBase('¡!')).toBe('punto.transporte');
  });
});

describe('el día en el punto', () => {
  it('sin llegar = deben − entregados − esperando, nunca menos de 0', () => {
    expect(pointDayCounts(30, 22, 2)).toEqual({ need: 30, delivered: 22, waiting: 2, missing: 6 });
    expect(pointDayCounts(10, 12, 0).missing).toBe(0);
  });
  it('minutos sin entregar, desde que empieza el día', () => {
    const start = new Date('2027-10-31T05:00:00Z');
    expect(quietFor(null, start, new Date('2027-10-31T05:45:00Z'))).toBe(45);
    expect(quietFor(new Date('2027-10-31T05:40:00Z'), start, new Date('2027-10-31T05:45:00Z'))).toBe(5);
  });
});

describe('qué rutas usa cada uno', () => {
  it('el usuario del punto solo su punto, sus avisos y lo de cualquier cuenta', () => {
    expect(pointRouteAllowed('GET', '/transport/point/state')).toBe(true);
    expect(pointRouteAllowed('POST', '/transport/point/deliveries')).toBe(true);
    expect(pointRouteAllowed('POST', '/transport/push/subscribe')).toBe(true);
    expect(pointRouteAllowed('PATCH', '/users/heartbeat')).toBe(true);
    expect(pointRouteAllowed('GET', '/transport/plan/overview')).toBe(false);
    expect(pointRouteAllowed('GET', '/affiliates')).toBe(false);
    expect(pointRouteAllowed('GET', '/lookup/search')).toBe(false);
  });
  it('el coordinador con «Mis Líderes» apagado igual ve sus carros', () => {
    expect(coordinatorRouteAllowed('GET', '/transport/mine', { showLeaders: false })).toBe(true);
    expect(coordinatorRouteAllowed('POST', '/transport/mine/trusted', { showLeaders: false })).toBe(true);
    expect(coordinatorRouteAllowed('GET', '/transport/plan/overview', { showLeaders: false })).toBe(false);
  });
});

// Punto 82: una placa, un solo líder en el día
describe('una placa, un solo líder en el día', () => {
  it('el día empieza a la medianoche de Colombia', () => {
    expect(colombiaDayStart(new Date('2027-10-31T04:59:00Z')).toISOString()).toBe('2027-10-30T05:00:00.000Z');
    expect(colombiaDayStart(new Date('2027-10-31T05:00:00Z')).toISOString()).toBe('2027-10-31T05:00:00.000Z');
    expect(colombiaDayStart(new Date('2027-10-31T23:30:00Z')).toISOString()).toBe('2027-10-31T05:00:00.000Z');
  });
  it('la hora, como en Colombia', () => {
    expect(colombiaClock(new Date('2027-10-31T12:05:00Z'))).toBe('7:05 a. m.');
    expect(colombiaClock(new Date('2027-10-31T17:00:00Z'))).toBe('12:00 p. m.');
    expect(colombiaClock(new Date('2027-10-31T05:30:00Z'))).toBe('12:30 a. m.');
    expect(colombiaClock(new Date('2027-10-31T21:45:00Z'))).toBe('4:45 p. m.');
  });
  it('dice a quién, a qué hora y en qué punto, y qué hacer si fue un error', () => {
    const at = new Date('2027-10-31T12:05:00Z');
    expect(plateTakenText({ plate: 'KFM482', leaderName: 'JUAN PÉREZ', deliveredAt: at, pointName: 'Colegio San José', here: false })).toBe(
      'La placa KFM 482 ya se entregó hoy a JUAN PÉREZ a las 7:05 a. m. en Colegio San José. Una placa es para un solo líder en el día; si fue un error, pídele al admin que la deshaga.',
    );
    expect(plateTakenText({ plate: 'KFM482', leaderName: null, deliveredAt: at, pointName: 'X', here: true })).toContain('a otro líder a las 7:05 a. m. en este punto.');
  });
});
