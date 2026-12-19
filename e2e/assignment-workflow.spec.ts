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
