import { ScheduleId, createScheduleId } from '@shared/types';
import { Result, ok, err } from '@shared/result';
import { getFiscalYear } from '@domain/value-objects/fiscal-year';

export type SplitType = 'standard' | 'senior_discussion';
export type LeaderCount = 3 | 4;

export interface ScheduleProps {
  readonly id: ScheduleId;
  readonly date: string; // ISO形式の日付文字列（YYYY-MM-DD）
  readonly isExcluded: boolean;
  readonly isEvent: boolean;
  readonly isEbt: boolean;
  readonly isSplitClass: boolean;
  readonly splitType: SplitType | null;
  readonly eventNameJa: string | null;
  readonly eventNameEn: string | null;
  readonly noteJa?: string | null;
  readonly noteEn?: string | null;
  readonly leaderCount?: LeaderCount;
  readonly year: number; // 年度
}

export class Schedule {
  readonly id: ScheduleId;
  readonly date: string;
  readonly isExcluded: boolean;
  readonly isEvent: boolean;
  readonly isEbt: boolean;
  readonly isSplitClass: boolean;
  readonly splitType: SplitType | null;
  readonly eventNameJa: string | null;
  readonly eventNameEn: string | null;
  readonly noteJa: string | null;
  readonly noteEn: string | null;
  readonly leaderCount: LeaderCount;
  readonly year: number;

  private constructor(props: ScheduleProps) {
    this.id = props.id;
    this.date = props.date;
    this.isExcluded = props.isExcluded;
    this.isEvent = props.isEvent;
    this.isEbt = props.isEbt;
    this.isSplitClass = props.isSplitClass;
    this.splitType = props.splitType;
    this.eventNameJa = props.eventNameJa;
    this.eventNameEn = props.eventNameEn;
    this.noteJa = props.noteJa ?? null;
    this.noteEn = props.noteEn ?? null;
    this.leaderCount = props.leaderCount ?? 3;
    this.year = props.year;
  }

  get effectiveSplitType(): SplitType {
    return this.splitType ?? 'standard';
  }

  static create(date: string): Result<Schedule> {
    const d = new Date(date);
    if (d.getDay() !== 0) {
      return err('Schedule date must be a Sunday');
    }

    return ok(
      new Schedule({
        id: createScheduleId(),
        date,
        isExcluded: false,
        isEvent: false,
        isEbt: false,
        isSplitClass: false,
        splitType: null,
        eventNameJa: null,
        eventNameEn: null,
        noteJa: null,
        noteEn: null,
        leaderCount: 3,
        year: getFiscalYear(d),
      }),
    );
  }

  static reconstruct(props: ScheduleProps): Schedule {
    return new Schedule(props);
  }

  toggleExclusion(): Schedule {
    return new Schedule({
      ...this,
      isExcluded: !this.isExcluded,
    });
  }

  setExcluded(excluded: boolean): Schedule {
    return new Schedule({
      ...this,
      isExcluded: excluded,
    });
  }

  toggleEvent(): Schedule {
    return new Schedule({
      ...this,
      isEvent: !this.isEvent,
    });
  }

  setEvent(isEvent: boolean): Schedule {
    return new Schedule({
      ...this,
      isEvent,
    });
  }

  toggleEbt(): Schedule {
    return new Schedule({
      ...this,
      isEbt: !this.isEbt,
    });
  }

  setEbt(isEbt: boolean): Schedule {
    return new Schedule({
      ...this,
      isEbt,
    });
  }

  setEventName(nameJa: string | null, nameEn: string | null): Schedule {
    return new Schedule({
      ...this,
      eventNameJa: nameJa,
      eventNameEn: nameEn,
    });
  }

  setNote(noteJa: string | null, noteEn: string | null): Schedule {
    return new Schedule({
      ...this,
      noteJa,
      noteEn,
    });
  }

  toggleSplitClass(): Schedule {
    return this.setSplitClass(!this.isSplitClass);
  }

  setSplitClass(isSplitClass: boolean): Schedule {
    return new Schedule({
      ...this,
      isSplitClass,
      splitType: isSplitClass ? (this.splitType ?? 'standard') : null,
    });
  }

  setSplitType(type: SplitType | null): Schedule {
    return new Schedule({
      ...this,
      splitType: type,
    });
  }

  setLeaderCount(count: LeaderCount): Schedule {
    return new Schedule({
      ...this,
      leaderCount: count,
    });
  }
}

export function getSundaysInMonth(year: number, month: number): string[] {
  const sundays: string[] = [];
  const date = new Date(year, month - 1, 1);

  while (date.getMonth() === month - 1) {
    if (date.getDay() === 0) {
      const y = date.getFullYear();
      const m = String(date.getMonth() + 1).padStart(2, '0');
      const d = String(date.getDate()).padStart(2, '0');
      sundays.push(`${y}-${m}-${d}`);
    }
    date.setDate(date.getDate() + 1);
  }

  return sundays;
}
