import type { MessageKey } from '@/lib/i18n';
import type { SplitType } from '@/types/api';

export type TranslateFn = (key: MessageKey, params?: Record<string, string | number>) => string;

export interface AssignmentGroupLabelParams {
  groupNumber: number;
  gradeGroup: string;
  isSplitClass: boolean;
  splitType?: SplitType | null;
}

/**
 * スケジュールの分級タイプを正規化する（未設定時は standard 扱い）。
 * Schedule エンティティの effectiveSplitType と同じルール。
 */
export function resolveSplitType(splitType: SplitType | null | undefined): SplitType {
  return splitType === 'senior_discussion' ? 'senior_discussion' : 'standard';
}

/**
 * 割り当て結果画面の日付ヘッダーに表示する分級バッジ文言を生成する。
 * 例 (ja): "分級あり 1~3年 / 4~6年", "分級あり 1~4年 / 5~6年"
 * 例 (en): "Split Class: Grades 1-3 / 4-6", "Split Class: Grades 1-4 / 5-6"
 */
export function formatSplitClassBadgeLabel(
  splitType: SplitType | null | undefined,
  t: TranslateFn,
): string {
  const effectiveType = resolveSplitType(splitType);
  const range =
    effectiveType === 'senior_discussion' ? t('splitTypeSeniorDiscussion') : t('splitTypeStandard');
  return t('splitClassBadge', { label: t('splitClassDay'), range });
}

/**
 * 分級日のグループ区分（UPPER / LOWER）に対応する対象学年ラベルを返す。
 */
export function getSplitGroupGradeRange(
  gradeGroup: string,
  splitType: SplitType | null | undefined,
  t: TranslateFn,
): string | null {
  const effectiveType = resolveSplitType(splitType);
  if (gradeGroup === 'UPPER') {
    return effectiveType === 'senior_discussion'
      ? t('splitGradeUpperSenior')
      : t('splitGradeUpperStandard');
  }
  if (gradeGroup === 'LOWER') {
    return effectiveType === 'senior_discussion'
      ? t('splitGradeLowerSenior')
      : t('splitGradeLowerStandard');
  }
  return null;
}

/**
 * 割り当て結果画面のグループ見出しを生成する。
 * - 合同日 (MIXED): "リーダー" / "Leaders"
 * - 分級日 (UPPER / LOWER): "グループ 1 (高・4~6年)" / "グループ 2 (低・1~3年)" など
 * - 非分級日のフォールバック: "グループ 1 (高)" / "グループ 2 (低)"
 */
export function formatAssignmentGroupLabel(
  params: AssignmentGroupLabelParams,
  t: TranslateFn,
): string {
  if (params.gradeGroup === 'MIXED') {
    return t('leaders');
  }

  const gradeShort = params.gradeGroup === 'UPPER' ? t('upperShort') : t('lowerShort');

  if (params.isSplitClass) {
    const range = getSplitGroupGradeRange(params.gradeGroup, params.splitType, t);
    if (range) {
      return t('splitGroupHeading', {
        group: t('group'),
        number: params.groupNumber,
        grade: gradeShort,
        range,
      });
    }
  }

  return t('groupHeading', {
    group: t('group'),
    number: params.groupNumber,
    grade: gradeShort,
  });
}
