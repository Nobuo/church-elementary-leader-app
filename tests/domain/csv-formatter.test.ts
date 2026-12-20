import { describe, it, expect } from 'vitest';
import { Member } from '@domain/entities/member';
import { Schedule } from '@domain/entities/schedule';
import { Assignment } from '@domain/entities/assignment';
import { Gender } from '@domain/value-objects/gender';
import { Language } from '@domain/value-objects/language';
import { GradeGroup } from '@domain/value-objects/grade-group';
import { MemberType } from '@domain/value-objects/member-type';
import { MemberId, createScheduleId } from '@shared/types';
import { formatCsv } from '@domain/services/csv-formatter';

function makeMember(
  name: string,
  overrides: Partial<Parameters<typeof Member.create>[0]> = {},
): Member {
  const result = Member.create({
    name,
    gender: Gender.MALE,
    language: Language.JAPANESE,
    gradeGroup: GradeGroup.UPPER,
    memberType: MemberType.PARENT_SINGLE,
    sameGenderOnly: false,
    spouseId: null,
    availableDates: null,
    ...overrides,
  });
  if (!result.ok) throw new Error(`Failed to create member ${name}`);
  return result.value;
}

function makeSchedule(
  date: string,
  opts: {
    isEvent?: boolean;
    isSplitClass?: boolean;
    eventNameJa?: string | null;
    eventNameEn?: string | null;
    leaderCount?: 3 | 4;
  } = {},
): Schedule {
  return Schedule.reconstruct({
    id: createScheduleId(),
    date,
    isExcluded: false,
    isEvent: opts.isEvent ?? false,
    isEbt: false,
    isSplitClass: opts.isSplitClass ?? false,
    splitType: null,
    eventNameJa: opts.eventNameJa ?? null,
    eventNameEn: opts.eventNameEn ?? null,
    leaderCount: opts.leaderCount ?? 3,
    year: 2025,
  });
}

describe('formatCsv', () => {
  it('outputs BOM and correct headers (ja)', () => {
    const csv = formatCsv([], [], new Map(), 'ja');
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('日付,イベント日,分級,グループ番号');
  });

  it('outputs correct headers (en)', () => {
    const csv = formatCsv([], [], new Map(), 'en');
    expect(csv).toContain(
      'Date,Event Day,Split Class,Group,Member 1,Member 1 Language,Member 2,Member 2 Language,Member 3,Member 3 Language',
    );
  });

  it('outputs TRUE for event day with no name', () => {
    const m1 = makeMember('Alice');
    const m2 = makeMember('Bob');
    const schedule = makeSchedule('2026-03-01', { isEvent: true });
    const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);
    const members = new Map<MemberId, Member>([
      [m1.id, m1],
      [m2.id, m2],
    ]);

    const csv = formatCsv([assignment], [schedule], members, 'en');
    const dataLine = csv.split('\n')[1];
    expect(dataLine).toContain('TRUE,FALSE'); // isEvent=TRUE、isSplitClass=FALSE
  });

  it('outputs event name in ja for event day', () => {
    const m1 = makeMember('Alice');
    const m2 = makeMember('Bob');
    const schedule = makeSchedule('2026-03-01', { isEvent: true, eventNameJa: 'クリスマス会' });
    const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);
    const members = new Map<MemberId, Member>([
      [m1.id, m1],
      [m2.id, m2],
    ]);

    const csv = formatCsv([assignment], [schedule], members, 'ja');
    const dataLine = csv.split('\n')[1];
    expect(dataLine).toContain('クリスマス会');
  });

  it('outputs event name in en for event day', () => {
    const m1 = makeMember('Alice');
    const m2 = makeMember('Bob');
    const schedule = makeSchedule('2026-03-01', { isEvent: true, eventNameEn: 'Christmas' });
    const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);
    const members = new Map<MemberId, Member>([
      [m1.id, m1],
      [m2.id, m2],
    ]);

    const csv = formatCsv([assignment], [schedule], members, 'en');
    const dataLine = csv.split('\n')[1];
    expect(dataLine).toContain('Christmas');
  });

  it('outputs TRUE for split-class day', () => {
    const m1 = makeMember('Alice');
    const m2 = makeMember('Bob');
    const schedule = makeSchedule('2026-03-01', { isSplitClass: true });
    const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);
    const members = new Map<MemberId, Member>([
      [m1.id, m1],
      [m2.id, m2],
    ]);

    const csv = formatCsv([assignment], [schedule], members, 'en');
    const dataLine = csv.split('\n')[1];
    expect(dataLine).toContain('FALSE,TRUE'); // isEvent=FALSE、isSplitClass=TRUE
  });

  it('outputs FALSE for normal day', () => {
    const m1 = makeMember('Alice');
    const m2 = makeMember('Bob');
    const schedule = makeSchedule('2026-03-01');
    const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);
    const members = new Map<MemberId, Member>([
      [m1.id, m1],
      [m2.id, m2],
    ]);

    const csv = formatCsv([assignment], [schedule], members, 'en');
    const dataLine = csv.split('\n')[1];
    expect(dataLine).toContain('FALSE,FALSE');
  });

  it('escapes member names containing commas', () => {
    const m1 = makeMember('Last, First');
    const m2 = makeMember('Bob');
    const schedule = makeSchedule('2026-03-01');
    const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);
    const members = new Map<MemberId, Member>([
      [m1.id, m1],
      [m2.id, m2],
    ]);

    const csv = formatCsv([assignment], [schedule], members, 'en');
    expect(csv).toContain('"Last, First"');
  });

  it('escapes member names containing double quotes', () => {
    const m1 = makeMember('Nick "The" Name');
    const m2 = makeMember('Bob');
    const schedule = makeSchedule('2026-03-01');
    const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);
    const members = new Map<MemberId, Member>([
      [m1.id, m1],
      [m2.id, m2],
    ]);

    const csv = formatCsv([assignment], [schedule], members, 'en');
    expect(csv).toContain('"Nick ""The"" Name"');
  });

  it('outputs 3 members for combined day assignment', () => {
    const m1 = makeMember('Alice');
    const m2 = makeMember('Bob');
    const m3 = makeMember('Charlie');
    const schedule = makeSchedule('2026-03-01');
    const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id, m3.id]);
    const members = new Map<MemberId, Member>([
      [m1.id, m1],
      [m2.id, m2],
      [m3.id, m3],
    ]);

    const csv = formatCsv([assignment], [schedule], members, 'en');
    const dataLine = csv.split('\n')[1];
    expect(dataLine).toContain('Alice');
    expect(dataLine).toContain('Bob');
    expect(dataLine).toContain('Charlie');
  });

  it('leaves member 3 columns empty for 2-member assignment', () => {
    const m1 = makeMember('Alice');
    const m2 = makeMember('Bob');
    const schedule = makeSchedule('2026-03-01', { isSplitClass: true });
    const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);
    const members = new Map<MemberId, Member>([
      [m1.id, m1],
      [m2.id, m2],
    ]);

    const csv = formatCsv([assignment], [schedule], members, 'en');
    const dataLine = csv.split('\n')[1];
    const fields = dataLine.split(',');
    // 最後の2項目（メンバー4の名前と言語）は空になるはず
    expect(fields[fields.length - 1]).toBe('');
    expect(fields[fields.length - 2]).toBe('');
  });

  it('outputs 4 members for 4-leader combined day assignment', () => {
    const m1 = makeMember('Alice');
    const m2 = makeMember('Bob');
    const m3 = makeMember('Charlie');
    const m4 = makeMember('Diana');
    const schedule = makeSchedule('2026-03-01', { isEvent: true, leaderCount: 4 });
    const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id, m3.id, m4.id]);
    const members = new Map<MemberId, Member>([
      [m1.id, m1],
      [m2.id, m2],
      [m3.id, m3],
      [m4.id, m4],
    ]);

    const csv = formatCsv([assignment], [schedule], members, 'en');
    const dataLine = csv.split('\n')[1];
    expect(dataLine).toContain('Alice');
    expect(dataLine).toContain('Bob');
    expect(dataLine).toContain('Charlie');
    expect(dataLine).toContain('Diana');
  });
});
