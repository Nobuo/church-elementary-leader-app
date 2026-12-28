import { describe, it, expect } from 'vitest';
import { Member } from '@domain/entities/member';
import { Schedule, SplitType } from '@domain/entities/schedule';
import { Assignment } from '@domain/entities/assignment';
import { Gender } from '@domain/value-objects/gender';
import { Language } from '@domain/value-objects/language';
import { GradeGroup } from '@domain/value-objects/grade-group';
import { MemberType } from '@domain/value-objects/member-type';
import { MemberId, createScheduleId } from '@shared/types';
import {
  formatLineMessage,
  JUNIOR_LEADER_SHEET_URL,
} from '@domain/services/line-message-formatter';

function makeMember(
  name: string,
  overrides: Partial<Parameters<typeof Member.create>[0]> = {},
): Member {
  const result = Member.create({
    name,
    gender: Gender.MALE,
    language: Language.BOTH,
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
    isExcluded?: boolean;
    isEvent?: boolean;
    isEbt?: boolean;
    isSplitClass?: boolean;
    splitType?: SplitType | null;
    eventNameJa?: string | null;
    eventNameEn?: string | null;
    noteJa?: string | null;
    noteEn?: string | null;
    leaderCount?: 3 | 4;
  } = {},
): Schedule {
  return Schedule.reconstruct({
    id: createScheduleId(),
    date,
    isExcluded: opts.isExcluded ?? false,
    isEvent: opts.isEvent ?? false,
    isEbt: opts.isEbt ?? false,
    isSplitClass: opts.isSplitClass ?? false,
    splitType: opts.splitType ?? null,
    eventNameJa: opts.eventNameJa ?? null,
    eventNameEn: opts.eventNameEn ?? null,
    noteJa: opts.noteJa ?? null,
    noteEn: opts.noteEn ?? null,
    leaderCount: opts.leaderCount ?? 3,
    year: 2025,
  });
}

describe('formatLineMessage', () => {
  describe('combined day (no split class)', () => {
    it('displays member names without group label (ja)', () => {
      const m1 = makeMember('Alice');
      const m2 = makeMember('Bob');
      const m3 = makeMember('Charlie');
      const schedule = makeSchedule('2026-03-01');
      const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id, m3.id]);

      const members = new Map<MemberId, Member>();
      members.set(m1.id, m1);
      members.set(m2.id, m2);
      members.set(m3.id, m3);

      const result = formatLineMessage([assignment], [schedule], members, 2026, 3, 'ja');
      expect(result).toContain('Alice・Bob・Charlie');
      expect(result).not.toContain('グループ');
    });

    it('displays 4 members for 4-leader combined day (ja)', () => {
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

      const result = formatLineMessage([assignment], [schedule], members, 2026, 3, 'ja');
      expect(result).toContain('  Alice・Bob・Charlie・Diana');
    });

    it('displays (未定) for 4th vacant slot when 3 of 4 are assigned (ja)', () => {
      const m1 = makeMember('Alice');
      const m2 = makeMember('Bob');
      const m3 = makeMember('Charlie');
      const schedule = makeSchedule('2026-03-01', { leaderCount: 4 });
      const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id, m3.id]);

      const members = new Map<MemberId, Member>([
        [m1.id, m1],
        [m2.id, m2],
        [m3.id, m3],
      ]);

      const result = formatLineMessage([assignment], [schedule], members, 2026, 3, 'ja');
      expect(result).toContain('  Alice・Bob・Charlie・(未定)');
    });

    it('displays member names without group label (en)', () => {
      const m1 = makeMember('Alice');
      const m2 = makeMember('Bob');
      const m3 = makeMember('Charlie');
      const schedule = makeSchedule('2026-03-01');
      const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id, m3.id]);

      const members = new Map<MemberId, Member>();
      members.set(m1.id, m1);
      members.set(m2.id, m2);
      members.set(m3.id, m3);

      const result = formatLineMessage([assignment], [schedule], members, 2026, 3, 'en');
      expect(result).toContain('Alice & Bob & Charlie');
      expect(result).not.toContain('Group');
    });

    it('shows event name in ja when eventNameJa is set', () => {
      const m1 = makeMember('Alice');
      const m2 = makeMember('Bob');
      const schedule = makeSchedule('2026-03-01', { isEvent: true, eventNameJa: 'クリスマス会' });
      const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);

      const members = new Map<MemberId, Member>();
      members.set(m1.id, m1);
      members.set(m2.id, m2);

      const result = formatLineMessage([assignment], [schedule], members, 2026, 3, 'ja');
      expect(result).toContain('🎉 クリスマス会');
    });

    it('shows event name in en when eventNameEn is set', () => {
      const m1 = makeMember('Alice');
      const m2 = makeMember('Bob');
      const schedule = makeSchedule('2026-03-01', { isEvent: true, eventNameEn: 'Christmas' });
      const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);

      const members = new Map<MemberId, Member>();
      members.set(m1.id, m1);
      members.set(m2.id, m2);

      const result = formatLineMessage([assignment], [schedule], members, 2026, 3, 'en');
      expect(result).toContain('🎉 Christmas');
    });

    it('falls back to other language name (ja -> en)', () => {
      const m1 = makeMember('Alice');
      const m2 = makeMember('Bob');
      const schedule = makeSchedule('2026-03-01', { isEvent: true, eventNameEn: 'Christmas' });
      const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);

      const members = new Map<MemberId, Member>();
      members.set(m1.id, m1);
      members.set(m2.id, m2);

      const result = formatLineMessage([assignment], [schedule], members, 2026, 3, 'ja');
      expect(result).toContain('🎉 Christmas');
    });

    it('falls back to other language name (en -> ja)', () => {
      const m1 = makeMember('Alice');
      const m2 = makeMember('Bob');
      const schedule = makeSchedule('2026-03-01', { isEvent: true, eventNameJa: 'クリスマス会' });
      const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);

      const members = new Map<MemberId, Member>();
      members.set(m1.id, m1);
      members.set(m2.id, m2);

      const result = formatLineMessage([assignment], [schedule], members, 2026, 3, 'en');
      expect(result).toContain('🎉 クリスマス会');
    });

    it('shows default label when both names are null (ja)', () => {
      const m1 = makeMember('Alice');
      const m2 = makeMember('Bob');
      const schedule = makeSchedule('2026-03-01', { isEvent: true });
      const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);

      const members = new Map<MemberId, Member>();
      members.set(m1.id, m1);
      members.set(m2.id, m2);

      const result = formatLineMessage([assignment], [schedule], members, 2026, 3, 'ja');
      expect(result).toContain('🎉 イベント日');
    });

    it('shows default label when both names are null (en)', () => {
      const m1 = makeMember('Alice');
      const m2 = makeMember('Bob');
      const schedule = makeSchedule('2026-03-01', { isEvent: true });
      const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);

      const members = new Map<MemberId, Member>();
      members.set(m1.id, m1);
      members.set(m2.id, m2);

      const result = formatLineMessage([assignment], [schedule], members, 2026, 3, 'en');
      expect(result).toContain('🎉 Event Day');
    });

    it('does not include any tags on normal days', () => {
      const m1 = makeMember('Alice');
      const m2 = makeMember('Bob', { gradeGroup: GradeGroup.LOWER });
      const schedule = makeSchedule('2026-03-01');
      const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);

      const members = new Map<MemberId, Member>();
      members.set(m1.id, m1);
      members.set(m2.id, m2);

      const result = formatLineMessage([assignment], [schedule], members, 2026, 3, 'ja');
      expect(result).not.toContain('🎉');
      expect(result).not.toContain('📚');
    });

    it('shows EBT tag on EBT days', () => {
      const m1 = makeMember('Alice');
      const m2 = makeMember('Bob');
      const schedule = makeSchedule('2026-03-01', { isEbt: true });
      const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);

      const members = new Map<MemberId, Member>();
      members.set(m1.id, m1);
      members.set(m2.id, m2);

      const result = formatLineMessage([assignment], [schedule], members, 2026, 3, 'ja');
      expect(result).toContain(' EBT');
    });

    it('shows event and EBT tags together when both are set', () => {
      const m1 = makeMember('Alice');
      const m2 = makeMember('Bob');
      const schedule = makeSchedule('2026-03-01', {
        isEvent: true,
        isEbt: true,
        eventNameJa: '特別礼拝',
      });
      const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);

      const members = new Map<MemberId, Member>();
      members.set(m1.id, m1);
      members.set(m2.id, m2);

      const result = formatLineMessage([assignment], [schedule], members, 2026, 3, 'ja');
      expect(result).toContain('🎉 特別礼拝');
      expect(result).toContain(' EBT');
    });
  });

  describe('standard split class (1~3 / 4~6)', () => {
    it('shows split tag and grade labels (ja)', () => {
      const m1 = makeMember('Alice');
      const m2 = makeMember('Bob');
      const m3 = makeMember('Charlie', { gradeGroup: GradeGroup.LOWER });
      const m4 = makeMember('Diana', { gradeGroup: GradeGroup.LOWER });
      const schedule = makeSchedule('2026-03-01', { isSplitClass: true, splitType: 'standard' });
      const upperAssignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);
      const lowerAssignment = Assignment.create(schedule.id, 2, [m3.id, m4.id]);

      const members = new Map<MemberId, Member>();
      members.set(m1.id, m1);
      members.set(m2.id, m2);
      members.set(m3.id, m3);
      members.set(m4.id, m4);

      const result = formatLineMessage(
        [upperAssignment, lowerAssignment],
        [schedule],
        members,
        2026,
        3,
        'ja',
      );
      expect(result).toContain('📚 1~3年と4~6年に分けてクラス');
      expect(result).toContain('1~3年: Charlie・Diana');
      expect(result).toContain('4~6年: Alice・Bob');
    });

    it('shows split tag and grade labels (en)', () => {
      const m1 = makeMember('Alice');
      const m2 = makeMember('Bob');
      const m3 = makeMember('Charlie', { gradeGroup: GradeGroup.LOWER });
      const m4 = makeMember('Diana', { gradeGroup: GradeGroup.LOWER });
      const schedule = makeSchedule('2026-03-01', { isSplitClass: true, splitType: 'standard' });
      const upperAssignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);
      const lowerAssignment = Assignment.create(schedule.id, 2, [m3.id, m4.id]);

      const members = new Map<MemberId, Member>();
      members.set(m1.id, m1);
      members.set(m2.id, m2);
      members.set(m3.id, m3);
      members.set(m4.id, m4);

      const result = formatLineMessage(
        [upperAssignment, lowerAssignment],
        [schedule],
        members,
        2026,
        3,
        'en',
      );
      expect(result).toContain('📚 Split: Grades 1-3 & Grades 4-6');
      expect(result).toContain('Grades 1-3: Charlie & Diana');
      expect(result).toContain('Grades 4-6: Alice & Bob');
    });

    it('shows lower grade group first', () => {
      const m1 = makeMember('Upper1');
      const m2 = makeMember('Upper2');
      const m3 = makeMember('Lower1', { gradeGroup: GradeGroup.LOWER });
      const m4 = makeMember('Lower2', { gradeGroup: GradeGroup.LOWER });
      const schedule = makeSchedule('2026-03-01', { isSplitClass: true, splitType: 'standard' });
      const upperAssignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);
      const lowerAssignment = Assignment.create(schedule.id, 2, [m3.id, m4.id]);

      const members = new Map<MemberId, Member>();
      members.set(m1.id, m1);
      members.set(m2.id, m2);
      members.set(m3.id, m3);
      members.set(m4.id, m4);

      const result = formatLineMessage(
        [upperAssignment, lowerAssignment],
        [schedule],
        members,
        2026,
        3,
        'ja',
      );
      const lowerIdx = result.indexOf('1~3年:');
      const upperIdx = result.indexOf('4~6年:');
      expect(lowerIdx).toBeLessThan(upperIdx);
    });
  });

  describe('senior discussion split class (1~4 / 5~6)', () => {
    it('shows split tag and grade labels (ja)', () => {
      const m1 = makeMember('Alice');
      const m2 = makeMember('Bob');
      const m3 = makeMember('Charlie', { gradeGroup: GradeGroup.LOWER });
      const m4 = makeMember('Diana', { gradeGroup: GradeGroup.LOWER });
      const schedule = makeSchedule('2026-03-01', {
        isSplitClass: true,
        splitType: 'senior_discussion',
      });
      const upperAssignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);
      const lowerAssignment = Assignment.create(schedule.id, 2, [m3.id, m4.id]);

      const members = new Map<MemberId, Member>();
      members.set(m1.id, m1);
      members.set(m2.id, m2);
      members.set(m3.id, m3);
      members.set(m4.id, m4);

      const result = formatLineMessage(
        [upperAssignment, lowerAssignment],
        [schedule],
        members,
        2026,
        3,
        'ja',
      );
      expect(result).toContain('📚 1~4年のクラスと、5~6年生が心の話を話すクラス');
      expect(result).toContain('1~4年: Charlie・Diana');
      expect(result).toContain('5~6年生: Alice・Bob');
    });

    it('shows split tag and grade labels (en)', () => {
      const m1 = makeMember('Alice');
      const m2 = makeMember('Bob');
      const m3 = makeMember('Charlie', { gradeGroup: GradeGroup.LOWER });
      const m4 = makeMember('Diana', { gradeGroup: GradeGroup.LOWER });
      const schedule = makeSchedule('2026-03-01', {
        isSplitClass: true,
        splitType: 'senior_discussion',
      });
      const upperAssignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);
      const lowerAssignment = Assignment.create(schedule.id, 2, [m3.id, m4.id]);

      const members = new Map<MemberId, Member>();
      members.set(m1.id, m1);
      members.set(m2.id, m2);
      members.set(m3.id, m3);
      members.set(m4.id, m4);

      const result = formatLineMessage(
        [upperAssignment, lowerAssignment],
        [schedule],
        members,
        2026,
        3,
        'en',
      );
      expect(result).toContain('📚 Split: Grades 1-4 & Grades 5-6 (discussion)');
      expect(result).toContain('Grades 1-4: Charlie & Diana');
      expect(result).toContain('Grades 5-6: Alice & Bob');
    });
  });

  describe('splitType=null fallback', () => {
    it('falls back to standard when splitType is null (ja)', () => {
      const m1 = makeMember('Alice');
      const m2 = makeMember('Bob');
      const m3 = makeMember('Charlie', { gradeGroup: GradeGroup.LOWER });
      const m4 = makeMember('Diana', { gradeGroup: GradeGroup.LOWER });
      const schedule = makeSchedule('2026-03-01', { isSplitClass: true, splitType: null });
      const upperAssignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);
      const lowerAssignment = Assignment.create(schedule.id, 2, [m3.id, m4.id]);

      const members = new Map<MemberId, Member>();
      members.set(m1.id, m1);
      members.set(m2.id, m2);
      members.set(m3.id, m3);
      members.set(m4.id, m4);

      const result = formatLineMessage(
        [upperAssignment, lowerAssignment],
        [schedule],
        members,
        2026,
        3,
        'ja',
      );
      expect(result).toContain('📚 1~3年と4~6年に分けてクラス');
      expect(result).toContain('1~3年:');
      expect(result).toContain('4~6年:');
    });
  });

  describe('footer', () => {
    it('includes footer text and Junior Leader spreadsheet link (ja)', () => {
      const m1 = makeMember('Alice');
      const m2 = makeMember('Bob');
      const schedule = makeSchedule('2026-03-01');
      const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);

      const members = new Map<MemberId, Member>();
      members.set(m1.id, m1);
      members.set(m2.id, m2);

      const result = formatLineMessage([assignment], [schedule], members, 2026, 3, 'ja');
      expect(result).toContain('※ヘルパーの方で難しい日がありましたら教えてください。');
      expect(result).toContain(
        `以下日直の表です誰でも編集できますので担当した方の日付に入力お願いします\n${JUNIOR_LEADER_SHEET_URL}`,
      );
    });

    it('includes footer text and Junior Leader spreadsheet link (en)', () => {
      const m1 = makeMember('Alice');
      const m2 = makeMember('Bob');
      const schedule = makeSchedule('2026-03-01');
      const assignment = Assignment.create(schedule.id, 1, [m1.id, m2.id]);

      const members = new Map<MemberId, Member>();
      members.set(m1.id, m1);
      members.set(m2.id, m2);

      const result = formatLineMessage([assignment], [schedule], members, 2026, 3, 'en');
      expect(result).toContain('If any helper has a scheduling conflict');
      expect(result).toContain(
        `Here is the Junior Leader schedule. It's editable for everyone, so please fill in the student's name on the assigned date.\n${JUNIOR_LEADER_SHEET_URL}`,
      );
    });
  });

  describe('bilingual output (lang: both)', () => {
    it('outputs English section followed by Japanese section with splits, EBT, event, and omits excluded dates', () => {
      const clint = makeMember('Clint Palanca', { gradeGroup: GradeGroup.LOWER });
      const katsu = makeMember('遁所克文 Katsu Tondokoro', { gradeGroup: GradeGroup.LOWER });
      const misae = makeMember('関根 宮佐恵 Misae Sekine', { gradeGroup: GradeGroup.UPPER });
      const mio = makeMember('鈴木 美央 Mio Suzuki', { gradeGroup: GradeGroup.UPPER });
      const fumikazu = makeMember('関根 史和 Fumikazu Sekine');
      const jonathan = makeMember('秦 世剛 Jonathan');
      const ayako = makeMember('竹本 綾子 Ayako Takemoto');
      const hyosun = makeMember('Hyosun Kim');
      const nobuo = makeMember('吉江 伸生 Nobuo Yoshie', { gradeGroup: GradeGroup.LOWER });
      const misuzu = makeMember('島田 美鈴 Misuzu Shimada', { gradeGroup: GradeGroup.LOWER });
      const matt = makeMember('Matt Buys', { gradeGroup: GradeGroup.UPPER });
      const mika = makeMember('遁所美香 Mika Tondokoro', { gradeGroup: GradeGroup.UPPER });

      const members = new Map<MemberId, Member>(
        [
          clint,
          katsu,
          misae,
          mio,
          fumikazu,
          jonathan,
          ayako,
          hyosun,
          nobuo,
          misuzu,
          matt,
          mika,
        ].map((m) => [m.id, m]),
      );

      const dec6 = makeSchedule('2026-12-06', { isSplitClass: true, splitType: 'standard' });
      const dec13 = makeSchedule('2026-12-13', { isExcluded: true });
      const dec20 = makeSchedule('2026-12-20', {
        isEvent: true,
        eventNameJa: 'クリスマス礼拝',
        eventNameEn: 'Christmas service',
        leaderCount: 4,
      });
      const dec27 = makeSchedule('2026-12-27', {
        isEbt: true,
        isSplitClass: true,
        splitType: 'senior_discussion',
      });

      const assignments = [
        Assignment.create(dec6.id, 1, [misae.id, mio.id]),
        Assignment.create(dec6.id, 2, [clint.id, katsu.id]),
        Assignment.create(dec13.id, 1, [clint.id, katsu.id, misae.id]),
        Assignment.create(dec20.id, 1, [fumikazu.id, jonathan.id, ayako.id, hyosun.id]),
        Assignment.create(dec27.id, 1, [matt.id, mika.id]),
        Assignment.create(dec27.id, 2, [nobuo.id, misuzu.id]),
      ];

      const result = formatLineMessage(
        assignments,
        [dec6, dec13, dec20, dec27],
        members,
        2026,
        12,
        'both',
      );

      const expected = [
        '📅 2026/12 Leader Schedule',
        '',
        '12/6 (Sun) 📚 Split: Grades 1-3 & Grades 4-6',
        '  Grades 1-3: Clint Palanca & 遁所克文 Katsu Tondokoro',
        '  Grades 4-6: 関根 宮佐恵 Misae Sekine & 鈴木 美央 Mio Suzuki',
        '',
        '12/20 (Sun) 🎉 Christmas service',
        '  関根 史和 Fumikazu Sekine & 秦 世剛 Jonathan & 竹本 綾子 Ayako Takemoto & Hyosun Kim',
        '',
        '12/27 (Sun) EBT 📚 Split: Grades 1-4 & Grades 5-6 (discussion)',
        '  Grades 1-4: 吉江 伸生 Nobuo Yoshie & 島田 美鈴 Misuzu Shimada',
        '  Grades 5-6: Matt Buys & 遁所美香 Mika Tondokoro',
        '',
        '* If any helper has a scheduling conflict, please let us know and we will adjust. For parents, please find a replacement on your own and let us know of any changes.',
        '',
        '📅 2026年12月 リーダー担当表',
        '',
        '12/6（日） 📚 1~3年と4~6年に分けてクラス',
        '  1~3年: Clint Palanca・遁所克文 Katsu Tondokoro',
        '  4~6年: 関根 宮佐恵 Misae Sekine・鈴木 美央 Mio Suzuki',
        '',
        '12/20（日） 🎉 クリスマス礼拝',
        '  関根 史和 Fumikazu Sekine・秦 世剛 Jonathan・竹本 綾子 Ayako Takemoto・Hyosun Kim',
        '',
        '12/27（日） EBT 📚 1~4年のクラスと、5~6年生が心の話を話すクラス',
        '  1~4年: 吉江 伸生 Nobuo Yoshie・島田 美鈴 Misuzu Shimada',
        '  5~6年生: Matt Buys・遁所美香 Mika Tondokoro',
        '',
        '※ヘルパーの方で難しい日がありましたら教えてください。調整します。親の方はすみません、代わりの方をご自分で見つけていただき、変更したら教えてください。',
        '',
        "Here is the Junior Leader schedule. It's editable for everyone, so please fill in the student's name on the assigned date.",
        '以下日直の表です誰でも編集できますので担当した方の日付に入力お願いします',
        JUNIOR_LEADER_SHEET_URL,
      ].join('\n');

      expect(result).toBe(expected);
      expect(result).not.toContain('12/13');
      expect(result.split(JUNIOR_LEADER_SHEET_URL)).toHaveLength(2);
    });

    it('groups all English months first then all Japanese months with month headings and one sheet footer at the end', () => {
      const alice = makeMember('Alice', { gradeGroup: GradeGroup.LOWER });
      const bob = makeMember('Bob', { gradeGroup: GradeGroup.UPPER });
      const carol = makeMember('Carol', { gradeGroup: GradeGroup.LOWER });
      const members = new Map<MemberId, Member>([
        [alice.id, alice],
        [bob.id, bob],
        [carol.id, carol],
      ]);

      const jan = makeSchedule('2027-01-10');
      const feb = makeSchedule('2027-02-07');
      const mar = makeSchedule('2027-03-07');

      const assignments = [
        Assignment.create(jan.id, 1, [alice.id, bob.id, carol.id]),
        Assignment.create(feb.id, 1, [bob.id, carol.id, alice.id]),
        Assignment.create(mar.id, 1, [carol.id, alice.id, bob.id]),
      ];

      const result = formatLineMessage(assignments, [jan, feb, mar], members, 2027, 1, 'both');

      const enTitleIdx = result.indexOf('📅 2027/1-3 Leader Schedule');
      const enJanIdx = result.indexOf('■ January 2027');
      const enFebIdx = result.indexOf('■ February 2027');
      const enMarIdx = result.indexOf('■ March 2027');
      const jaTitleIdx = result.indexOf('📅 2027年1月〜3月 リーダー担当表');
      const jaJanIdx = result.indexOf('■ 2027年1月');
      const jaFebIdx = result.indexOf('■ 2027年2月');
      const jaMarIdx = result.indexOf('■ 2027年3月');
      const sheetIdx = result.indexOf(JUNIOR_LEADER_SHEET_URL);

      expect(enTitleIdx).toBe(0);
      expect(enJanIdx).toBeGreaterThan(enTitleIdx);
      expect(enFebIdx).toBeGreaterThan(enJanIdx);
      expect(enMarIdx).toBeGreaterThan(enFebIdx);
      expect(jaTitleIdx).toBeGreaterThan(enMarIdx);
      expect(jaJanIdx).toBeGreaterThan(jaTitleIdx);
      expect(jaFebIdx).toBeGreaterThan(jaJanIdx);
      expect(jaMarIdx).toBeGreaterThan(jaFebIdx);
      expect(sheetIdx).toBeGreaterThan(jaMarIdx);
      // Sheet URL appears only once at the very end
      expect(result.split(JUNIOR_LEADER_SHEET_URL)).toHaveLength(2);
      expect(result.endsWith(JUNIOR_LEADER_SHEET_URL)).toBe(true);
    });

    it('formats cross-year range titles correctly (e.g. 2026/12 to 2027/2)', () => {
      const alice = makeMember('Alice');
      const bob = makeMember('Bob');
      const members = new Map<MemberId, Member>([
        [alice.id, alice],
        [bob.id, bob],
      ]);

      const dec = makeSchedule('2026-12-06');
      const feb = makeSchedule('2027-02-07');
      const assignments = [
        Assignment.create(dec.id, 1, [alice.id, bob.id]),
        Assignment.create(feb.id, 1, [bob.id, alice.id]),
      ];

      const result = formatLineMessage(assignments, [dec, feb], members, 2026, 12, 'both');
      expect(result).toContain('📅 2026/12-2027/2 Leader Schedule');
      expect(result).toContain('📅 2026年12月〜2027年2月 リーダー担当表');
      expect(result).toContain('■ December 2026');
      expect(result).toContain('■ February 2027');
      expect(result).toContain('■ 2026年12月');
      expect(result).toContain('■ 2027年2月');
    });
  });

  describe('per-date schedule memo (noteJa / noteEn)', () => {
    it('outputs Japanese memo with 📝 and falls back cleanly in English when noteEn is unset', () => {
      const m1 = makeMember('イ ドンジュ Dong-ju Lee');
      const m2 = makeMember('Clint Palanca');
      const m3 = makeMember('島田 美鈴 Misuzu Shimada');
      const members = new Map<MemberId, Member>([
        [m1.id, m1],
        [m2.id, m2],
        [m3.id, m3],
      ]);

      const jan31 = makeSchedule('2027-01-31', {
        noteJa: '献血サンデーでサブホールが使えない',
      });
      const assignment = Assignment.create(jan31.id, 1, [m1.id, m2.id, m3.id]);

      const both = formatLineMessage([assignment], [jan31], members, 2027, 1, 'both');
      expect(both).toContain('  📝 Note: 献血サンデーでサブホールが使えない');
      expect(both).toContain('  📝 献血サンデーでサブホールが使えない');
      // メモはイベント名扱い（🎉）にならないこと
      expect(both).not.toContain('🎉');

      const jaOnly = formatLineMessage([assignment], [jan31], members, 2027, 1, 'ja');
      expect(jaOnly).toContain(
        '1/31（日）\n  イ ドンジュ Dong-ju Lee・Clint Palanca・島田 美鈴 Misuzu Shimada\n  📝 献血サンデーでサブホールが使えない',
      );

      const enOnly = formatLineMessage([assignment], [jan31], members, 2027, 1, 'en');
      expect(enOnly).toContain(
        '1/31 (Sun)\n  イ ドンジュ Dong-ju Lee & Clint Palanca & 島田 美鈴 Misuzu Shimada\n  📝 Note: 献血サンデーでサブホールが使えない',
      );
    });

    it('uses noteEn in English output and noteJa in Japanese output when both are provided, independent of event name', () => {
      const m1 = makeMember('Alice');
      const m2 = makeMember('Bob');
      const members = new Map<MemberId, Member>([
        [m1.id, m1],
        [m2.id, m2],
      ]);

      const sched = makeSchedule('2027-01-31', {
        isEvent: true,
        eventNameJa: '特別礼拝',
        eventNameEn: 'Special Service',
        noteJa: '献血サンデーでサブホールが使えない',
        noteEn: 'Blood drive Sunday - Sub-hall unavailable',
      });
      const assignment = Assignment.create(sched.id, 1, [m1.id, m2.id]);

      const both = formatLineMessage([assignment], [sched], members, 2027, 1, 'both');
      expect(both).toContain('1/31 (Sun) 🎉 Special Service');
      expect(both).toContain('  📝 Note: Blood drive Sunday - Sub-hall unavailable');
      expect(both).toContain('1/31（日） 🎉 特別礼拝');
      expect(both).toContain('  📝 献血サンデーでサブホールが使えない');
    });
  });
});
