import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createTestApp, seedStandardMembers, seedSchedule, type TestApp } from './helpers/setup';

interface GroupDto {
  id: string | null;
  scheduleId: string;
  date: string;
  groupNumber: number;
  gradeGroup: string;
  members: Array<{ id: string; name: string }>;
  vacantSlots: number;
}

describe('合同日・イベント日のリーダー人数（3人 / 4人）切り替え', () => {
  let t: TestApp;
  const testYear = new Date().getFullYear() + 1;
  const month = 5;

  beforeEach(() => {
    t = createTestApp();
  });
  afterEach(() => {
    t.close();
  });

  async function groupsOn(date: string): Promise<GroupDto[]> {
    const res = await t.request.get(`/api/assignments?year=${testYear}&month=${month}`).expect(200);
    return (res.body as GroupDto[]).filter((a) => a.date === date);
  }

  it('合同日の人数を3人から4人、4人から3人へ変更できる', async () => {
    const schedules = await seedSchedule(t.request, testYear, month);
    const target = schedules[0];
    expect(target.leaderCount).toBe(3);

    const res4 = await t.request
      .post(`/api/schedules/${target.id}/leader-count`)
      .send({ leaderCount: 4 })
      .expect(200);
    expect(res4.body.leaderCount).toBe(4);

    const res3 = await t.request
      .post(`/api/schedules/${target.id}/leader-count`)
      .send({ leaderCount: 3 })
      .expect(200);
    expect(res3.body.leaderCount).toBe(3);
  });

  it('無効な人数や分級日での人数変更は400を返す', async () => {
    const schedules = await seedSchedule(t.request, testYear, month);
    const target = schedules[0];

    await t.request
      .post(`/api/schedules/${target.id}/leader-count`)
      .send({ leaderCount: 2 })
      .expect(400);

    await t.request
      .post(`/api/schedules/${target.id}/leader-count`)
      .send({ leaderCount: 5 })
      .expect(400);

    await t.request.post(`/api/schedules/${target.id}/toggle-split-class`).expect(200);
    await t.request
      .post(`/api/schedules/${target.id}/leader-count`)
      .send({ leaderCount: 4 })
      .expect(400);
  });

  it('4人設定のイベント日・合同日を自動生成すると1グループ4人で生成される', async () => {
    await seedStandardMembers(t.request);
    const schedules = await seedSchedule(t.request, testYear, month);
    const eventDay = schedules[0];
    const normalDay = schedules[1];

    await t.request.post(`/api/schedules/${eventDay.id}/toggle-event`).expect(200);
    await t.request
      .post(`/api/schedules/${eventDay.id}/leader-count`)
      .send({ leaderCount: 4 })
      .expect(200);
    await t.request
      .post(`/api/schedules/${normalDay.id}/leader-count`)
      .send({ leaderCount: 4 })
      .expect(200);

    await t.request.post('/api/assignments/generate').send({ year: testYear, month }).expect(200);

    const eventGroups = await groupsOn(eventDay.date);
    expect(eventGroups).toHaveLength(1);
    expect(eventGroups[0].members).toHaveLength(4);
    expect(eventGroups[0].gradeGroup).toBe('MIXED');
    expect(eventGroups[0].vacantSlots).toBe(0);

    const normalGroups = await groupsOn(normalDay.date);
    expect(normalGroups).toHaveLength(1);
    expect(normalGroups[0].members).toHaveLength(4);
    expect(normalGroups[0].gradeGroup).toBe('MIXED');
    expect(normalGroups[0].vacantSlots).toBe(0);
  });

  it('イベント日を3人で生成した後でも、4人に変更して4人目を追加できる', async () => {
    const members = await seedStandardMembers(t.request);
    const schedules = await seedSchedule(t.request, testYear, month);
    const eventDay = schedules[0];

    // 1. イベント日に設定して3人で自動生成する
    await t.request.post(`/api/schedules/${eventDay.id}/toggle-event`).expect(200);
    await t.request.post('/api/assignments/generate').send({ year: testYear, month }).expect(200);

    const before = await groupsOn(eventDay.date);
    expect(before).toHaveLength(1);
    expect(before[0].members).toHaveLength(3);
    expect(before[0].vacantSlots).toBe(0);

    // 2. スケジュール設定で人数を4人に変更する
    await t.request
      .post(`/api/schedules/${eventDay.id}/leader-count`)
      .send({ leaderCount: 4 })
      .expect(200);

    // 空き枠が1つ増えていることを確認
    const afterChange = await groupsOn(eventDay.date);
    expect(afterChange[0].members).toHaveLength(3);
    expect(afterChange[0].vacantSlots).toBe(1);
    expect(afterChange[0].gradeGroup).toBe('MIXED');

    // 3. 4人目（非HELPER）を追加する
    const assignedIds = new Set(afterChange[0].members.map((m) => m.id));
    const fourth = members.find(
      (m: { id: string; memberType: string }) =>
        !assignedIds.has(m.id) && m.memberType !== 'HELPER',
    );
    expect(fourth).toBeTruthy();

    const assignRes = await t.request
      .put(`/api/assignments/${afterChange[0].id}/assign`)
      .send({ memberId: fourth.id })
      .expect(200);
    expect(assignRes.body.assignment.members).toHaveLength(4);
    expect(assignRes.body.assignment.vacantSlots).toBe(0);
    expect(assignRes.body.assignment.gradeGroup).toBe('MIXED');

    // 4. 永続化と担当回数集計に4人目が含まれることを確認
    const finalGroups = await groupsOn(eventDay.date);
    expect(finalGroups[0].members).toHaveLength(4);
    expect(finalGroups[0].vacantSlots).toBe(0);

    const countsRes = await t.request
      .get(`/api/assignments/counts?fiscalYear=${testYear}&includeFuture=true`)
      .expect(200);
    const fourthCount = countsRes.body.members.find((m: { id: string }) => m.id === fourth.id);
    expect(fourthCount.count).toBeGreaterThanOrEqual(1);
  });
});
