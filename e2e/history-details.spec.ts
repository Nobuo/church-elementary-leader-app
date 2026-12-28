import { test, expect } from '@playwright/test';
import {
  resetDatabase,
  seedStandardMembers,
  seedSchedule,
  seedAssignments,
} from './helpers/test-data';

const BASE = 'http://localhost:3001';

test.beforeEach(async ({ request }) => {
  await resetDatabase(request);
  await seedStandardMembers(request);
});

test('履歴ダイアログで各履歴を展開すると変更前後の詳細差分が表示される', async ({
  page,
  request,
}) => {
  await page.goto('/');
  const year = parseInt(await page.locator('#fiscal-year').inputValue());

  const schedules = await seedSchedule(request, year, 5);
  const targetSchedule = schedules.filter((s: { isExcluded: boolean }) => !s.isExcluded)[0];

  // スケジュールにメモを設定
  await request.put(`${BASE}/api/schedules/${targetSchedule.id}/note`, {
    data: {
      noteJa: '献血サンデーでサブホール不可',
      noteEn: 'Sub-hall unavailable for blood drive',
    },
  });

  // 割り当て生成後にメンバー交代を実行
  const gen = await seedAssignments(request, year, 5);
  const firstAssignment = gen.assignments[0];
  const oldMember = firstAssignment.members[0];
  const allMembers = (await (await request.get(`${BASE}/api/members`)).json()) as Array<{
    id: string;
    name: string;
  }>;
  const assignedIds = new Set(firstAssignment.members.map((m: { id: string }) => m.id));
  const replacement = allMembers.find((m) => !assignedIds.has(m.id))!;

  await request.put(`${BASE}/api/assignments/${firstAssignment.id}/adjust`, {
    data: { oldMemberId: oldMember.id, newMemberId: replacement.id },
  });

  // 履歴ダイアログを開く
  await page.click('#btn-open-history');
  const dialog = page.locator('#history-dialog');
  await expect(dialog).toBeVisible();

  // 1件目（最新のメンバー交代）を展開
  const adjustRow = dialog.locator('[data-history-entry-id]').first();
  await expect(adjustRow).toContainText('メンバー交代の前');
  await adjustRow.locator('summary').click();

  const adjustDetail = adjustRow.locator('[data-history-detail]');
  await expect(adjustDetail).toBeVisible();
  await expect(adjustDetail).toContainText('割り当ての変更');
  await expect(adjustDetail).toContainText(oldMember.name);
  await expect(adjustDetail).toContainText(replacement.name);

  // メモ変更の履歴も同時に展開できること（非排他アコーディオン）
  const noteRow = dialog.locator('[data-history-entry-id]', { hasText: 'メモ変更の前' }).first();
  await expect(noteRow).toBeVisible();
  await noteRow.locator('summary').click();

  const noteDetail = noteRow.locator('[data-history-detail]');
  await expect(noteDetail).toBeVisible();
  await expect(noteDetail).toContainText('スケジュール・メモの変更');
  await expect(noteDetail).toContainText('献血サンデーでサブホール不可');
  await expect(noteDetail).toContainText('Sub-hall unavailable for blood drive');

  // 1件目の展開が閉じていないこと（並べて比較できる）
  await expect(adjustDetail).toBeVisible();
});
