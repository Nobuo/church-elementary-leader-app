import { describe, expect, it } from 'vitest';
import {
  detectFullCalendarMonth,
  formatUnavailablePeriodLabel,
  formatUnavailableWeeksLabel,
  monthToDateRange,
} from '../../frontend/src/features/members/unavailability-format';

describe('unavailability-format helpers', () => {
  it('converts YYYY-MM into month start and end dates', () => {
    expect(monthToDateRange('2027-01')).toEqual({
      startDate: '2027-01-01',
      endDate: '2027-01-31',
    });
    expect(monthToDateRange('2028-02')).toEqual({
      startDate: '2028-02-01',
      endDate: '2028-02-29',
    });
    expect(monthToDateRange('2027-00')).toBeNull();
  });

  it('detects full calendar months accurately', () => {
    expect(detectFullCalendarMonth('2027-01-01', '2027-01-31')).toEqual({ year: 2027, month: 1 });
    expect(detectFullCalendarMonth('2027-01-01', '2027-01-15')).toBeNull();
    expect(detectFullCalendarMonth('2027-01-01', '2027-02-28')).toBeNull();
  });

  it('formats full-month, single-day, and custom ranges in ja and en', () => {
    expect(
      formatUnavailablePeriodLabel(
        { startDate: '2027-01-01', endDate: '2027-01-31', reason: '帰省' },
        'ja',
      ),
    ).toBe('2027年1月 (帰省)');
    expect(
      formatUnavailablePeriodLabel(
        { startDate: '2027-01-01', endDate: '2027-01-31', reason: 'Travel' },
        'en',
      ),
    ).toBe('Jan 2027 (Travel)');
    expect(
      formatUnavailablePeriodLabel(
        { startDate: '2027-01-17', endDate: '2027-01-17', reason: '' },
        'ja',
      ),
    ).toBe('2027-01-17');
    expect(
      formatUnavailablePeriodLabel(
        { startDate: '2027-01-10', endDate: '2027-01-24', reason: '出張' },
        'ja',
      ),
    ).toBe('2027-01-10 ~ 2027-01-24 (出張)');
  });

  it('formats recurring unavailable Sundays in ja and en', () => {
    expect(formatUnavailableWeeksLabel([], 'ja')).toBe('');
    expect(formatUnavailableWeeksLabel([3], 'ja')).toBe('毎月 第3日曜不可');
    expect(formatUnavailableWeeksLabel([4, 3, 3], 'ja')).toBe('毎月 第3・第4日曜不可');
    expect(formatUnavailableWeeksLabel([3], 'en')).toBe('Off: 3rd Sun');
    expect(formatUnavailableWeeksLabel([1, 4], 'en')).toBe('Off: 1st, 4th Sun');
  });
});
