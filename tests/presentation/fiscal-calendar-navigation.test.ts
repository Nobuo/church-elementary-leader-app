import { describe, expect, it } from 'vitest';
import {
  FISCAL_MONTHS,
  canStepFiscalYearMonth,
  formatFiscalCalendarLabel,
  getAdjacentMonth,
  getCalendarYear,
  stepFiscalYearMonth,
} from '../../frontend/src/lib/date';

describe('stepFiscalYearMonth', () => {
  it('advances from December to January within the same fiscal year (next calendar year)', () => {
    const next = stepFiscalYearMonth(2026, 12, 1);

    expect(next).toEqual({ fiscalYear: 2026, month: 1 });
    expect(getCalendarYear(next.fiscalYear, next.month)).toBe(2027);
  });

  it('steps back from January to December within the same fiscal year', () => {
    const prev = stepFiscalYearMonth(2026, 1, -1);

    expect(prev).toEqual({ fiscalYear: 2026, month: 12 });
    expect(getCalendarYear(prev.fiscalYear, prev.month)).toBe(2026);
  });

  it('advances from March to next fiscal year April', () => {
    const next = stepFiscalYearMonth(2026, 3, 1);

    expect(next).toEqual({ fiscalYear: 2027, month: 4 });
    expect(getCalendarYear(next.fiscalYear, next.month)).toBe(2027);
  });

  it('steps back from April to previous fiscal year March', () => {
    const prev = stepFiscalYearMonth(2027, 4, -1);

    expect(prev).toEqual({ fiscalYear: 2026, month: 3 });
    expect(getCalendarYear(prev.fiscalYear, prev.month)).toBe(2027);
  });

  it('maintains calendar-month continuity across all 12 fiscal months in both directions', () => {
    for (const month of FISCAL_MONTHS) {
      for (const delta of [-1, 1] as const) {
        const next = stepFiscalYearMonth(2026, month, delta);
        const expectedCal = getAdjacentMonth(getCalendarYear(2026, month), month, delta);

        expect(getCalendarYear(next.fiscalYear, next.month)).toBe(expectedCal.year);
        expect(next.month).toBe(expectedCal.month);
      }
    }
  });

  it('completes a full 12-month round trip across a fiscal year', () => {
    let cur = { fiscalYear: 2026, month: 4 };
    const visitedMonths: number[] = [];

    for (let i = 0; i < 12; i++) {
      visitedMonths.push(cur.month);
      cur = stepFiscalYearMonth(cur.fiscalYear, cur.month, 1);
    }

    expect(visitedMonths).toEqual([...FISCAL_MONTHS]);
    expect(cur).toEqual({ fiscalYear: 2027, month: 4 });

    for (let i = 0; i < 12; i++) {
      cur = stepFiscalYearMonth(cur.fiscalYear, cur.month, -1);
    }

    expect(cur).toEqual({ fiscalYear: 2026, month: 4 });
  });
});

describe('canStepFiscalYearMonth', () => {
  it('disables stepping before the earliest selectable fiscal year April', () => {
    expect(canStepFiscalYearMonth(2025, 4, -1, 2025, 2027)).toBe(false);
    expect(canStepFiscalYearMonth(2025, 4, 1, 2025, 2027)).toBe(true);
    expect(canStepFiscalYearMonth(2025, 5, -1, 2025, 2027)).toBe(true);
  });

  it('disables stepping past the latest selectable fiscal year March', () => {
    expect(canStepFiscalYearMonth(2027, 3, 1, 2025, 2027)).toBe(false);
    expect(canStepFiscalYearMonth(2027, 3, -1, 2025, 2027)).toBe(true);
    expect(canStepFiscalYearMonth(2027, 2, 1, 2025, 2027)).toBe(true);
  });

  it('allows crossing fiscal year boundaries inside the selectable range', () => {
    expect(canStepFiscalYearMonth(2026, 3, 1, 2025, 2027)).toBe(true);
    expect(canStepFiscalYearMonth(2026, 4, -1, 2025, 2027)).toBe(true);
    expect(canStepFiscalYearMonth(2026, 12, 1, 2025, 2027)).toBe(true);
  });
});

describe('formatFiscalCalendarLabel', () => {
  it('formats fiscal year and calendar year/month in Japanese', () => {
    expect(formatFiscalCalendarLabel(2026, 12, 'ja')).toBe('2026年度・2026年12月');
    expect(formatFiscalCalendarLabel(2026, 1, 'ja')).toBe('2026年度・2027年1月');
    expect(formatFiscalCalendarLabel(2026, 3, 'ja')).toBe('2026年度・2027年3月');
    expect(formatFiscalCalendarLabel(2027, 4, 'ja')).toBe('2027年度・2027年4月');
  });

  it('formats fiscal year and calendar year/month in English', () => {
    expect(formatFiscalCalendarLabel(2026, 12, 'en')).toBe('FY2026 · Dec 2026');
    expect(formatFiscalCalendarLabel(2026, 1, 'en')).toBe('FY2026 · Jan 2027');
    expect(formatFiscalCalendarLabel(2026, 3, 'en')).toBe('FY2026 · Mar 2027');
    expect(formatFiscalCalendarLabel(2027, 4, 'en')).toBe('FY2027 · Apr 2027');
  });
});
