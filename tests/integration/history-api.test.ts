import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createDatabase } from '@infrastructure/persistence/database';
import { HistoryService } from '@infrastructure/persistence/history-service';
import { SqliteMemberRepository } from '@infrastructure/persistence/sqlite-member-repository';
import { SqliteScheduleRepository } from '@infrastructure/persistence/sqlite-schedule-repository';
import { SqliteAssignmentRepository } from '@infrastructure/persistence/sqlite-assignment-repository';
import { createServer } from '@presentation/server';

const TEST_TOKEN = 'test-history-mcp-token-1234567890';

describe('Version History & Restore API (REST + MCP)', () => {
  let db: ReturnType<typeof createDatabase>;
  let app: ReturnType<typeof createServer>;

  beforeEach(() => {
    db = createDatabase(':memory:');
    const memberRepo = new SqliteMemberRepository(db);
    const scheduleRepo = new SqliteScheduleRepository(db);
    const assignmentRepo = new SqliteAssignmentRepository(db);
    app = createServer(memberRepo, scheduleRepo, assignmentRepo, {
      db,
      mcpAuthToken: TEST_TOKEN,
    });
  });

  it('captures snapshots before REST mutations and restores previous state with auto-backup', async () => {
    // 1. メンバーを登録（変更前は 0 名）
    const createRes = await request(app).post('/api/members').send({
      name: '山田太郎',
      gender: 'MALE',
      language: 'BOTH',
      gradeGroup: 'UPPER',
      memberType: 'PARENT_SINGLE',
    });
    expect(createRes.status).toBe(201);
    const memberId = createRes.body.id;

    // 2. メンバーを無効化（変更前は有効な 1 名）
    const deactRes = await request(app).post(`/api/members/${memberId}/deactivate`);
    expect(deactRes.status).toBe(200);
    expect(deactRes.body.isActive).toBe(false);

    // 3. 履歴一覧を取得（新しい順に 2 件）
    const histRes = await request(app).get('/api/history');
    expect(histRes.status).toBe(200);
    expect(histRes.body.entries).toHaveLength(2);
    expect(histRes.body.entries[0].action).toBe('deactivate_member');
    expect(histRes.body.entries[0].source).toBe('web');
    expect(histRes.body.entries[0].summary.members).toBe(1);

    const beforeDeactivateId = histRes.body.entries[0].id;

    // 4. 無効化前の版へ復元する
    const restoreRes = await request(app).post(`/api/history/${beforeDeactivateId}/restore`);
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.restoredId).toBe(beforeDeactivateId);
    expect(restoreRes.body.backupId).toBeGreaterThan(beforeDeactivateId);

    // 5. メンバーが有効状態に戻っていることを確認
    const listRes = await request(app).get('/api/members?activeOnly=false');
    expect(listRes.body).toHaveLength(1);
    expect(listRes.body[0].isActive).toBe(true);

    // 6. 復元前の自動バックアップも履歴に残っていることを確認
    const histAfterRes = await request(app).get('/api/history');
    expect(histAfterRes.body.entries[0].action).toBe(`restore_backup:#${beforeDeactivateId}`);
  });

  it('captures MCP mutations and allows list_history and restore_history via MCP', async () => {
    const mcpCall = (name: string, args: Record<string, unknown> = {}) =>
      request(app)
        .post('/mcp')
        .set('Authorization', `Bearer ${TEST_TOKEN}`)
        .send({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name, arguments: args },
        });

    const reg = await mcpCall('register_member', {
      name: '佐藤花子',
      gender: 'FEMALE',
      language: 'JAPANESE',
      gradeGroup: 'LOWER',
      memberType: 'HELPER',
    });
    expect(reg.status).toBe(200);
    expect(reg.body.result.isError).toBe(false);

    const hist = await mcpCall('list_history', { limit: 10 });
    expect(hist.status).toBe(200);
    const parsedHist = JSON.parse(hist.body.result.content[0].text);
    expect(parsedHist.entries).toHaveLength(1);
    expect(parsedHist.entries[0].source).toBe('mcp');
    expect(parsedHist.entries[0].action).toBe('register_member');
    expect(parsedHist.entries[0].summary.members).toBe(0);

    // 登録前の状態（0名）に戻す
    const restore = await mcpCall('restore_history', { id: parsedHist.entries[0].id });
    expect(restore.status).toBe(200);
    expect(restore.body.result.isError).toBe(false);

    const membersAfter = await mcpCall('list_members', { activeOnly: false });
    const parsedMembers = JSON.parse(membersAfter.body.result.content[0].text);
    expect(parsedMembers.members).toHaveLength(0);
  });

  it('prunes old snapshots beyond maxSnapshots limit', () => {
    const service = new HistoryService(db, 3);
    for (let i = 1; i <= 5; i++) {
      service.saveSnapshot(`action_${i}`, 'web');
    }
    const entries = service.listSnapshots(10);
    expect(entries).toHaveLength(3);
    expect(entries.map((e) => e.action)).toEqual(['action_5', 'action_4', 'action_3']);
  });

  it('returns detailed before/after diff via REST GET /api/history/:id and MCP get_history_detail', async () => {
    // 1. メンバー3名を作成
    const m1 = (
      await request(app).post('/api/members').send({
        name: '山田太郎',
        gender: 'MALE',
        language: 'BOTH',
        gradeGroup: 'UPPER',
        memberType: 'PARENT_SINGLE',
      })
    ).body;
    const m2 = (
      await request(app).post('/api/members').send({
        name: '佐藤花子',
        gender: 'FEMALE',
        language: 'JAPANESE',
        gradeGroup: 'UPPER',
        memberType: 'HELPER',
      })
    ).body;
    const m3 = (
      await request(app).post('/api/members').send({
        name: '鈴木一郎',
        gender: 'MALE',
        language: 'JAPANESE',
        gradeGroup: 'UPPER',
        memberType: 'PARENT_SINGLE',
      })
    ).body;

    // 2. スケジュール生成 → メモ更新 → グループ作成 → 空き枠割当 → メンバー交代
    const scheds = (
      await request(app).post('/api/schedules/generate').send({ year: 2027, month: 5 })
    ).body as Array<{ id: string; date: string }>;
    const targetSched = scheds[0];

    await request(app)
      .put(`/api/schedules/${targetSched.id}/note`)
      .send({ noteJa: '特別集会メモ', noteEn: 'Special gathering' })
      .expect(200);

    const createdGroup = (
      await request(app)
        .post('/api/assignments/group')
        .send({ scheduleId: targetSched.id, groupNumber: 1, memberId: m1.id })
        .expect(201)
    ).body;

    await request(app)
      .put(`/api/assignments/${createdGroup.assignment.id}/assign`)
      .send({ memberId: m2.id })
      .expect(200);

    await request(app)
      .put(`/api/assignments/${createdGroup.assignment.id}/adjust`)
      .send({ oldMemberId: m2.id, newMemberId: m3.id })
      .expect(200);

    const histList = (await request(app).get('/api/history?limit=20').expect(200)).body
      .entries as Array<{
      id: number;
      action: string;
    }>;

    // 最新: adjust_assignment (m2 -> m3)
    const adjustEntry = histList[0];
    expect(adjustEntry.action).toBe('adjust_assignment');
    const adjustDetail = (await request(app).get(`/api/history/${adjustEntry.id}`).expect(200))
      .body;
    expect(adjustDetail.comparedTo).toBe('current');
    expect(adjustDetail.diff.assignments).toHaveLength(1);
    expect(adjustDetail.diff.assignments[0].date).toBe(targetSched.date);
    expect(adjustDetail.diff.assignments[0].removedMembers).toEqual(['佐藤花子']);
    expect(adjustDetail.diff.assignments[0].addedMembers).toEqual(['鈴木一郎']);

    // メモ更新: set_schedule_note
    const noteEntry = histList.find((e) => e.action === 'set_schedule_note');
    expect(noteEntry).toBeDefined();
    const noteDetail = (await request(app).get(`/api/history/${noteEntry!.id}`).expect(200)).body;
    expect(noteDetail.comparedTo).toBe('next_snapshot');
    expect(noteDetail.diff.schedules).toHaveLength(1);
    expect(noteDetail.diff.schedules[0].changes).toEqual([
      { field: 'noteJa', before: null, after: '特別集会メモ' },
      { field: 'noteEn', before: null, after: 'Special gathering' },
    ]);

    // グループ作成・空き枠割当のアクション名も正しく記録されていること
    expect(histList.some((e) => e.action === 'create_assignment_group')).toBe(true);
    expect(histList.some((e) => e.action === 'assign_to_vacant_slot')).toBe(true);

    // MCP get_history_detail でも同じ詳細が取得できること
    const mcpDetailRes = await request(app)
      .post('/mcp')
      .set('Authorization', `Bearer ${TEST_TOKEN}`)
      .send({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'get_history_detail', arguments: { id: adjustEntry.id } },
      })
      .expect(200);
    expect(mcpDetailRes.body.result.isError).toBe(false);
    expect(mcpDetailRes.body.result.structuredContent.diff.assignments[0].addedMembers).toEqual([
      '鈴木一郎',
    ]);

    // 不正ID / 存在しないID のエラーハンドリング
    await request(app).get('/api/history/abc').expect(400);
    await request(app).get('/api/history/999999').expect(404);
  });
});
