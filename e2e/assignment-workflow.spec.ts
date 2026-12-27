import { test, expect } from '@playwright/test';
import { resetDatabase, seedStandardMembers, seedSchedule, seedAssignments } from './helpers/test-data';

test.beforeEach(async ({ request }) => {
  await resetDatabase(request);
  await seedStandardMembers(request);
});

test('E3.1-E3.3 generate assignments and view counts', async ({ page, request }) => {
  // ページから現在の年度を取得する
  await page.goto('/');
  const fiscalYear = await page.locator('#fiscal-year').inputValue();
  const year = parseInt(fiscalYear);

  // API経由で4月のスケジュールを投入する
  await seedSchedule(request, year, 4);

  // 割り当て画面へ移動する
  await page.selectOption('#month-select', '4');
  await page.click('[data-page="assignments"]');

  // 割り当てを生成する
  await page.click('#btn-generate-assignments');
  await page.waitForTimeout(1000);

  // グループ付きの割り当て日があるはず
  const groups = page.locator('.assignment-group');
  const count = await groups.count();
  expect(count).toBeGreaterThanOrEqual(4); // 日曜日4回 × 1グループ（合同日）

  // 各グループに「リーダー」（合同日のラベル）が表示されるはず
  await expect(page.locator('.assignment-day').first()).toContainText('リーダー');

  // 割り当て回数が表示されるはず
  await expect(page.locator('#assignment-counts-section')).toBeVisible();
  await expect(page.locator('#counts-summary')).toContainText('最大');
  await expect(page.locator('#counts-summary')).toContainText('最少');
});

test('E3.5-E3.7 member replacement with recommendations', async ({ page, request }) => {
  await page.goto('/');
  const fiscalYear = await page.locator('#fiscal-year').inputValue();
  const year = parseInt(fiscalYear);

  await seedSchedule(request, year, 4);
  await page.selectOption('#month-select', '4');
  await page.click('[data-page="assignments"]');
  await page.click('#btn-generate-assignments');
  await page.waitForTimeout(1000);

  // 先頭の置き換えボタンをクリックする
  const replaceBtn = page.locator('.replace-btn').first();
  await replaceBtn.click();

  // 過去日の置き換え確認ダイアログが表示された場合は承認する
  const confirmDialog = page.locator('#confirm-dialog');
  if (await confirmDialog.isVisible()) {
    await page.click('[data-testid="confirm-ok"]');
  }

  // 候補者選択モーダルが表示されるはず
  const candidateDialog = page.locator('#candidate-dialog');
  await expect(candidateDialog).toBeVisible({ timeout: 10000 });

  const options = candidateDialog.locator('.candidate-option');
  await expect(options.first()).toBeVisible({ timeout: 10000 });
  const optionTexts = await options.allTextContents();
  expect(optionTexts.length).toBeGreaterThan(0);

  // 回数マーカーが付いているはず
  const hasCount = optionTexts.some((o) => o.includes('回') || o.includes('x'));
  expect(hasCount).toBe(true);

  // 先頭の候補を選択して確定する
  await options.first().click();
  await page.click('#btn-confirm-candidate');
  await expect(candidateDialog).not.toBeVisible();
});

test('E3.11-E3.12 clear button on future dates', async ({ page, request }) => {
  await page.goto('/');
  const fiscalYear = await page.locator('#fiscal-year').inputValue();
  const year = parseInt(fiscalYear);

  await seedSchedule(request, year, 4);
  await page.selectOption('#month-select', '4');
  await page.click('[data-page="assignments"]');
  await page.click('#btn-generate-assignments');
  await page.waitForTimeout(1000);

  // クリアボタンがあるはず（未来日用）
  const clearButtons = page.locator('.btn-clear-day');
  const clearCount = await clearButtons.count();

  if (clearCount > 0) {
    // 初期の割り当て件数を取得する
    const initialDays = await page.locator('.assignment-day').count();

    // 最後のクリアボタンをクリックして確認ダイアログを承認する
    await clearButtons.last().click();
    await expect(page.locator('#confirm-dialog')).toBeVisible();
    await page.click('[data-testid="confirm-ok"]');

    // 割り当て日数が減るはず
    await expect(page.locator('.assignment-day')).toHaveCount(initialDays - 1);
  }
});

test('E3.14-E3.15 LINE text dialog', async ({ page, request }) => {
  await page.goto('/');
  const fiscalYear = await page.locator('#fiscal-year').inputValue();
  const year = parseInt(fiscalYear);

  await seedSchedule(request, year, 4);
  await page.selectOption('#month-select', '4');
  await page.click('[data-page="assignments"]');
  await page.click('#btn-generate-assignments');
  await page.waitForTimeout(1000);

  // LINE出力ボタンをクリックする
  await page.click('#btn-export-line');
  await page.waitForTimeout(500);

  // ダイアログが開いているはず
  await expect(page.locator('#line-dialog')).toBeVisible();

  // テキストエリアに文面が入っているはず
  const text = await page.locator('#line-text').inputValue();
  expect(text).toContain('リーダー担当表');

  // コピーボタンをクリックする
  await page.click('#btn-copy-line');
  await expect(page.locator('#btn-copy-line')).toContainText('コピーしました');

  // ダイアログを閉じる
  await page.click('#btn-close-line');
  await expect(page.locator('#line-dialog')).not.toBeVisible();
});

test('split-class assignments show grade ranges in day badge and group headings', async ({
  page,
  request,
}) => {
  const BASE = 'http://localhost:3001';
  await page.goto('/');
  const fiscalYear = await page.locator('#fiscal-year').inputValue();
  const year = parseInt(fiscalYear);

  const schedules = await seedSchedule(request, year, 4);
  const activeSchedules = schedules.filter((s: { isExcluded: boolean }) => !s.isExcluded);
  expect(activeSchedules.length).toBeGreaterThanOrEqual(3);

  // 1週目: 分級あり (standard: 1~3年 / 4~6年)
  await request.post(`${BASE}/api/schedules/${activeSchedules[0].id}/toggle-split-class`);
  // 2週目: 分級あり (senior_discussion: 1~4年 / 5~6年)
  await request.post(`${BASE}/api/schedules/${activeSchedules[1].id}/toggle-split-class`);
  await request.post(`${BASE}/api/schedules/${activeSchedules[1].id}/split-type`, {
    data: { splitType: 'senior_discussion' },
  });
  // 3週目: 合同日 (分級なし)

  await seedAssignments(request, year, 4);

  await page.selectOption('#month-select', '4');
  await page.click('[data-page="assignments"]');

  const days = page.locator('.assignment-day');
  await expect(days).toHaveCount(activeSchedules.length, { timeout: 10000 });

  // 日本語表示の確認
  const day0 = days.nth(0);
  await expect(day0).toContainText('分級あり 1~3年 / 4~6年');
  await expect(day0.locator('.assignment-group').nth(0)).toContainText('グループ 1 (高・4~6年)');
  await expect(day0.locator('.assignment-group').nth(1)).toContainText('グループ 2 (低・1~3年)');

  const day1 = days.nth(1);
  await expect(day1).toContainText('分級あり 1~4年 / 5~6年');
  await expect(day1.locator('.assignment-group').nth(0)).toContainText('グループ 1 (高・5~6年)');
  await expect(day1.locator('.assignment-group').nth(1)).toContainText('グループ 2 (低・1~4年)');

  const day2 = days.nth(2);
  await expect(day2).not.toContainText('分級あり');
  await expect(day2.locator('.assignment-group').first()).toContainText('リーダー');

  // 英語表示の確認
  await page.selectOption('#lang-select', 'en');
  await expect(day0).toContainText('Split Class: Grades 1-3 / 4-6');
  await expect(day0.locator('.assignment-group').nth(0)).toContainText('Group 1 (U: Grades 4-6)');
  await expect(day0.locator('.assignment-group').nth(1)).toContainText('Group 2 (L: Grades 1-3)');

  await expect(day1).toContainText('Split Class: Grades 1-4 / 5-6');
  await expect(day1.locator('.assignment-group').nth(0)).toContainText('Group 1 (U: Grades 5-6)');
  await expect(day1.locator('.assignment-group').nth(1)).toContainText('Group 2 (L: Grades 1-4)');

  await expect(day2).not.toContainText('Split Class');
  await expect(day2.locator('.assignment-group').first()).toContainText('Leaders');
});

test('LINE note bilingual export from schedules page supports editing, format switch, and copy', async ({
  page,
  request,
}) => {
  const BASE = 'http://localhost:3001';
  await page.goto('/');
  const fiscalYear = await page.locator('#fiscal-year').inputValue();
  const year = parseInt(fiscalYear);

  const schedules = await seedSchedule(request, year, 4);
  expect(schedules.length).toBeGreaterThanOrEqual(4);

  // 1週目: standard split, 2週目: event, 3週目: EBT + senior_discussion, 4週目: excluded
  await request.post(`${BASE}/api/schedules/${schedules[0].id}/toggle-split-class`);
  await request.post(`${BASE}/api/schedules/${schedules[1].id}/toggle-event`);
  await request.put(`${BASE}/api/schedules/${schedules[1].id}/event-name`, {
    data: { eventNameJa: 'イースター礼拝', eventNameEn: 'Easter service' },
  });
  await request.post(`${BASE}/api/schedules/${schedules[2].id}/toggle-ebt`);
  await request.post(`${BASE}/api/schedules/${schedules[2].id}/toggle-split-class`);
  await request.post(`${BASE}/api/schedules/${schedules[2].id}/split-type`, {
    data: { splitType: 'senior_discussion' },
  });
  await request.post(`${BASE}/api/schedules/${schedules[3].id}/toggle-exclusion`);

  await seedAssignments(request, year, 4);

  // スケジュール画面へ移動し、4月を選択してLINE用にコピーボタンを押す
  await page.click('[data-page="schedules"]');
  await page.selectOption('#month-select', '4');
  await expect(page.locator('#btn-export-line')).toBeVisible();
  await page.click('#btn-export-line');

  await expect(page.locator('#line-dialog')).toBeVisible();
  const textarea = page.locator('#line-text');
  await expect(textarea).not.toHaveValue('', { timeout: 5000 });

  const initialText = await textarea.inputValue();
  expect(initialText).toContain(`📅 ${year}/4 Leader Schedule`);
  expect(initialText).toContain(`📅 ${year}年4月 リーダー担当表`);
  expect(initialText).toContain('📚 Split: Grades 1-3 & Grades 4-6');
  expect(initialText).toContain('📚 1~3年と4~6年に分けてクラス');
  expect(initialText).toContain('🎉 Easter service');
  expect(initialText).toContain('🎉 イースター礼拝');
  expect(initialText).toContain('EBT 📚 Split: Grades 1-4 & Grades 5-6 (discussion)');
  expect(initialText).toContain('EBT 📚 1~4年のクラスと、5~6年生が心の話を話すクラス');
  expect(initialText).toContain('Here is the Junior Leader schedule.');
  expect(initialText).toContain('以下日直の表です');

  // 除外日の日付が含まれないこと
  const excludedDay = Number(schedules[3].date.split('-')[2]);
  expect(initialText).not.toContain(`4/${excludedDay} (Sun)`);
  expect(initialText).not.toContain(`4/${excludedDay}（日）`);

  // フォーマット切替（日本語のみ → 英語＋日本語）
  await page.click('#btn-line-lang-ja');
  await expect(textarea).not.toHaveValue(initialText, { timeout: 5000 });
  const jaOnlyText = await textarea.inputValue();
  expect(jaOnlyText).toContain(`📅 ${year}年4月 リーダー担当表`);
  expect(jaOnlyText).not.toContain('Leader Schedule');

  await page.click('#btn-line-lang-both');
  await expect(textarea).toHaveValue(initialText, { timeout: 5000 });

  // テキストエリアを直接編集し、元に戻せること＋編集後もコピーできること
  await textarea.fill(`${initialText}\n追記メモ`);
  await expect(page.locator('#btn-reset-line')).toBeEnabled();
  await page.click('#btn-reset-line');
  await expect(textarea).toHaveValue(initialText);

  await textarea.fill(`${initialText}\n最終確認済み`);
  await page.click('#btn-copy-line');
  await expect(page.locator('#btn-copy-line')).toContainText('コピーしました');

  await page.click('#btn-close-line');
  await expect(page.locator('#line-dialog')).not.toBeVisible();
});

test('LINE note dialog supports start month and multi-month range selection (1m, 3m, 6m, all_future)', async ({
  page,
  request,
}) => {
  await page.goto('/');
  const fiscalYear = await page.locator('#fiscal-year').inputValue();
  const year = parseInt(fiscalYear);

  // 4月〜6月に割り当てを作成、7月はスケジュールのみ（割り当てなし）
  for (const m of [4, 5, 6]) {
    await seedSchedule(request, year, m);
    await seedAssignments(request, year, m);
  }
  await seedSchedule(request, year, 7);

  await page.click('[data-page="schedules"]');
  await page.selectOption('#month-select', '4');
  await page.click('#btn-export-line');

  await expect(page.locator('#line-dialog')).toBeVisible();
  const textarea = page.locator('#line-text');
  await expect(textarea).not.toHaveValue('', { timeout: 5000 });

  // 初期状態は1ヶ月分（4月のみ）
  await expect(page.locator('#line-range-summary')).toContainText(`対象: ${year}年4月（1ヶ月分）`);

  // 3ヶ月分を選択 -> 4〜6月がまとまって出力され、スプレッドシートURLは末尾に1回だけ
  await page.click('#btn-line-range-3m');
  await expect(page.locator('#line-range-summary')).toContainText(
    `対象: ${year}年4月〜6月（3ヶ月分）`,
    { timeout: 5000 },
  );
  const text3m = await textarea.inputValue();
  expect(text3m).toContain(`📅 ${year}/4-6 Leader Schedule`);
  expect(text3m).toContain(`📅 ${year}年4月〜6月 リーダー担当表`);
  expect(text3m).toContain(`■ ${year}年4月`);
  expect(text3m).toContain(`■ ${year}年5月`);
  expect(text3m).toContain(`■ ${year}年6月`);
  const sheetUrl =
    'https://docs.google.com/spreadsheets/d/1nV9ezC2fJtKMiLJG9gDWgyiRJpZkzfBT8TzTFUc7tQY/edit?gid=0#gid=0';
  expect(text3m.split(sheetUrl)).toHaveLength(2);
  expect(text3m.endsWith(sheetUrl)).toBe(true);

  // この月から未来全部を選択 -> 割り当てのある6月まで（7月は含まれない）
  await page.click('#btn-line-range-all-future');
  await expect(page.locator('#line-range-summary')).toContainText(
    `対象: ${year}年4月〜6月（3ヶ月分）`,
  );
  const textAll = await textarea.inputValue();
  expect(textAll).not.toContain(`■ ${year}年7月`);

  // 開始月を5月に変更 -> 5月〜6月（2ヶ月分）になる
  await page.selectOption('#line-start-month', '5');
  await expect(page.locator('#line-range-summary')).toContainText(
    `対象: ${year}年5月〜6月（2ヶ月分）`,
    { timeout: 5000 },
  );
  const textFromMay = await textarea.inputValue();
  expect(textFromMay).toContain(`📅 ${year}/5-6 Leader Schedule`);
  expect(textFromMay).not.toContain(`■ ${year}年4月`);

  // 編集してコピーできること
  await textarea.fill(`${textFromMay}\n複数月テスト追記`);
  await page.click('#btn-copy-line');
  await expect(page.locator('#btn-copy-line')).toContainText('コピーしました');

  await page.click('#btn-close-line');
  await expect(page.locator('#line-dialog')).not.toBeVisible();
});
