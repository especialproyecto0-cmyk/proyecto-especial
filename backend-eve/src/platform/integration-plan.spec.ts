import { describe, it, expect } from 'vitest';
import { planIntegration, summarizePlan, integrationGroupCode, IntegrationDestination } from './integration-plan.js';

const emptyDest = (): IntegrationDestination => ({
  coordinators: new Set(),
  leaders: new Set(),
  affiliateLeader: new Map(),
  persons: new Set(),
  claims: new Set(),
});

// Edil Pedro: coordinador C1 → líder L1 → afiliados A1, A2 (y L1 como su propio afiliado)
const pedro = {
  coordinators: [{ cedula: 'C1' }],
  leaders: [{ cedula: 'L1', coordinatorCedula: 'C1' }],
  affiliates: [
    { cedula: 'L1', leaderCedula: 'L1' },
    { cedula: 'A1', leaderCedula: 'L1' },
    { cedula: 'A2', leaderCedula: 'L1' },
  ],
};

describe('integrar una campaña en otra (reglas)', () => {
  it('en un destino vacío entra todo', () => {
    const plan = planIntegration(pedro, emptyDest());
    expect(plan.newCoordinators).toEqual(['C1']);
    expect(plan.newLeaders).toEqual(['L1']);
    expect(plan.newAffiliates).toEqual(['L1', 'A1', 'A2']);
    expect(plan.selfAffiliates).toEqual([]); // L1 ya venía como su afiliado
    expect(plan.newPersons.sort()).toEqual(['A1', 'A2', 'C1', 'L1']);
    expect(plan.conflicts).toEqual([]);
  });

  it('afiliado que ya es de OTRO líder en el destino: no se mueve, queda como cruzado no ingresado', () => {
    const dst = emptyDest();
    dst.leaders.add('MI-LIDER');
    dst.affiliateLeader.set('A1', 'MI-LIDER');
    dst.persons.add('A1').add('MI-LIDER');
    const plan = planIntegration(pedro, dst);
    expect(plan.newAffiliates).toEqual(['L1', 'A2']);
    expect(plan.conflicts).toEqual([{ cedula: 'A1', attemptedLeaderCedula: 'L1', ownerLeaderCedula: 'MI-LIDER' }]);
    expect(plan.newClaims).toEqual([{ cedula: 'A1', attemptedLeaderCedula: 'L1' }]);
    expect(plan.existingPersons).toContain('A1'); // se le rellenan los datos vacíos, nada más
    expect(plan.newPersons).not.toContain('A1');
  });

  it('coordinador y líder que ya existen se quedan donde están; lo de debajo cuelga de ellos', () => {
    const dst = emptyDest();
    dst.coordinators.add('C1');
    dst.leaders.add('L1');
    dst.affiliateLeader.set('L1', 'L1');
    dst.persons.add('C1').add('L1');
    const plan = planIntegration(pedro, dst);
    expect(plan.keptCoordinators).toEqual(['C1']);
    expect(plan.keptLeaders).toEqual(['L1']);
    expect(plan.newCoordinators).toEqual([]);
    expect(plan.newLeaders).toEqual([]);
    expect(plan.newAffiliates).toEqual(['A1', 'A2']);
    expect(plan.sameLeaderAffiliates).toBe(1);
  });

  it('repetir la integración: no entra nada nuevo ni se duplica el intento perdido', () => {
    const dst = emptyDest();
    dst.coordinators.add('C1');
    dst.leaders.add('L1').add('MI-LIDER');
    for (const [a, l] of [['L1', 'L1'], ['A1', 'MI-LIDER'], ['A2', 'L1']]) dst.affiliateLeader.set(a, l);
    for (const p of ['C1', 'L1', 'A1', 'A2', 'MI-LIDER']) dst.persons.add(p);
    dst.claims.add('A1|L1');
    const s = summarizePlan(planIntegration(pedro, dst));
    expect(s).toMatchObject({ newCoordinators: 0, newLeaders: 0, newAffiliates: 0, newPersons: 0, conflicts: 1 });
    expect(planIntegration(pedro, dst).newClaims).toEqual([]);
  });

  it('el propio líder ya afiliado de otro en el destino: no se reporta como intento perdido (igual que las cargas)', () => {
    const dst = emptyDest();
    dst.leaders.add('OTRO');
    dst.affiliateLeader.set('L1', 'OTRO');
    const plan = planIntegration(pedro, dst);
    expect(plan.newLeaders).toEqual(['L1']);
    expect(plan.conflicts.map((c) => c.cedula)).toEqual(['L1']);
    expect(plan.newClaims).toEqual([]);
  });

  it('líder nuevo que el origen no traía como su afiliado: se agrega, como en cualquier alta de líder', () => {
    const src = { ...pedro, affiliates: [{ cedula: 'A1', leaderCedula: 'L1' }] };
    expect(planIntegration(src, emptyDest()).selfAffiliates).toEqual(['L1']);
  });

  it('filas sin su padre en el origen se saltan (no rompen la integración)', () => {
    const src = { coordinators: [], leaders: [{ cedula: 'L9', coordinatorCedula: 'NO-EXISTE' }], affiliates: [{ cedula: 'X', leaderCedula: 'L9' }] };
    const plan = planIntegration(src, emptyDest());
    expect(plan.newLeaders).toEqual([]);
    expect(plan.newAffiliates).toEqual([]);
    expect(plan.skipped).toBe(2);
  });

  it('un grupo por campaña de origen, siempre el mismo', () => {
    expect(integrationGroupCode(7)).toBe('INT-7');
  });
});
