import { describe, expect, it } from 'vitest';
import { buildOps, cleanCedulas, cleanChoice, emptySnapshot, opsTotals, personPlan, RestoreChoice, Snapshot, withBelow } from './person-restore.js';

const person = (cedula: string, extra: Record<string, unknown> = {}) => ({ cedula, firstName: 'ANA', lastName: `P${cedula}`, phone: '3001112233', ...extra });

// El respaldo: grupo G1 › coordinador 10 › líder 20 › afiliados 30 y 31
function backupSnap(): Snapshot {
  const s = emptySnapshot();
  for (const c of ['10', '20', '30', '31']) s.persons.set(c, person(c));
  s.groups.set('G1', { code: 'G1', name: 'Grupo Norte' });
  s.coordinators.set('10', { personCedula: '10', groupCode: 'G1' });
  s.leaders.set('20', { personCedula: '20', coordinatorCedula: '10' });
  s.affiliates.set('30', { personCedula: '30', leaderCedula: '20', photoPath: 'c1/afiliados/30.jpg', photoStatus: 'approved' });
  s.affiliates.set('31', { personCedula: '31', leaderCedula: '20' });
  s.users.set('20', { id: 7, personCedula: '20', username: 'ana.p20', role: 'leader' });
  return s;
}
const parents = () => ({ coordinatorOf: new Map([['20', '10']]), leaderOf: new Map([['30', '20'], ['31', '20']]) });
const ALL: RestoreChoice = { data: true, fields: null, place: true, moveBack: false, below: false, account: true };

describe('Restaurar personas: a quién se trae', () => {
  it('con «lo que tenía debajo», el líder trae sus afiliados y el coordinador sus líderes con los suyos', () => {
    expect([...withBelow(['20'], parents(), true)].sort()).toEqual(['20', '30', '31']);
    expect([...withBelow(['10'], parents(), true)].sort()).toEqual(['10', '20', '30', '31']);
    expect([...withBelow(['20'], parents(), false)]).toEqual(['20']);
  });

  it('las cédulas de la lista, sin puntos ni repetidas, y con tope', () => {
    expect(cleanCedulas(['1.045.000.000', ' 1045000000 ', '', null, 'PEDA-37'], 10)).toEqual(['1045000000', 'PEDA-37']);
    expect(cleanCedulas([], 10)).toEqual({ error: 'Escribe al menos una cédula' });
    expect(cleanChoice({ data: true, place: 'si' })).toMatchObject({ data: true, place: false });
  });
});

describe('Restaurar personas: qué se hace', () => {
  it('un afiliado borrado vuelve con su líder (que sigue) y con su foto del volante', () => {
    const now = backupSnap();
    now.persons.delete('30');
    now.affiliates.delete('30');
    const ops = buildOps(new Set(['30']), new Set(['30']), backupSnap(), now, ALL, new Set());
    expect(ops.insertPersons.map((r) => r.cedula)).toEqual(['30']);
    expect(ops.insertAffiliates).toEqual([expect.objectContaining({ personCedula: '30', leaderCedula: '20', photoStatus: 'approved' })]);
    expect(ops.skipped).toEqual([]);
  });

  it('si su líder ya no está, no vuelve como afiliado y lo dice (salvo que el líder vuelva también)', () => {
    const now = emptySnapshot();
    now.groups.set('G1', { code: 'G1' });
    now.coordinators.set('10', { personCedula: '10', groupCode: 'G1' });
    const alone = buildOps(new Set(['30']), new Set(['30']), backupSnap(), now, ALL, new Set());
    expect(alone.insertAffiliates).toEqual([]);
    expect(alone.skipped).toEqual([{ cedula: '30', name: 'ANA P30', reason: 'Su líder ya no está: restáuralo también' }]);
    const withLeader = buildOps(withBelow(['20'], parents(), true), new Set(['20']), backupSnap(), now, { ...ALL, below: true }, new Set());
    expect(withLeader.insertLeaders.map((r) => r.personCedula)).toEqual(['20']);
    expect(withLeader.insertAffiliates.map((r) => r.personCedula).sort((a, b) => a.localeCompare(b))).toEqual(['30', '31']);
    expect(opsTotals(withLeader)).toMatchObject({ personsAdded: 3, leadersAdded: 1, affiliatesAdded: 2, accountsAdded: 1 });
  });

  it('el coordinador vuelve con su grupo si el grupo también se borró', () => {
    const ops = buildOps(new Set(['10']), new Set(['10']), backupSnap(), emptySnapshot(), ALL, new Set());
    expect(ops.insertGroups.map((g) => g.code)).toEqual(['G1']);
    expect(ops.insertCoordinators.map((c) => c.personCedula)).toEqual(['10']);
  });

  it('hoy con otro líder: se deja así, salvo que se pida moverlo de vuelta', () => {
    const now = backupSnap();
    now.leaders.set('21', { personCedula: '21', coordinatorCedula: '10' });
    now.affiliates.set('31', { personCedula: '31', leaderCedula: '21' });
    const kept = buildOps(new Set(['31']), new Set(['31']), backupSnap(), now, ALL, new Set());
    expect(kept.moveAffiliates).toEqual([]);
    expect(kept.kept).toEqual([{ cedula: '31', name: 'ANA P31', reason: 'Hoy está con otro líder: se dejó así' }]);
    const moved = buildOps(new Set(['31']), new Set(['31']), backupSnap(), now, { ...ALL, moveBack: true }, new Set());
    expect(moved.moveAffiliates).toEqual([{ cedula: '31', leaderCedula: '20' }]);
  });

  it('los datos editados vuelven: todos los que cambiaron, o con una persona, solo los que se escojan', () => {
    const now = backupSnap();
    now.persons.set('30', person('30', { phone: '3009999999', address: 'CALLE NUEVA', firstName: 'ANITA' }));
    const all = buildOps(new Set(['30']), new Set(['30']), backupSnap(), now, ALL, new Set());
    // La dirección estaba vacía en el respaldo: sin escogerla, no se borra la de hoy
    expect(all.updatePersons).toEqual([{ cedula: '30', patch: { firstName: 'ANA', phone: '3001112233' } }]);
    const some = buildOps(new Set(['30']), new Set(['30']), backupSnap(), now, { ...ALL, fields: ['phone', 'address'] }, new Set());
    expect(some.updatePersons).toEqual([{ cedula: '30', patch: { phone: '3001112233', address: null } }]);
    const none = buildOps(new Set(['30']), new Set(['30']), backupSnap(), now, { ...ALL, data: false }, new Set());
    expect(none.updatePersons).toEqual([]);
  });

  it('la foto de la persona vuelve si hoy no tiene', () => {
    const backup = backupSnap();
    backup.persons.set('20', person('20', { photoPath: 'c1/personas/20/a.jpg', photoByRole: 'coordinator' }));
    const ops = buildOps(new Set(['20']), new Set(['20']), backup, backupSnap(), ALL, new Set());
    expect(ops.updatePersons[0].patch).toMatchObject({ photoPath: 'c1/personas/20/a.jpg', photoByRole: 'coordinator' });
  });

  it('su cuenta vuelve si hoy no tiene y su usuario está libre', () => {
    const now = backupSnap();
    now.users.delete('20');
    expect(buildOps(new Set(['20']), new Set(['20']), backupSnap(), now, ALL, new Set()).insertUsers.map((u) => u.username)).toEqual(['ana.p20']);
    const taken = buildOps(new Set(['20']), new Set(['20']), backupSnap(), now, ALL, new Set(['ana.p20']));
    expect(taken.insertUsers).toEqual([]);
    expect(taken.skipped[0].reason).toBe('Su usuario «ana.p20» ya lo tiene otra cuenta');
  });

  it('quien no estaba en ese respaldo se dice', () => {
    const ops = buildOps(new Set(['99']), new Set(['99']), backupSnap(), backupSnap(), ALL, new Set());
    expect(ops.skipped).toEqual([{ cedula: '99', name: '99', reason: 'No estaba en ese respaldo' }]);
  });
});

describe('Restaurar personas: la comparación de una persona', () => {
  it('dice si hoy no está, si cambió o si está igual, y lo que tenía debajo', () => {
    const now = backupSnap();
    now.persons.delete('20');
    now.leaders.delete('20');
    const gone = personPlan('20', backupSnap(), now, parents());
    expect(gone).toMatchObject({ status: 'gone', name: 'ANA P20', below: { leaders: 0, affiliates: 2 } });
    expect(gone.roles).toEqual([{ role: 'leader', backupParent: { key: '10', name: 'ANA P10' }, nowParent: null, state: 'missing' }]);
    expect(personPlan('31', backupSnap(), backupSnap(), parents()).status).toBe('same');
    const edited = backupSnap();
    edited.persons.set('31', person('31', { phone: '3000000000' }));
    const changed = personPlan('31', backupSnap(), edited, parents());
    expect(changed.status).toBe('changed');
    expect(changed.fields.find((f) => f.key === 'phone')).toMatchObject({ backup: '3001112233', now: '3000000000', differs: true });
    expect(personPlan('99', backupSnap(), backupSnap(), parents()).status).toBe('notInBackup');
    // Al borrar un afiliado la persona se queda en la base sin su lugar: «hoy no está en la campaña»
    const withoutRole = backupSnap();
    withoutRole.affiliates.delete('31');
    expect(personPlan('31', backupSnap(), withoutRole, parents())).toMatchObject({ status: 'gone', existsNow: true });
  });
});
