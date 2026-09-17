import { buildVotingPlaceKey } from './voting-place-key.js';

describe('buildVotingPlaceKey', () => {
  it('rellena con ceros a 2-3-2-2', () => {
    expect(buildVotingPlaceKey(3, 1, 90, '01')).toBe('03-001-90-01');
  });

  it('acepta textos ya rellenos', () => {
    expect(buildVotingPlaceKey('03', '001', '90', '01')).toBe('03-001-90-01');
  });

  it('recorta espacios del puesto', () => {
    expect(buildVotingPlaceKey(3, 22, 2, ' 2 ')).toBe('03-022-02-02');
  });
});
