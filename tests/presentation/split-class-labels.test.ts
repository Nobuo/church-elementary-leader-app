import { describe, expect, it } from 'vitest';
import {
  formatAssignmentGroupLabel,
  formatSplitClassBadgeLabel,
  getSplitGroupGradeRange,
  resolveSplitType,
} from '../../frontend/src/features/assignments/split-class-labels';
import { translateMessage } from '../../frontend/src/lib/i18n';
import type { AppLang } from '../../frontend/src/types/api';

const makeTranslator =
  (lang: AppLang) =>
  (key: Parameters<typeof translateMessage>[1], params?: Record<string, string | number>) =>
    translateMessage(lang, key, params);

describe('resolveSplitType', () => {
  it('returns senior_discussion when explicitly set', () => {
    expect(resolveSplitType('senior_discussion')).toBe('senior_discussion');
  });

  it('returns standard for standard, null, or undefined', () => {
    expect(resolveSplitType('standard')).toBe('standard');
    expect(resolveSplitType(null)).toBe('standard');
    expect(resolveSplitType(undefined)).toBe('standard');
  });
});

describe('formatSplitClassBadgeLabel', () => {
  it('formats standard and senior_discussion split ranges in Japanese', () => {
    const t = makeTranslator('ja');

    expect(formatSplitClassBadgeLabel('standard', t)).toBe('分級あり 1~3年 / 4~6年');
    expect(formatSplitClassBadgeLabel('senior_discussion', t)).toBe('分級あり 1~4年 / 5~6年');
    expect(formatSplitClassBadgeLabel(null, t)).toBe('分級あり 1~3年 / 4~6年');
    expect(formatSplitClassBadgeLabel(undefined, t)).toBe('分級あり 1~3年 / 4~6年');
  });

  it('formats standard and senior_discussion split ranges in English', () => {
    const t = makeTranslator('en');

    expect(formatSplitClassBadgeLabel('standard', t)).toBe('Split Class: Grades 1-3 / 4-6');
    expect(formatSplitClassBadgeLabel('senior_discussion', t)).toBe(
      'Split Class: Grades 1-4 / 5-6',
    );
    expect(formatSplitClassBadgeLabel(null, t)).toBe('Split Class: Grades 1-3 / 4-6');
  });
});

describe('getSplitGroupGradeRange', () => {
  it('returns target grade ranges for UPPER and LOWER groups', () => {
    const tJa = makeTranslator('ja');
    const tEn = makeTranslator('en');

    expect(getSplitGroupGradeRange('UPPER', 'standard', tJa)).toBe('4~6年');
    expect(getSplitGroupGradeRange('LOWER', 'standard', tJa)).toBe('1~3年');
    expect(getSplitGroupGradeRange('UPPER', 'senior_discussion', tJa)).toBe('5~6年');
    expect(getSplitGroupGradeRange('LOWER', 'senior_discussion', tJa)).toBe('1~4年');

    expect(getSplitGroupGradeRange('UPPER', 'standard', tEn)).toBe('Grades 4-6');
    expect(getSplitGroupGradeRange('LOWER', 'standard', tEn)).toBe('Grades 1-3');
    expect(getSplitGroupGradeRange('UPPER', 'senior_discussion', tEn)).toBe('Grades 5-6');
    expect(getSplitGroupGradeRange('LOWER', 'senior_discussion', tEn)).toBe('Grades 1-4');
  });

  it('returns null for non-split gradeGroup values', () => {
    const t = makeTranslator('ja');
    expect(getSplitGroupGradeRange('MIXED', 'standard', t)).toBeNull();
  });
});

describe('formatAssignmentGroupLabel', () => {
  it('includes target grade ranges in group headings on split-class days (ja)', () => {
    const t = makeTranslator('ja');

    expect(
      formatAssignmentGroupLabel(
        { groupNumber: 1, gradeGroup: 'UPPER', isSplitClass: true, splitType: 'standard' },
        t,
      ),
    ).toBe('グループ 1 (高・4~6年)');
    expect(
      formatAssignmentGroupLabel(
        { groupNumber: 2, gradeGroup: 'LOWER', isSplitClass: true, splitType: 'standard' },
        t,
      ),
    ).toBe('グループ 2 (低・1~3年)');

    expect(
      formatAssignmentGroupLabel(
        {
          groupNumber: 1,
          gradeGroup: 'UPPER',
          isSplitClass: true,
          splitType: 'senior_discussion',
        },
        t,
      ),
    ).toBe('グループ 1 (高・5~6年)');
    expect(
      formatAssignmentGroupLabel(
        {
          groupNumber: 2,
          gradeGroup: 'LOWER',
          isSplitClass: true,
          splitType: 'senior_discussion',
        },
        t,
      ),
    ).toBe('グループ 2 (低・1~4年)');
  });

  it('falls back to standard grade ranges when splitType is null on split-class days', () => {
    const t = makeTranslator('ja');

    expect(
      formatAssignmentGroupLabel(
        { groupNumber: 1, gradeGroup: 'UPPER', isSplitClass: true, splitType: null },
        t,
      ),
    ).toBe('グループ 1 (高・4~6年)');
    expect(
      formatAssignmentGroupLabel(
        { groupNumber: 2, gradeGroup: 'LOWER', isSplitClass: true, splitType: null },
        t,
      ),
    ).toBe('グループ 2 (低・1~3年)');
  });

  it('includes target grade ranges in group headings on split-class days (en)', () => {
    const t = makeTranslator('en');

    expect(
      formatAssignmentGroupLabel(
        { groupNumber: 1, gradeGroup: 'UPPER', isSplitClass: true, splitType: 'standard' },
        t,
      ),
    ).toBe('Group 1 (U: Grades 4-6)');
    expect(
      formatAssignmentGroupLabel(
        { groupNumber: 2, gradeGroup: 'LOWER', isSplitClass: true, splitType: 'standard' },
        t,
      ),
    ).toBe('Group 2 (L: Grades 1-3)');

    expect(
      formatAssignmentGroupLabel(
        {
          groupNumber: 1,
          gradeGroup: 'UPPER',
          isSplitClass: true,
          splitType: 'senior_discussion',
        },
        t,
      ),
    ).toBe('Group 1 (U: Grades 5-6)');
    expect(
      formatAssignmentGroupLabel(
        {
          groupNumber: 2,
          gradeGroup: 'LOWER',
          isSplitClass: true,
          splitType: 'senior_discussion',
        },
        t,
      ),
    ).toBe('Group 2 (L: Grades 1-4)');
  });

  it('returns leaders label for MIXED combined groups', () => {
    expect(
      formatAssignmentGroupLabel(
        { groupNumber: 1, gradeGroup: 'MIXED', isSplitClass: false, splitType: null },
        makeTranslator('ja'),
      ),
    ).toBe('リーダー');
    expect(
      formatAssignmentGroupLabel(
        { groupNumber: 1, gradeGroup: 'MIXED', isSplitClass: true, splitType: 'standard' },
        makeTranslator('ja'),
      ),
    ).toBe('リーダー');
    expect(
      formatAssignmentGroupLabel(
        { groupNumber: 1, gradeGroup: 'MIXED', isSplitClass: false, splitType: null },
        makeTranslator('en'),
      ),
    ).toBe('Leaders');
  });

  it('omits split grade ranges when schedule is not a split-class day', () => {
    expect(
      formatAssignmentGroupLabel(
        { groupNumber: 1, gradeGroup: 'UPPER', isSplitClass: false, splitType: null },
        makeTranslator('ja'),
      ),
    ).toBe('グループ 1 (高)');
    expect(
      formatAssignmentGroupLabel(
        { groupNumber: 2, gradeGroup: 'LOWER', isSplitClass: false, splitType: null },
        makeTranslator('en'),
      ),
    ).toBe('Group 2 (L)');
  });
});
