import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createDatabase } from '@infrastructure/persistence/database';
import { SqliteMemberRepository } from '@infrastructure/persistence/sqlite-member-repository';
import { SqliteScheduleRepository } from '@infrastructure/persistence/sqlite-schedule-repository';
import { SqliteAssignmentRepository } from '@infrastructure/persistence/sqlite-assignment-repository';
import { createServer } from '@presentation/server';
import { createTestApp, seedSchedule, seedStandardMembers, type TestApp } from './helpers/setup';

describe('Member unavailabilities integration', () => {
  let t: TestApp;

  beforeEach(() => {
    t = createTestApp();
  });

  afterEach(() => {
    t.close();
  });

  it('persists unavailablePeriods via member PUT and POST/DELETE unavailabilities endpoints', async () => {
    const members = await seedStandardMembers(t.request);
    const target = members[0];

    // PUT で月単位の不可期間を保存
    const updated = await t.request
      .put(`/api/members/${target.id}`)
      .send({
        unavailablePeriods: [{ startDate: '2027-01-01', endDate: '2027-01-31', reason: '1月帰省' }],
      })
      .expect(200);
    expect(updated.body.unavailablePeriods).toHaveLength(1);
    expect(updated.body.unavailablePeriods[0].startDate).toBe('2027-01-01');
    expect(updated.body.unavailablePeriods[0].endDate).toBe('2027-01-31');

    // POST /unavailabilities で単発日を追加
    const added = await t.request
      .post(`/api/members/${target.id}/unavailabilities`)
      .send({ startDate: '2027-03-14', reason: '出張' })
      .expect(201);
    expect(added.body.after).toHaveLength(2);
    const addedId = added.body.affectedPeriod.id;

    // DELETE /unavailabilities/:unavailabilityId で削除
    const removed = await t.request
      .delete(`/api/members/${target.id}/unavailabilities/${addedId}`)
      .expect(200);
    expect(removed.body.after).toHaveLength(1);

    // GET /api/members でも永続化を確認
    const listRes = await t.request.get('/api/members').expect(200);
    const fetched = (listRes.body as Array<{ id: string; unavailablePeriods: unknown[] }>).find(
      (m) => m.id === target.id,
    );
    expect(fetched?.unavailablePeriods).toHaveLength(1);
  });

  it('excludes unavailable members during auto-generation and flags them in manual candidates', async () => {
    const members = await seedStandardMembers(t.request);
    const blockedMember = members[0];

    // 2027年1月丸ごと不可にする
    await t.request
      .post(`/api/members/${blockedMember.id}/unavailabilities`)
      .send({ month: '2027-01', reason: '1月不在' })
      .expect(201);

    const janSchedules = await seedSchedule(t.request, 2027, 1);
    const genRes = await t.request
      .post('/api/assignments/generate')
      .send({ year: 2027, month: 1 })
      .expect(200);

    const assignedMemberIds = (
      genRes.body.assignments as Array<{ members: Array<{ id: string }> }>
    ).flatMap((a) => a.members.map((m) => m.id));
    expect(assignedMemberIds).not.toContain(blockedMember.id);

    // 手動候補（デフォルト）では非表示
    const janDate = janSchedules[0].date;
    const defaultCandidates = await t.request
      .get(`/api/assignments/candidates?date=${janDate}`)
      .expect(200);
    expect(
      (defaultCandidates.body as Array<{ id: string }>).some((c) => c.id === blockedMember.id),
    ).toBe(false);

    // 入力サポート解除（includeNonRecommended=true）では unavailableDate 警告付きで表示
    const allCandidates = await t.request
      .get(`/api/assignments/candidates?date=${janDate}&includeNonRecommended=true`)
      .expect(200);
    const entry = (
      allCandidates.body as Array<{
        id: string;
        warnings: string[];
        hiddenByDefault: boolean;
      }>
    ).find((c) => c.id === blockedMember.id);
    expect(entry).toBeDefined();
    expect(entry?.warnings).toContain('unavailableDate');
    expect(entry?.hiddenByDefault).toBe(true);

    // 2027年2月の候補では通常通り選択可能
    const febSchedules = await seedSchedule(t.request, 2027, 2);
    const febCandidates = await t.request
      .get(`/api/assignments/candidates?date=${febSchedules[0].date}`)
      .expect(200);
    expect(
      (febCandidates.body as Array<{ id: string }>).some((c) => c.id === blockedMember.id),
    ).toBe(true);
  });

  it('snapshots and restores member_unavailabilities in history', async () => {
    const db = createDatabase(':memory:');
    try {
      const memberRepo = new SqliteMemberRepository(db);
      const scheduleRepo = new SqliteScheduleRepository(db);
      const assignmentRepo = new SqliteAssignmentRepository(db);
      const app = createServer(memberRepo, scheduleRepo, assignmentRepo, { db });

      const createRes = await request(app)
        .post('/api/members')
        .send({
          name: '履歴テスト',
          gender: 'FEMALE',
          language: 'BOTH',
          gradeGroup: 'UPPER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        })
        .expect(201);
      const memberId = createRes.body.id;

      await request(app)
        .post(`/api/members/${memberId}/unavailabilities`)
        .send({ month: '2027-01', reason: '帰省' })
        .expect(201);

      const histRes = await request(app).get('/api/history').expect(200);
      const beforeAddId = histRes.body.entries[0].id;
      expect(histRes.body.entries[0].action).toBe('manage_member_unavailability');

      // 不可期間追加前の版へ戻すと 0 件に戻る
      await request(app).post(`/api/history/${beforeAddId}/restore`).expect(200);
      const listAfterRestore = await request(app).get('/api/members').expect(200);
      expect(listAfterRestore.body[0].unavailablePeriods).toHaveLength(0);
    } finally {
      db.close();
    }
  });

  it('persists recurring unavailableWeeks and enforces them in auto-generation, candidates, manual adjust, and history restore', async () => {
    const db = createDatabase(':memory:');
    try {
      const memberRepo = new SqliteMemberRepository(db);
      const scheduleRepo = new SqliteScheduleRepository(db);
      const assignmentRepo = new SqliteAssignmentRepository(db);
      const app = createServer(memberRepo, scheduleRepo, assignmentRepo, { db });
      const req = request(app);

      const members = await seedStandardMembers(req);
      const target = members[0];

      // 不正な週番号は 400
      await req
        .put(`/api/members/${target.id}`)
        .send({ unavailableWeeks: [0] })
        .expect(400);
      await req
        .put(`/api/members/${target.id}`)
        .send({ unavailableWeeks: [6] })
        .expect(400);

      // 毎月 第3日曜・第4日曜を不可に設定
      const updated = await req
        .put(`/api/members/${target.id}`)
        .send({ unavailableWeeks: [4, 3] })
        .expect(200);
      expect(updated.body.unavailableWeeks).toEqual([3, 4]);

      // 2027年1月・2月で自動生成（1月の第3日曜=1/17, 第4日曜=1/24、2月の第3日曜=2/21, 第4日曜=2/28）
      await seedSchedule(req, 2027, 1);
      await seedSchedule(req, 2027, 2);
      const janGen = await req
        .post('/api/assignments/generate')
        .send({ year: 2027, month: 1 })
        .expect(200);
      const febGen = await req
        .post('/api/assignments/generate')
        .send({ year: 2027, month: 2 })
        .expect(200);

      const blockedDates = new Set(['2027-01-17', '2027-01-24', '2027-02-21', '2027-02-28']);
      for (const a of [
        ...(janGen.body.assignments as Array<{ date: string; members: Array<{ id: string }> }>),
        ...(febGen.body.assignments as Array<{ date: string; members: Array<{ id: string }> }>),
      ]) {
        if (blockedDates.has(a.date)) {
          expect(a.members.map((m) => m.id)).not.toContain(target.id);
        }
      }

      // 手動候補: 第3日曜(2027-01-17)はデフォルト非表示、includeNonRecommended=true で unavailableDate 警告
      const defCand3rd = await req.get('/api/assignments/candidates?date=2027-01-17').expect(200);
      expect((defCand3rd.body as Array<{ id: string }>).some((c) => c.id === target.id)).toBe(
        false,
      );

      const allCand3rd = await req
        .get('/api/assignments/candidates?date=2027-01-17&includeNonRecommended=true')
        .expect(200);
      const entry3rd = (
        allCand3rd.body as Array<{ id: string; warnings: string[]; hiddenByDefault: boolean }>
      ).find((c) => c.id === target.id);
      expect(entry3rd?.warnings).toContain('unavailableDate');
      expect(entry3rd?.hiddenByDefault).toBe(true);

      // 第2日曜(2027-01-10)は通常候補に表示される
      const defCand2nd = await req.get('/api/assignments/candidates?date=2027-01-10').expect(200);
      expect((defCand2nd.body as Array<{ id: string }>).some((c) => c.id === target.id)).toBe(true);

      // 第3日曜(2027-01-17)に手動差し替えすると UNAVAILABLE_DATE 警告が返る
      const thirdSunAssign = (
        janGen.body.assignments as Array<{
          id: string;
          date: string;
          members: Array<{ id: string }>;
        }>
      ).find((a) => a.date === '2027-01-17')!;
      const adjustRes = await req
        .put(`/api/assignments/${thirdSunAssign.id}/adjust`)
        .send({ oldMemberId: thirdSunAssign.members[0].id, newMemberId: target.id })
        .expect(200);
      expect(
        (adjustRes.body.violations as Array<{ type: string }>).some(
          (v) => v.type === 'UNAVAILABLE_DATE',
        ),
      ).toBe(true);

      // 履歴から update_member 前の版へ復元すると unavailableWeeks も [] に戻る
      const histRes = await req.get('/api/history').expect(200);
      const beforeUpdateEntry = (
        histRes.body.entries as Array<{ id: number; action: string }>
      ).find((e) => e.action === 'update_member')!;
      await req.post(`/api/history/${beforeUpdateEntry.id}/restore`).expect(200);
      const afterRestore = await req.get('/api/members').expect(200);
      const restoredTarget = (
        afterRestore.body as Array<{ id: string; unavailableWeeks: number[] }>
      ).find((m) => m.id === target.id);
      expect(restoredTarget?.unavailableWeeks).toEqual([]);
    } finally {
      db.close();
    }
  });
});
