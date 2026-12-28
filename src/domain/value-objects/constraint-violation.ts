import { MemberId } from '@shared/types';

export const ViolationType = {
  LANGUAGE_COVERAGE: 'LANGUAGE_COVERAGE',
  LANGUAGE_COMMUNICATION: 'LANGUAGE_COMMUNICATION',
  CLASS_LANGUAGE_COVERAGE: 'CLASS_LANGUAGE_COVERAGE',
  SAME_GENDER: 'SAME_GENDER',
  MONTHLY_DUPLICATE: 'MONTHLY_DUPLICATE',
  UNEQUAL_COUNT: 'UNEQUAL_COUNT',
  SPOUSE_SAME_GROUP: 'SPOUSE_SAME_GROUP',
  REPEAT_PAIR: 'REPEAT_PAIR',
  MIN_INTERVAL: 'MIN_INTERVAL',
  EXCESSIVE_COUNT: 'EXCESSIVE_COUNT',
  GRADE_GROUP_MISMATCH: 'GRADE_GROUP_MISMATCH',
  UNAVAILABLE_DATE: 'UNAVAILABLE_DATE',
  HELPER_ONLY_GROUP: 'HELPER_ONLY_GROUP',
  MIN_PARENTS_COMBINED: 'MIN_PARENTS_COMBINED',
  ROTATION_SKIP: 'ROTATION_SKIP',
} as const;

export type ViolationType = (typeof ViolationType)[keyof typeof ViolationType];

export const Severity = {
  WARNING: 'WARNING',
  INFO: 'INFO',
} as const;

export type Severity = (typeof Severity)[keyof typeof Severity];

export interface ConstraintViolation {
  readonly type: ViolationType;
  readonly severity: Severity;
  readonly memberIds: readonly MemberId[];
  readonly message: string;
  readonly messageKey: string;
  readonly messageParams: Record<string, string>;
}
