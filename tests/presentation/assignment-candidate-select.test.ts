import { describe, expect, it } from 'vitest';
import { groupAssignmentCandidates } from '../../frontend/src/features/assignments/candidate-groups';
import type { AssignmentCandidateDto } from '../../frontend/src/types/api';

function makeCandidate(overrides: Partial<AssignmentCandidateDto>): AssignmentCandidateDto {
  return {
    id: 'm1',
    name: 'Member',
    notes: '',
    count: 0,
    warnings: [],
    recommended: true,
    gradeGroup: 'LOWER',
    isCrossover: false,
    hiddenByDefault: false,
    excludeFromAutoAssign: false,
    ...overrides,
  };
}

describe('assignment candidate grouping', () => {
  it('groups recommended and nonrecommended candidates separately', () => {
    const groups = groupAssignmentCandidates([
      makeCandidate({ id: 'm1', name: 'A', count: 1, recommended: true }),
      makeCandidate({
        id: 'm2',
        name: 'B',
        count: 2,
        recommended: false,
        hiddenByDefault: true,
        warnings: ['unavailableDate'],
      }),
    ]);

    expect(groups.map((g) => g.key)).toEqual(['regular', 'nonRecommended']);
    expect(groups[0].candidates.map((c) => c.id)).toEqual(['m1']);
    expect(groups[1].candidates.map((c) => c.id)).toEqual(['m2']);
  });

  it('places excludeFromAutoAssign candidates in their own group between regular and nonrecommended', () => {
    const groups = groupAssignmentCandidates([
      makeCandidate({ id: 'm1', name: 'Regular', count: 2, excludeFromAutoAssign: false }),
      makeCandidate({ id: 'm2', name: 'Manual', count: 0, excludeFromAutoAssign: true }),
      makeCandidate({
        id: 'm3',
        name: 'Hidden',
        count: 1,
        recommended: false,
        hiddenByDefault: true,
        warnings: ['unavailableDate'],
      }),
    ]);

    expect(groups.map((g) => g.key)).toEqual(['regular', 'manualOnly', 'nonRecommended']);
    expect(groups[0].candidates.map((c) => c.id)).toEqual(['m1']);
    expect(groups[1].candidates.map((c) => c.id)).toEqual(['m2']);
    expect(groups[2].candidates.map((c) => c.id)).toEqual(['m3']);
  });
});
