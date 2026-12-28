import { test, expect } from '@playwright/test';
import { resetDatabase, seedStandardMembers } from './helpers/test-data';

test.beforeEach(async ({ request }) => {
  await resetDatabase(request);
  await seedStandardMembers(request);
});

test('E2.1 generate schedule via UI', async ({ page }) => {
  await page.goto('/');

  // スケジュールタブへ移動する
  await page.click('[data-page="schedules"]');
  await expect(page.locator('#page-schedules')).toBeVisible();

  // 未来の月を選択する（現在年度の4月）
  await page.selectOption('#month-select', '4');

  // スケジュールを生成する
  await page.click('#btn-generate-schedule');
  await page.waitForTimeout(500);

  // スケジュールカードがあるはず
  const cards = page.locator('.schedule-card');
  await expect(cards).toHaveCount(await cards.count()); // 少なくとも描画されている
  const count = await cards.count();
  expect(count).toBeGreaterThanOrEqual(4);
  expect(count).toBeLessThanOrEqual(5);
});

test('E2.2-E2.3 toggle exclusion', async ({ page }) => {
  await page.goto('/');
  await page.click('[data-page="schedules"]');
  await page.selectOption('#month-select', '4');
  await page.click('#btn-generate-schedule');
  await page.waitForTimeout(500);

  // 先頭のカードを除外する
  const firstCard = page.locator('.schedule-card').first();
  await firstCard.locator('button:has-text("除外")').click();

  // 再描画後に `excluded` クラスが付くはず
  await expect(page.locator('.schedule-card.excluded').first()).toBeVisible({ timeout: 5000 });

  // 再び含める
  await page.locator('.schedule-card.excluded').first().locator('button:has-text("含める")').click();

  // 先頭のカードは除外状態ではなくなるはず
  await expect(page.locator('.schedule-card.excluded')).toHaveCount(0, { timeout: 5000 });
});

test('E2.4-E2.5 toggle event', async ({ page }) => {
  await page.goto('/');
  await page.click('[data-page="schedules"]');
  await page.selectOption('#month-select', '4');
  await page.click('#btn-generate-schedule');
  await page.waitForTimeout(500);

  // 先頭カードのイベントボタンをクリックする
  const firstCard = page.locator('.schedule-card').first();
  await firstCard.locator('.btn-event').click();

  // 再描画後に `event-day` クラスが付くはず
  await expect(page.locator('.schedule-card.event-day').first()).toBeVisible({ timeout: 5000 });

  // オフに切り替える
  await page.locator('.schedule-card.event-day').first().locator('.btn-event').click();

  // イベント日のカードはなくなるはず
  await expect(page.locator('.schedule-card.event-day')).toHaveCount(0, { timeout: 5000 });
});

test('E2.x generate fiscal year schedule via UI', async ({ page }) => {
  await page.goto('/');
  await page.click('[data-page="schedules"]');
  await page.selectOption('#fiscal-year', '2026');
  await page.selectOption('#month-select', '7');

  await page.click('#btn-generate-fiscal-year-schedule');
  await expect(page.locator('[role="region"][aria-label="通知"]')).toContainText('新規');

  await expect(page.locator('.schedule-card')).toHaveCount(4, { timeout: 5000 });

  await page.selectOption('#month-select', '4');
  await expect(page.locator('.schedule-card')).toHaveCount(4, { timeout: 5000 });

  await page.selectOption('#month-select', '3');
  await expect(page.locator('.schedule-card')).toHaveCount(4, { timeout: 5000 });
});

test('E2.x fiscal year view shows the full year on one screen', async ({ page }) => {
  await page.goto('/');
  await page.click('[data-page="schedules"]');
  await page.selectOption('#fiscal-year', '2026');

  await page.click('#btn-generate-fiscal-year-schedule');
  await expect(page.locator('[role="region"][aria-label="通知"]')).toContainText('新規');
  await page.click('#btn-schedule-view-year');

  await expect(page.locator('#schedule-fiscal-year-list')).toBeVisible();
  await expect(page.locator('.schedule-month-block')).toHaveCount(12);
  await expect(page.locator('.schedule-month-block').first()).toContainText('4');
  await expect(page.locator('.schedule-month-block').last()).toContainText('3');
  await expect(page.locator('#schedule-fiscal-year-list .schedule-card')).toHaveCount(52);

  const hasHorizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(hasHorizontalOverflow).toBe(false);
});

test('E2.x fiscal year view shows empty month blocks before generation', async ({ page }) => {
  await page.goto('/');
  await page.click('[data-page="schedules"]');
  await page.click('#btn-schedule-view-year');

  await expect(page.locator('.schedule-month-block')).toHaveCount(12);
  await expect(page.locator('.fiscal-year-empty-banner')).toContainText('この年度のスケジュール');
  await expect(page.locator('#schedule-fiscal-year-list .schedule-empty')).toHaveCount(13);
});

test('E2.x fiscal year view shows API load errors', async ({ page }) => {
  await page.route('**/api/schedules/fiscal-year?fiscalYear=*', async (route) => {
    await route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'forced failure' }),
    });
  });

  await page.goto('/');
  await page.click('[data-page="schedules"]');
  await page.click('#btn-schedule-view-year');

  await expect(page.locator('#schedule-fiscal-year-list .schedule-error')).toContainText('forced failure');
});

test('header shows calendar year/month and navigates months naturally across Dec->Jan and Mar->Apr', async ({
  page,
}) => {
  await page.goto('/');
  await page.click('[data-page="schedules"]');

  const yearOptions = await page.locator('#fiscal-year option').allTextContents();
  const minYear = yearOptions[0];
  const currentYear = yearOptions[1];
  const maxYear = yearOptions[yearOptions.length - 1];
  const curNum = Number(currentYear);

  // 12月 -> 翌月で同年度1月（カレンダー年 +1）へ移動できる
  await page.selectOption('#fiscal-year', currentYear);
  await page.selectOption('#month-select', '12');
  await expect(page.locator('#calendar-year-month')).toHaveText(
    `${curNum}年度・${curNum}年12月`,
  );

  // 年度分を生成して、12月と1月の両方のスケジュールが切り替わることも確認する
  await page.click('#btn-generate-fiscal-year-schedule');
  await expect(page.locator('.schedule-card').first()).toContainText('12/', { timeout: 5000 });

  await page.click('#btn-next-month');
  await expect(page.locator('#fiscal-year')).toHaveValue(currentYear);
  await expect(page.locator('#month-select')).toHaveValue('1');
  await expect(page.locator('#calendar-year-month')).toHaveText(
    `${curNum}年度・${curNum + 1}年1月`,
  );
  await expect(page.locator('.schedule-card').first()).toContainText('1/', { timeout: 5000 });

  // 前月で12月へ戻る
  await page.click('#btn-prev-month');
  await expect(page.locator('#fiscal-year')).toHaveValue(currentYear);
  await expect(page.locator('#month-select')).toHaveValue('12');
  await expect(page.locator('#calendar-year-month')).toHaveText(
    `${curNum}年度・${curNum}年12月`,
  );

  // 3月 -> 翌月で翌年度4月へ移動し、前月で3月へ戻る
  await page.selectOption('#month-select', '3');
  await expect(page.locator('#calendar-year-month')).toHaveText(
    `${curNum}年度・${curNum + 1}年3月`,
  );

  await page.click('#btn-next-month');
  await expect(page.locator('#fiscal-year')).toHaveValue(String(curNum + 1));
  await expect(page.locator('#month-select')).toHaveValue('4');
  await expect(page.locator('#calendar-year-month')).toHaveText(
    `${curNum + 1}年度・${curNum + 1}年4月`,
  );

  await page.click('#btn-prev-month');
  await expect(page.locator('#fiscal-year')).toHaveValue(currentYear);
  await expect(page.locator('#month-select')).toHaveValue('3');

  // 英語表示の確認
  await page.selectOption('#month-select', '1');
  await page.selectOption('#lang-select', 'en');
  await expect(page.locator('#calendar-year-month')).toHaveText(
    `FY${curNum} · Jan ${curNum + 1}`,
  );

  // 選択可能範囲の端ではボタンが無効になる
  await page.selectOption('#fiscal-year', minYear);
  await page.selectOption('#month-select', '4');
  await expect(page.locator('#btn-prev-month')).toBeDisabled();
  await expect(page.locator('#btn-next-month')).toBeEnabled();

  await page.selectOption('#fiscal-year', maxYear);
  await page.selectOption('#month-select', '3');
  await expect(page.locator('#btn-next-month')).toBeDisabled();
  await expect(page.locator('#btn-prev-month')).toBeEnabled();
});

test('E2.x saves per-date schedule memo independently of event name and shows it in UI and LINE export', async ({
  page,
}) => {
  await page.goto('/');
  await page.click('[data-page="schedules"]');
  await page.selectOption('#fiscal-year', '2026');
  await page.selectOption('#month-select', '1');
  await page.click('#btn-generate-schedule');
  await expect(page.locator('.schedule-card')).toHaveCount(5, { timeout: 5000 });

  // 最後の日曜日（1/31）の詳細ダイアログでイベントをONにせずメモだけ登録する
  const lastCard = page.locator('.schedule-card').last();
  await lastCard.getByRole('button', { name: '詳細' }).click();
  await expect(page.locator('#schedule-detail-dialog')).toBeVisible();
  await expect(page.locator('#detail-event-ja')).toHaveCount(0);

  await page.fill('#detail-note-ja', '献血サンデーでサブホールが使えない');
  await page.fill('#detail-note-en', 'Blood Donation Sunday – the sub hall will not be available.');
  await page.click('#btn-save-schedule-detail');
  await page
    .locator('#schedule-detail-dialog')
    .getByRole('button', { name: '閉じる' })
    .first()
    .click();

  await expect(lastCard.locator('.schedule-note')).toContainText(
    '献血サンデーでサブホールが使えない',
  );
  await expect(lastCard).not.toHaveClass(/event-day/);

  // 割り当て生成後、LINE用コピー出力に英語・日本語両方のメモが含まれることを確認
  await page.click('[data-page="assignments"]');
  await page.click('#btn-generate-assignments');
  await expect(page.locator('.assignment-day').first()).toBeVisible({ timeout: 5000 });
  await expect(page.locator('.assignment-day').last()).toContainText(
    '献血サンデーでサブホールが使えない',
  );

  await page.click('#btn-export-line');
  await expect(page.locator('#line-dialog')).toBeVisible({ timeout: 5000 });
  await expect(page.locator('#line-text')).toHaveValue(
    /📝 Note: Blood Donation Sunday – the sub hall will not be available\./,
  );
  await expect(page.locator('#line-text')).toHaveValue(
    /📝 献血サンデーでサブホールが使えない/,
  );
});
