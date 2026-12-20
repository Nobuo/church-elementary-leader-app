import { MemberRepository } from '@domain/repositories/member-repository';
import { Member } from '@domain/entities/member';
import { Gender } from '@domain/value-objects/gender';
import { Language } from '@domain/value-objects/language';
import { GradeGroup } from '@domain/value-objects/grade-group';
import { MemberType } from '@domain/value-objects/member-type';
import {
  isValidGender,
  isValidLanguage,
  isValidGradeGroup,
  isValidMemberType,
} from '@shared/validators';

export interface ImportResult {
  created: number;
  updated: number;
  errors: { row: number; message: string }[];
}

interface ParsedRow {
  name: string;
  notes: string;
  gender: string;
  language: string;
  gradeGroup: string;
  memberType: string;
  sameGenderOnly: boolean;
  spouseName: string;
  availableDates: string[] | null;
  isActive: boolean;
  excludeFromAutoAssign?: boolean;
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        fields.push(current);
        current = '';
      } else {
        current += ch;
      }
    }
  }
  fields.push(current);
  return fields;
}

function parseRow(fields: string[], rowNum: number): ParsedRow | { error: string } {
  if (fields.length < 9) {
    return { error: `Row ${rowNum}: Expected at least 9 columns, got ${fields.length}` };
  }

  const hasNotesColumn = fields.length >= 10;
  const name = fields[0].trim();
  if (!name) return { error: `Row ${rowNum}: Name is required` };

  const notes = hasNotesColumn ? fields[1].trim() : '';
  const offset = hasNotesColumn ? 1 : 0;

  const gender = fields[1 + offset].trim().toUpperCase();
  if (!isValidGender(gender)) {
    return { error: `Row ${rowNum}: Invalid gender "${fields[1 + offset]}"` };
  }

  const language = fields[2 + offset].trim().toUpperCase();
  if (!isValidLanguage(language)) {
    return { error: `Row ${rowNum}: Invalid language "${fields[2 + offset]}"` };
  }

  const gradeGroup = fields[3 + offset].trim().toUpperCase();
  if (!isValidGradeGroup(gradeGroup)) {
    return { error: `Row ${rowNum}: Invalid grade group "${fields[3 + offset]}"` };
  }

  const memberType = fields[4 + offset].trim().toUpperCase();
  if (!isValidMemberType(memberType)) {
    return { error: `Row ${rowNum}: Invalid member type "${fields[4 + offset]}"` };
  }

  const sameGenderOnly = fields[5 + offset].trim().toUpperCase() === 'TRUE';
  const spouseName = fields[6 + offset].trim();
  const datesStr = fields[7 + offset].trim();
  let availableDates: string[] | null = null;
  if (datesStr) {
    const dates = datesStr
      .split(';')
      .map((d) => d.trim())
      .filter(Boolean);
    const datePattern = /^\d{4}-\d{2}-\d{2}$/;
    for (const d of dates) {
      if (!datePattern.test(d) || isNaN(new Date(d).getTime())) {
        return { error: `Row ${rowNum}: Invalid date format "${d}"` };
      }
    }
    availableDates = dates.length > 0 ? dates : null;
  }
  const isActive = fields[8 + offset].trim().toUpperCase() !== 'FALSE';
  const excludeFromAutoAssign =
    fields.length >= 11 ? fields[10].trim().toUpperCase() === 'TRUE' : undefined;

  return {
    name,
    notes,
    gender,
    language,
    gradeGroup,
    memberType,
    sameGenderOnly,
    spouseName,
    availableDates,
    isActive,
    excludeFromAutoAssign,
  };
}

export function importMembersCsv(csvContent: string, memberRepo: MemberRepository): ImportResult {
  // BOM があれば削除する
  const content = csvContent.replace(/^\uFEFF/, '');
  const lines = content.split(/\r?\n/).filter((l) => l.trim());

  if (lines.length < 2) {
    return {
      created: 0,
      updated: 0,
      errors: [{ row: 0, message: 'CSV is empty or has no data rows' }],
    };
  }

  // ヘッダー行をスキップする
  const dataLines = lines.slice(1);
  const result: ImportResult = { created: 0, updated: 0, errors: [] };

  // CSV内の重複を検出するため、処理済みの名前を記録する
  const processedNames = new Set<string>();
  const spouseLinks: { name: string; spouseName: string; memberType: string }[] = [];

  // 全メンバーを一度だけ読み込み、検索用マップを保持する
  const allMembers = memberRepo.findAll(false);
  const memberByName = new Map<string, Member>(allMembers.map((m) => [m.name, m]));

  for (let i = 0; i < dataLines.length; i++) {
    const rowNum = i + 2; // 1始まり。ヘッダーは除く
    const fields = parseCsvLine(dataLines[i]);
    const parsed = parseRow(fields, rowNum);

    if ('error' in parsed) {
      result.errors.push({ row: rowNum, message: parsed.error });
      continue;
    }

    if (processedNames.has(parsed.name)) {
      result.errors.push({ row: rowNum, message: `Duplicate name "${parsed.name}" in CSV` });
      continue;
    }
    processedNames.add(parsed.name);

    const existing = memberByName.get(parsed.name);

    if (existing) {
      // 既存メンバーを更新する
      const updateResult = existing.update({
        notes: parsed.notes,
        gender: parsed.gender as Gender,
        language: parsed.language as Language,
        gradeGroup: parsed.gradeGroup as GradeGroup,
        memberType: parsed.memberType as MemberType,
        sameGenderOnly: parsed.sameGenderOnly,
        availableDates: parsed.availableDates,
        isActive: parsed.isActive,
        ...(parsed.excludeFromAutoAssign !== undefined
          ? { excludeFromAutoAssign: parsed.excludeFromAutoAssign }
          : {}),
      });

      if (!updateResult.ok) {
        result.errors.push({ row: rowNum, message: updateResult.error });
        continue;
      }

      memberRepo.save(updateResult.value);
      memberByName.set(updateResult.value.name, updateResult.value);
      result.updated++;
    } else {
      // 新規メンバーを作成する
      const createResult = Member.create({
        name: parsed.name,
        notes: parsed.notes,
        gender: parsed.gender as Gender,
        language: parsed.language as Language,
        gradeGroup: parsed.gradeGroup as GradeGroup,
        memberType: parsed.memberType as MemberType,
        sameGenderOnly: parsed.sameGenderOnly,
        spouseId: null,
        availableDates: parsed.availableDates,
        excludeFromAutoAssign: parsed.excludeFromAutoAssign ?? false,
      });

      if (!createResult.ok) {
        result.errors.push({ row: rowNum, message: createResult.error });
        continue;
      }

      let member = createResult.value;
      if (!parsed.isActive) {
        member = member.deactivate();
      }

      memberRepo.save(member);
      memberByName.set(member.name, member);
      result.created++;
    }

    if (parsed.spouseName) {
      spouseLinks.push({
        name: parsed.name,
        spouseName: parsed.spouseName,
        memberType: parsed.memberType,
      });
    }
  }

  // フェーズ2: 配偶者を紐づける（最新の保存状態を得るため再取得）
  const finalMembers = memberRepo.findAll(false);
  const finalByName = new Map<string, Member>(finalMembers.map((m) => [m.name, m]));

  for (const link of spouseLinks) {
    if (link.memberType !== MemberType.PARENT_COUPLE) continue;

    const member = finalByName.get(link.name);
    const spouse = finalByName.get(link.spouseName);

    if (!member || !spouse) {
      result.errors.push({
        row: 0,
        message: `Spouse "${link.spouseName}" not found for "${link.name}" (skipped linkage)`,
      });
      continue;
    }

    // 双方向に紐づける
    const updatedMember = member.withSpouseId(spouse.id);
    memberRepo.save(updatedMember);

    if (spouse.memberType === MemberType.PARENT_COUPLE && !spouse.spouseId) {
      const updatedSpouse = spouse.withSpouseId(updatedMember.id);
      memberRepo.save(updatedSpouse);
    }
  }

  return result;
}
