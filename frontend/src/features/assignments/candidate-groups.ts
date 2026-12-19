import type { AssignmentCandidateDto } from '@/types/api';

export interface CandidateGroup {
  key: 'regular' | 'manualOnly' | 'nonRecommended';
  candidates: AssignmentCandidateDto[];
}

export function groupAssignmentCandidates(
  candidates: AssignmentCandidateDto[],
): CandidateGroup[] {
  const regular = candidates.filter((c) => !c.hiddenByDefault && !c.excludeFromAutoAssign);
  const manualOnly = candidates.filter((c) => !c.hiddenByDefault && c.excludeFromAutoAssign);
  const nonRecommended = candidates.filter((c) => c.hiddenByDefault);

  const groups: CandidateGroup[] = [];
  if (regular.length > 0) groups.push({ key: 'regular', candidates: regular });
  if (manualOnly.length > 0) groups.push({ key: 'manualOnly', candidates: manualOnly });
  if (nonRecommended.length > 0) groups.push({ key: 'nonRecommended', candidates: nonRecommended });
  return groups;
}
