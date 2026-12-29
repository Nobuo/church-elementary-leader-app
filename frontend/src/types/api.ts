export type Gender = 'MALE' | 'FEMALE';
export type MemberLanguage = 'JAPANESE' | 'ENGLISH' | 'BOTH';
export type GradeGroup = 'LOWER' | 'UPPER';
export type MemberType = 'PARENT_COUPLE' | 'PARENT_SINGLE' | 'HELPER';
export type SplitType = 'standard' | 'senior_discussion';
export type LeaderCount = 3 | 4;
export type AppLang = 'ja' | 'en';
export type LineExportLang = 'both' | 'ja' | 'en';
export type LineExportRange = '1m' | '3m' | '6m' | 'all_future';

export interface LineExportResultDto {
  text: string;
  startYear: number;
  startMonth: number;
  endYear: number;
  endMonth: number;
  monthCount: number;
}

export interface MemberUnavailabilityDto {
  id?: string;
  startDate: string;
  endDate: string;
  reason: string;
}

export interface MemberDto {
  id: string;
  name: string;
  notes: string;
  gender: Gender;
  language: MemberLanguage;
  gradeGroup: GradeGroup;
  memberType: MemberType;
  sameGenderOnly: boolean;
  spouseId: string | null;
  availableDates: string[] | null;
  unavailablePeriods: MemberUnavailabilityDto[];
  unavailableWeeks: number[];
  isActive: boolean;
  excludeFromAutoAssign: boolean;
}

export interface MemberFormInput {
  name: string;
  notes: string;
  gender: Gender;
  language: MemberLanguage;
  gradeGroup: GradeGroup;
  memberType: MemberType;
  sameGenderOnly: boolean;
  excludeFromAutoAssign: boolean;
  spouseId: string | null;
  availableDates: string[] | null;
  unavailablePeriods: MemberUnavailabilityDto[];
  unavailableWeeks: number[];
}

export interface MemberCsvImportResult {
  created: number;
  updated: number;
  errors: { row: number; message: string }[];
}

export interface ScheduleDto {
  id: string;
  date: string;
  isExcluded: boolean;
  isEvent: boolean;
  isEbt: boolean;
  isSplitClass: boolean;
  splitType: SplitType | null;
  eventNameJa: string | null;
  eventNameEn: string | null;
  noteJa: string | null;
  noteEn: string | null;
  leaderCount: LeaderCount;
  year: number;
}

export interface GenerateFiscalYearScheduleDto {
  schedules: ScheduleDto[];
  createdCount: number;
  existingCount: number;
}

export interface AssignmentMemberDto {
  id: string;
  name: string;
  notes: string;
  gradeGroup: string;
}

export interface AssignmentDto {
  id: string | null;
  scheduleId: string;
  date: string;
  groupNumber: number;
  gradeGroup: string;
  members: AssignmentMemberDto[];
  vacantSlots: number;
}

export interface ConstraintViolation {
  type: string;
  severity: string;
  message: string;
  messageKey?: string;
  messageParams?: Record<string, string | number>;
  memberIds?: string[];
}

export interface GenerateAssignmentsResult {
  assignments: AssignmentDto[];
  violations: ConstraintViolation[];
  message?: string;
}

export interface AssignmentActionResult {
  assignment?: AssignmentDto;
  violations?: ConstraintViolation[];
}

export interface AssignmentCandidateDto {
  id: string;
  name: string;
  notes: string;
  count: number;
  warnings: string[];
  recommended: boolean;
  gradeGroup: string;
  isCrossover: boolean;
  hiddenByDefault: boolean;
  excludeFromAutoAssign: boolean;
}

export interface AssignmentCountDto {
  id: string;
  name: string;
  count: number;
  excludeFromAutoAssign: boolean;
  assignedDates?: { date: string; groupNumber: number }[];
  upcomingDates?: { date: string; groupNumber: number }[];
}

export interface AssignmentCountsResult {
  fiscalYear: number;
  summary: {
    max: { count: number; memberName: string };
    min: { count: number; memberName: string };
    average: number;
  };
  members: AssignmentCountDto[];
  unassignedWeeks: number;
}

export interface HistoryEntryDto {
  id: number;
  createdAt: string;
  action: string;
  source: 'web' | 'mcp' | 'system';
  summary: {
    members: number;
    schedules: number;
    assignments: number;
  };
}

export interface HistoryAssignmentDiff {
  type: 'added' | 'removed' | 'changed';
  date: string;
  groupNumber: number;
  isSplitClass: boolean;
  splitType: SplitType | null;
  beforeMembers: string[];
  afterMembers: string[];
  addedMembers: string[];
  removedMembers: string[];
}

export interface HistoryFieldChange {
  field: string;
  before: string | number | boolean | null;
  after: string | number | boolean | null;
}

export interface HistoryScheduleDiff {
  type: 'added' | 'removed' | 'changed';
  date: string;
  changes: HistoryFieldChange[];
}

export interface HistoryMemberDiff {
  type: 'added' | 'removed' | 'changed';
  memberId: string;
  memberName: string;
  changes: HistoryFieldChange[];
}

export interface HistoryUnavailabilityDiff {
  type: 'added' | 'removed' | 'changed';
  memberId: string;
  memberName: string;
  before: { startDate: string; endDate: string; reason: string } | null;
  after: { startDate: string; endDate: string; reason: string } | null;
}

export interface HistoryDiff {
  assignments: HistoryAssignmentDiff[];
  schedules: HistoryScheduleDiff[];
  members: HistoryMemberDiff[];
  unavailabilities: HistoryUnavailabilityDiff[];
  totalChanges: number;
}

export interface HistoryDetailDto extends HistoryEntryDto {
  comparedTo: 'next_snapshot' | 'current';
  nextSnapshotId: number | null;
  diff: HistoryDiff;
}

export interface RestoreSnapshotResult {
  restoredId: number;
  backupId: number;
  summary: {
    members: number;
    schedules: number;
    assignments: number;
  };
}
