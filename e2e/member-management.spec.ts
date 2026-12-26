import { test, expect } from '@playwright/test';
import { resetDatabase, seedStandardMembers } from './helpers/test-data';

test.beforeEach(async ({ request }) => {
  await resetDatabase(request);
});

test('E1.1 register a member via UI', async ({ page }) => {
  await page.goto('/');

  // 追加ボタンをクリックする
  await page.click('#btn-add-member');
  await expect(page.locator('#member-dialog')).toBeVisible();

  // フォームに入力する
  await page.fill('#form-name', 'テスト太郎');
  await page.selectOption('#form-gender', 'MALE');
  await page.selectOption('#form-language', 'JAPANESE');
  await page.selectOption('#form-grade', 'UPPER');
  await page.selectOption('#form-type', 'PARENT_SINGLE');

  // 送信する
  await page.click('#member-form button[type="submit"]');
  await expect(page.locator('#member-dialog')).not.toBeVisible();

  // 表に表示されていることを確認する
  await expect(page.locator('#members-body')).toContainText('テスト太郎');
});

test('E1.3 edit a member via UI', async ({ page, request }) => {
  await seedStandardMembers(request);
  await page.goto('/');
  await page.waitForSelector('#members-body tr');

  // 先頭の編集ボタンをクリックする
  await page.click('#members-body tr:first-child button:has-text("編集")');
  await expect(page.locator('#member-dialog')).toBeVisible();

  // 名前を変更する
  await page.fill('#form-name', '変更後の名前');
  await page.click('#member-form button[type="submit"]');
  await expect(page.locator('#member-dialog')).not.toBeVisible();

  await expect(page.locator('#members-body')).toContainText('変更後の名前');
});

test('E1.4 deactivate a member', async ({ page, request }) => {
  await seedStandardMembers(request);
  await page.goto('/');
  await page.waitForSelector('#members-body tr');

  const initialRows = await page.locator('#members-body tr').count();

  // 先頭の無効化ボタンをクリックし、確認ダイアログを承認する
  await page.click('#members-body tr:first-child button:has-text("無効化")');
  await expect(page.locator('#confirm-dialog')).toBeVisible();
  await page.click('[data-testid="confirm-ok"]');
  await expect(page.locator('#members-body tr')).toHaveCount(initialRows - 1);
});

test('E1.5 show inactive members', async ({ page, request }) => {
  await seedStandardMembers(request);
  await page.goto('/');
  await page.waitForSelector('#members-body tr');

  // 1件を無効化する
  await page.click('#members-body tr:first-child button:has-text("無効化")');
  await expect(page.locator('#confirm-dialog')).toBeVisible();
  await page.click('[data-testid="confirm-ok"]');
  await expect(page.locator('#confirm-dialog')).not.toBeVisible();

  // 無効メンバー表示を確認する
  await page.check('#show-inactive');

  // 「無効」ステータスが表示されるはず
  await expect(page.locator('#members-body')).toContainText('無効');
});

test('E1.7 language switch to English', async ({ page }) => {
  await page.goto('/');

  await page.selectOption('#lang-select', 'en');

  await expect(page.locator('#app-title')).toHaveText('Leader Management');
  await expect(page.locator('#th-name')).toHaveText('Name');
  await expect(page.locator('#th-attributes')).toHaveText('Attributes');
});

test('register and edit member unavailable periods (month and date range) via UI', async ({
  page,
  request,
}) => {
  await seedStandardMembers(request);
  await page.goto('/');
  await page.waitForSelector('#members-body tr');

  // 先頭メンバーの編集ダイアログを開く
  await page.click('#members-body tr:first-child button:has-text("編集")');
  await expect(page.locator('#member-dialog')).toBeVisible();

  // 1. 月単位（2027年1月）を追加
  await page.fill('#form-unavail-reason', '帰省');
  await page.fill('#form-unavail-month', '2027-01');
  await page.click('#btn-add-unavail-month');
  await expect(page.locator('#unavail-list')).toContainText('2027年1月 (帰省)');

  // 2. 日付・期間（2027-03-14 ~ 2027-03-21）を追加
  await page.fill('#form-unavail-reason', '出張');
  await page.fill('#form-unavail-start', '2027-03-14');
  await page.fill('#form-unavail-end', '2027-03-21');
  await page.click('#btn-add-unavail-range');
  await expect(page.locator('#unavail-list')).toContainText('2027-03-14 ~ 2027-03-21 (出張)');

  // 保存して一覧に「不可 2件」バッジが表示されることを確認
  await page.click('#member-form button[type="submit"]');
  await expect(page.locator('#member-dialog')).not.toBeVisible();
  await expect(page.locator('#members-body tr:first-child')).toContainText('不可 2件');

  // 再度開いて永続化を確認し、1件削除して保存
  await page.click('#members-body tr:first-child button:has-text("編集")');
  await expect(page.locator('#unavail-list li')).toHaveCount(2);
  await page.locator('#unavail-list li').first().locator('button').click();
  await expect(page.locator('#unavail-list li')).toHaveCount(1);
  await page.click('#member-form button[type="submit"]');
  await expect(page.locator('#member-dialog')).not.toBeVisible();
  await expect(page.locator('#members-body tr:first-child')).toContainText('不可 1件');
});

test('register and edit recurring unavailable Sundays (Nth Sunday) via UI', async ({
  page,
  request,
}) => {
  await seedStandardMembers(request);
  await page.goto('/');
  await page.waitForSelector('#members-body tr');

  // 先頭メンバーの編集ダイアログを開く
  await page.click('#members-body tr:first-child button:has-text("編集")');
  await expect(page.locator('#member-dialog')).toBeVisible();

  // 第3日曜・第4日曜をチェックして保存
  await page.check('#form-unavail-week-3');
  await page.check('#form-unavail-week-4');
  await page.click('#member-form button[type="submit"]');
  await expect(page.locator('#member-dialog')).not.toBeVisible();

  // 一覧に「毎月 第3・第4日曜不可」バッジが表示される
  await expect(page.locator('#members-body tr:first-child')).toContainText('毎月 第3・第4日曜不可');

  // 再度開いてチェック状態が維持されていることを確認し、第4日曜を解除して保存
  await page.click('#members-body tr:first-child button:has-text("編集")');
  await expect(page.locator('#form-unavail-week-3')).toBeChecked();
  await expect(page.locator('#form-unavail-week-4')).toBeChecked();
  await page.uncheck('#form-unavail-week-4');
  await page.click('#member-form button[type="submit"]');
  await expect(page.locator('#member-dialog')).not.toBeVisible();

  await expect(page.locator('#members-body tr:first-child')).toContainText('毎月 第3日曜不可');

  // 英語表示の確認
  await page.selectOption('#lang-select', 'en');
  await expect(page.locator('#members-body tr:first-child')).toContainText('Off: 3rd Sun');
});
