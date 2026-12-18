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
    const createRes = await request(app)
      .post('/api/members')
      .send({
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
});
