import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createTestApp, seedStandardMembers, type TestApp } from './helpers/setup';

const TEST_TOKEN = 'test-shared-secret-token-12345';

describe('MCP API (/mcp)', () => {
  let t: TestApp;

  beforeEach(() => {
    t = createTestApp({ mcpAuthToken: TEST_TOKEN });
  });

  afterEach(() => {
    t.close();
  });

  function mcpCall(method: string, params?: Record<string, unknown>, id: number = 1) {
    return t.request
      .post('/mcp')
      .set('Authorization', `Bearer ${TEST_TOKEN}`)
      .send({ jsonrpc: '2.0', id, method, params });
  }

  async function callTool(name: string, args: Record<string, unknown> = {}) {
    const res = await mcpCall('tools/call', { name, arguments: args }).expect(200);
    expect(res.body.error).toBeUndefined();
    return res.body.result as {
      content: Array<{ type: string; text: string }>;
      structuredContent?: unknown;
      isError: boolean;
    };
  }

  describe('Shared token authentication', () => {
    it('rejects requests without Authorization header', async () => {
      const res = await t.request
        .post('/mcp')
        .send({ jsonrpc: '2.0', id: 1, method: 'ping' })
        .expect(401);
      expect(res.headers['www-authenticate']).toMatch(/Bearer/);
      expect(res.body.error.code).toBe(-32001);
    });

    it('rejects requests with wrong token', async () => {
      await t.request
        .post('/mcp')
        .set('Authorization', 'Bearer wrong-token')
        .send({ jsonrpc: '2.0', id: 1, method: 'ping' })
        .expect(401);
    });

    it('rejects GET /mcp with 405 when authenticated', async () => {
      await t.request.get('/mcp').set('Authorization', `Bearer ${TEST_TOKEN}`).expect(405);
    });
  });

  describe('Protocol handshake', () => {
    it('handles initialize, notifications/initialized, ping, and tools/list', async () => {
      const initRes = await mcpCall('initialize', {
        protocolVersion: '2025-03-26',
        clientInfo: { name: 'ios-test', version: '1.0.0' },
      }).expect(200);

      expect(initRes.body.result.protocolVersion).toBe('2025-03-26');
      expect(initRes.body.result.serverInfo.name).toBe('church-elementary-leader-app');

      await t.request
        .post('/mcp')
        .set('Authorization', `Bearer ${TEST_TOKEN}`)
        .send({ jsonrpc: '2.0', method: 'notifications/initialized' })
        .expect(202);

      const pingRes = await mcpCall('ping').expect(200);
      expect(pingRes.body.result).toEqual({});

      const toolsRes = await mcpCall('tools/list').expect(200);
      const toolNames = (toolsRes.body.result.tools as Array<{ name: string }>).map(
        (tool) => tool.name,
      );
      expect(toolNames).toContain('list_members');
      expect(toolNames).toContain('register_member');
      expect(toolNames).toContain('generate_monthly_assignments');
      expect(toolNames).toContain('adjust_assignment');
      expect(toolNames).toContain('export_line_message');
    });
  });

  describe('Member read/write via MCP', () => {
    it('registers, lists, updates, deactivates, and reactivates a member', async () => {
      const created = await callTool('register_member', {
        name: '山田花子',
        gender: 'FEMALE',
        language: 'BOTH',
        gradeGroup: 'UPPER',
        memberType: 'PARENT_SINGLE',
        sameGenderOnly: false,
      });
      expect(created.isError).toBe(false);
      const member = created.structuredContent as { id: string; name: string; isActive: boolean };
      expect(member.name).toBe('山田花子');
      expect(member.isActive).toBe(true);

      const listRes = await callTool('list_members', { activeOnly: true });
      const listed = (listRes.structuredContent as { members: Array<{ id: string }> }).members;
      expect(listed.some((m) => m.id === member.id)).toBe(true);

      const updated = await callTool('update_member', {
        id: member.id,
        notes: 'iPhoneから更新',
      });
      expect((updated.structuredContent as { notes: string }).notes).toBe('iPhoneから更新');

      const deactivated = await callTool('deactivate_member', { id: member.id });
      expect((deactivated.structuredContent as { isActive: boolean }).isActive).toBe(false);

      const reactivated = await callTool('reactivate_member', { id: member.id });
      expect((reactivated.structuredContent as { isActive: boolean }).isActive).toBe(true);
    });
  });

  describe('Schedule and assignment workflow via MCP', () => {
    it('generates schedules, updates flags, generates assignments, adjusts, and exports LINE text', async () => {
      await seedStandardMembers(t.request);

      const genSched = await callTool('generate_monthly_schedule', { year: 2027, month: 5 });
      expect(genSched.isError).toBe(false);
      const schedules = (
        genSched.structuredContent as { schedules: Array<{ id: string; date: string }> }
      ).schedules;
      expect(schedules.length).toBeGreaterThanOrEqual(4);

      const toggled = await callTool('toggle_schedule_flag', {
        id: schedules[0].id,
        flag: 'event',
      });
      expect((toggled.structuredContent as { isEvent: boolean }).isEvent).toBe(true);

      const named = await callTool('set_schedule_event_name', {
        id: schedules[0].id,
        eventNameJa: '母の日イベント',
        eventNameEn: "Mother's Day",
      });
      expect((named.structuredContent as { eventNameJa: string }).eventNameJa).toBe(
        '母の日イベント',
      );

      const genAssign = await callTool('generate_monthly_assignments', { year: 2027, month: 5 });
      expect(genAssign.isError).toBe(false);
      const assignmentsResult = genAssign.structuredContent as {
        assignments: Array<{ id: string | null; date: string; members: Array<{ id: string }> }>;
      };
      const firstAssignment = assignmentsResult.assignments.find(
        (a) => a.id !== null && a.members.length > 0,
      );
      expect(firstAssignment).toBeDefined();

      const targetMemberId = firstAssignment!.members[0].id;
      const unassignRes = await callTool('unassign_member', {
        assignmentId: firstAssignment!.id!,
        memberId: targetMemberId,
      });
      expect(unassignRes.isError).toBe(false);

      const candidatesRes = await callTool('list_assignment_candidates', {
        date: firstAssignment!.date,
        includeNonRecommended: true,
      });
      const candidates = (candidatesRes.structuredContent as { candidates: Array<{ id: string }> })
        .candidates;
      expect(candidates.length).toBeGreaterThan(0);

      const assignRes = await callTool('assign_to_vacant_slot', {
        assignmentId: firstAssignment!.id!,
        memberId: targetMemberId,
      });
      expect(assignRes.isError).toBe(false);

      const countsRes = await callTool('get_assignment_counts', { fiscalYear: 2027 });
      expect((countsRes.structuredContent as { fiscalYear: number }).fiscalYear).toBe(2027);

      const lineRes = await callTool('export_line_message', { year: 2027, month: 5, lang: 'ja' });
      expect((lineRes.structuredContent as { text: string }).text).toContain('2027');

      const bilingualLineRes = await callTool('export_line_message', {
        year: 2027,
        month: 5,
        lang: 'both',
      });
      const bilingualText = (bilingualLineRes.structuredContent as { text: string }).text;
      expect(bilingualText).toContain('📅 2027/5 Leader Schedule');
      expect(bilingualText).toContain('📅 2027年5月 リーダー担当表');

      // Generate June and verify range=all_future covers both May and June
      await callTool('generate_monthly_schedule', { year: 2027, month: 6 });
      await callTool('generate_monthly_assignments', { year: 2027, month: 6 });
      const multiMonthRes = await callTool('export_line_message', {
        year: 2027,
        month: 5,
        lang: 'both',
        range: 'all_future',
      });
      const multiData = multiMonthRes.structuredContent as {
        text: string;
        startMonth: number;
        endMonth: number;
        monthCount: number;
      };
      expect(multiData.startMonth).toBe(5);
      expect(multiData.endMonth).toBe(6);
      expect(multiData.monthCount).toBe(2);
      expect(multiData.text).toContain('📅 2027/5-6 Leader Schedule');
      expect(multiData.text).toContain('📅 2027年5月〜6月 リーダー担当表');
    });
  });

  describe('MCP annotations, explicit flags, atomic dryRun tools, and audit reason', () => {
    it('exposes MCP tool annotations on every tool in tools/list', async () => {
      const toolsRes = await mcpCall('tools/list').expect(200);
      const tools = toolsRes.body.result.tools as Array<{
        name: string;
        annotations?: {
          readOnlyHint: boolean;
          destructiveHint: boolean;
          idempotentHint: boolean;
          openWorldHint: boolean;
        };
      }>;
      expect(tools.length).toBeGreaterThanOrEqual(28);

      for (const tool of tools) {
        expect(tool.annotations, `missing annotations on ${tool.name}`).toBeDefined();
        expect(typeof tool.annotations!.readOnlyHint).toBe('boolean');
        expect(typeof tool.annotations!.destructiveHint).toBe('boolean');
        expect(typeof tool.annotations!.idempotentHint).toBe('boolean');
      }

      const byName = new Map(tools.map((tool) => [tool.name, tool]));
      expect(byName.get('list_assignments')?.annotations?.readOnlyHint).toBe(true);
      expect(byName.get('update_day_plan')?.annotations?.readOnlyHint).toBe(false);
      expect(byName.get('update_day_plan')?.annotations?.idempotentHint).toBe(true);
      expect(byName.get('set_schedule_flag')?.annotations?.idempotentHint).toBe(true);
      expect(byName.get('delete_monthly_assignments')?.annotations?.destructiveHint).toBe(true);
      expect(byName.get('swap_assignments')?.annotations).toBeDefined();
      expect(byName.get('manage_member_unavailability')?.annotations).toBeDefined();
    });

    it('supports explicit set_schedule_flag and toggle_schedule_flag with explicit value + dryRun', async () => {
      const genSched = await callTool('generate_monthly_schedule', { year: 2027, month: 6 });
      const scheduleId = (genSched.structuredContent as { schedules: Array<{ id: string }> })
        .schedules[0].id;

      // dryRun では DB を変更しない
      const preview = await callTool('set_schedule_flag', {
        id: scheduleId,
        flag: 'splitClass',
        value: true,
        dryRun: true,
      });
      expect(preview.isError).toBe(false);
      const previewData = preview.structuredContent as {
        dryRun: boolean;
        applied: boolean;
        before: { isSplitClass: boolean };
        after: { isSplitClass: boolean };
      };
      expect(previewData.dryRun).toBe(true);
      expect(previewData.applied).toBe(false);
      expect(previewData.before.isSplitClass).toBe(false);
      expect(previewData.after.isSplitClass).toBe(true);

      // 実際にはまだ false のまま
      const check1 = await callTool('list_schedules', { year: 2027, month: 6 });
      expect(
        (check1.structuredContent as { schedules: Array<{ isSplitClass: boolean }> }).schedules[0]
          .isSplitClass,
      ).toBe(false);

      // 明示指定で2回呼んでもべき等
      await callTool('set_schedule_flag', { id: scheduleId, flag: 'splitClass', value: true });
      const second = await callTool('set_schedule_flag', {
        id: scheduleId,
        flag: 'splitClass',
        value: true,
      });
      expect(
        (second.structuredContent as { after: { isSplitClass: boolean } }).after.isSplitClass,
      ).toBe(true);

      // toggle_schedule_flag でも明示 value が効く
      const explicitToggle = await callTool('toggle_schedule_flag', {
        id: scheduleId,
        flag: 'splitClass',
        value: false,
      });
      expect((explicitToggle.structuredContent as { isSplitClass: boolean }).isSplitClass).toBe(
        false,
      );
    });

    it('supports update_day_plan with dryRun preview, atomic execution, reason audit log, and single-step restore', async () => {
      // 履歴有効な独立サーバーで検証
      const { createDatabase } = await import('@infrastructure/persistence/database');
      const { SqliteMemberRepository } =
        await import('@infrastructure/persistence/sqlite-member-repository');
      const { SqliteScheduleRepository } =
        await import('@infrastructure/persistence/sqlite-schedule-repository');
      const { SqliteAssignmentRepository } =
        await import('@infrastructure/persistence/sqlite-assignment-repository');
      const { createServer } = await import('@presentation/server');
      const supertest = (await import('supertest')).default;

      const db = createDatabase(':memory:');
      try {
        const app = createServer(
          new SqliteMemberRepository(db),
          new SqliteScheduleRepository(db),
          new SqliteAssignmentRepository(db),
          { db, mcpAuthToken: TEST_TOKEN },
        );
        const req = supertest(app);
        const members = await seedStandardMembers(req);

        const call = async (name: string, args: Record<string, unknown> = {}) => {
          const res = await req
            .post('/mcp')
            .set('Authorization', `Bearer ${TEST_TOKEN}`)
            .send({
              jsonrpc: '2.0',
              id: 1,
              method: 'tools/call',
              params: { name, arguments: args },
            })
            .expect(200);
          return res.body.result as { structuredContent: unknown; isError: boolean };
        };

        const schedRes = await call('generate_monthly_schedule', { year: 2027, month: 4 });
        const target = (
          schedRes.structuredContent as { schedules: Array<{ id: string; date: string }> }
        ).schedules[0];

        // まず分級日にして割り当て生成
        await call('set_schedule_flag', { id: target.id, flag: 'splitClass', value: true });
        await call('generate_monthly_assignments', { year: 2027, month: 4 });

        const histBeforeDryRun = (
          (await call('list_history')).structuredContent as { entries: unknown[] }
        ).entries.length;

        // dryRun: 分級→合同へ変更＋3名指定をプレビュー（DB/履歴を変更しない）
        const dryRes = await call('update_day_plan', {
          date: target.date,
          mode: 'combined',
          leaderCount: 3,
          memberIds: [members[0].id, members[1].id, members[5].id],
          dryRun: true,
          reason: 'テスト確認用プレビュー',
        });
        expect(dryRes.isError).toBe(false);
        const dryData = dryRes.structuredContent as {
          dryRun: boolean;
          applied: boolean;
          before: { schedule: { isSplitClass: boolean }; groups: unknown[] };
          after: { schedule: { isSplitClass: boolean }; groups: Array<{ members: unknown[] }> };
        };
        expect(dryData.dryRun).toBe(true);
        expect(dryData.applied).toBe(false);
        expect(dryData.before.schedule.isSplitClass).toBe(true);
        expect(dryData.before.groups).toHaveLength(2);
        expect(dryData.after.schedule.isSplitClass).toBe(false);
        expect(dryData.after.groups).toHaveLength(1);
        expect(dryData.after.groups[0].members).toHaveLength(3);

        // dryRun 後は履歴が増えていない
        const histAfterDryRun = (
          (await call('list_history')).structuredContent as { entries: unknown[] }
        ).entries.length;
        expect(histAfterDryRun).toBe(histBeforeDryRun);

        // 本番適用（reason 付き）
        const applyRes = await call('update_day_plan', {
          date: target.date,
          mode: 'combined',
          leaderCount: 3,
          memberIds: [members[0].id, members[1].id, members[5].id],
          dryRun: false,
          reason: '本人依頼：今週は合同に変更',
        });
        expect(applyRes.isError).toBe(false);
        expect((applyRes.structuredContent as { applied: boolean }).applied).toBe(true);

        // 履歴に 1 件だけ追加され、reason が記録されている
        const histEntries = (
          (await call('list_history')).structuredContent as {
            entries: Array<{ id: number; action: string; source: string }>;
          }
        ).entries;
        expect(histEntries).toHaveLength(histBeforeDryRun + 1);
        expect(histEntries[0].source).toBe('mcp');
        expect(histEntries[0].action).toContain(`update_day_plan (${target.date})`);
        expect(histEntries[0].action).toContain('本人依頼：今週は合同に変更');

        // その1回のスナップショットを復元すると、分級(2グループ)へ丸ごと戻る
        await call('restore_history', { id: histEntries[0].id });
        const afterRestoreSchedules = (
          (await call('list_schedules', { year: 2027, month: 4 })).structuredContent as {
            schedules: Array<{ date: string; isSplitClass: boolean }>;
          }
        ).schedules;
        expect(afterRestoreSchedules.find((s) => s.date === target.date)?.isSplitClass).toBe(true);

        const afterRestoreAssignments = (
          (await call('list_assignments', { year: 2027, month: 4 })).structuredContent as Array<{
            date: string;
          }>
        ).filter((a) => a.date === target.date);
        expect(afterRestoreAssignments).toHaveLength(2);
      } finally {
        db.close();
      }
    });

    it('supports swap_assignments (dryRun + atomic apply) and manage_member_unavailability with conflict detection', async () => {
      const members = await seedStandardMembers(t.request);
      await callTool('generate_monthly_schedule', { year: 2027, month: 7 });
      const gen = await callTool('generate_monthly_assignments', { year: 2027, month: 7 });
      const assigns = (
        gen.structuredContent as {
          assignments: Array<{ id: string; date: string; members: Array<{ id: string }> }>;
        }
      ).assignments;

      // 異なる2日間で重複しない2名を探してスワップ
      const a0 = assigns[0];
      const a1 = assigns[1];
      const mA = a0.members.find((m) => !a1.members.some((x) => x.id === m.id))!;
      const mB = a1.members.find((m) => !a0.members.some((x) => x.id === m.id))!;

      const drySwap = await callTool('swap_assignments', {
        assignmentIdA: a0.id,
        memberIdA: mA.id,
        assignmentIdB: a1.id,
        memberIdB: mB.id,
        dryRun: true,
      });
      expect(drySwap.isError).toBe(false);
      expect((drySwap.structuredContent as { applied: boolean }).applied).toBe(false);

      const appliedSwap = await callTool('swap_assignments', {
        assignmentIdA: a0.id,
        memberIdA: mA.id,
        assignmentIdB: a1.id,
        memberIdB: mB.id,
        reason: '保護者同士の交代依頼',
      });
      expect(appliedSwap.isError).toBe(false);
      const swapData = appliedSwap.structuredContent as {
        applied: boolean;
        after: Array<{ members: Array<{ id: string }> }>;
      };
      expect(swapData.applied).toBe(true);
      expect(swapData.after[0].members.some((m) => m.id === mB.id)).toBe(true);
      expect(swapData.after[1].members.some((m) => m.id === mA.id)).toBe(true);

      // manage_member_unavailability: 既に 2027-07 に割り当てがあるメンバーを 2027-07 不可にしようとすると競合を報告
      const unavailDry = await callTool('manage_member_unavailability', {
        action: 'add',
        memberId: mB.id,
        month: '2027-07',
        periodReason: '夏休み帰省',
        dryRun: true,
      });
      expect(unavailDry.isError).toBe(false);
      const unavailDryData = unavailDry.structuredContent as {
        applied: boolean;
        conflictingAssignments: Array<{ date: string }>;
        after: Array<{ startDate: string; endDate: string }>;
      };
      expect(unavailDryData.applied).toBe(false);
      expect(unavailDryData.after).toHaveLength(1);
      expect(unavailDryData.after[0].startDate).toBe('2027-07-01');
      expect(unavailDryData.after[0].endDate).toBe('2027-07-31');
      expect(unavailDryData.conflictingAssignments.length).toBeGreaterThanOrEqual(1);

      // 本番追加 → list → remove
      const unavailAdd = await callTool('manage_member_unavailability', {
        action: 'add',
        memberId: members[0].id,
        month: '2027-08',
        periodReason: '帰省',
        reason: '本人連絡による8月休み登録',
      });
      expect(unavailAdd.isError).toBe(false);
      const createdPeriodId = (unavailAdd.structuredContent as { affectedPeriod: { id: string } })
        .affectedPeriod.id;

      const unavailList = await callTool('manage_member_unavailability', {
        action: 'list',
        memberId: members[0].id,
      });
      expect(
        (unavailList.structuredContent as { after: Array<{ id: string }> }).after.map((p) => p.id),
      ).toContain(createdPeriodId);

      const unavailRemove = await callTool('manage_member_unavailability', {
        action: 'remove',
        memberId: members[0].id,
        unavailabilityId: createdPeriodId,
        reason: '予定変更のため解除',
      });
      expect((unavailRemove.structuredContent as { after: unknown[] }).after).toHaveLength(0);
    });

    it('reports HELPER_ONLY_GROUP warning in update_day_plan dryRun when a group has only helpers', async () => {
      const h1 = (
        await callTool('register_member', {
          name: 'HelperA',
          gender: 'FEMALE',
          language: 'BOTH',
          gradeGroup: 'UPPER',
          memberType: 'HELPER',
          sameGenderOnly: false,
        })
      ).structuredContent as { id: string };
      const h2 = (
        await callTool('register_member', {
          name: 'HelperB',
          gender: 'FEMALE',
          language: 'JAPANESE',
          gradeGroup: 'UPPER',
          memberType: 'HELPER',
          sameGenderOnly: false,
        })
      ).structuredContent as { id: string };

      const genSched = await callTool('generate_monthly_schedule', { year: 2027, month: 9 });
      const firstDate = (genSched.structuredContent as { schedules: Array<{ date: string }> })
        .schedules[0].date;

      const dryPlan = await callTool('update_day_plan', {
        date: firstDate,
        mode: 'split',
        groups: [{ groupNumber: 1, memberIds: [h1.id, h2.id] }],
        dryRun: true,
      });
      expect(dryPlan.isError).toBe(false);
      const violations = (
        dryPlan.structuredContent as { violations: Array<{ type: string; messageKey: string }> }
      ).violations;
      expect(
        violations.some(
          (v) => v.type === 'HELPER_ONLY_GROUP' && v.messageKey === 'violations.helperOnlyGroup',
        ),
      ).toBe(true);
    });

    it('reports LANGUAGE_COMMUNICATION warning in update_day_plan dryRun and candidate picker', async () => {
      const enParent = (
        await callTool('register_member', {
          name: 'ClintTest',
          gender: 'MALE',
          language: 'ENGLISH',
          gradeGroup: 'LOWER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        })
      ).structuredContent as { id: string };
      const jpHelper1 = (
        await callTool('register_member', {
          name: 'HelperJP1',
          gender: 'FEMALE',
          language: 'JAPANESE',
          gradeGroup: 'UPPER',
          memberType: 'HELPER',
          sameGenderOnly: false,
        })
      ).structuredContent as { id: string };
      const jpHelper2 = (
        await callTool('register_member', {
          name: 'HelperJP2',
          gender: 'FEMALE',
          language: 'JAPANESE',
          gradeGroup: 'UPPER',
          memberType: 'HELPER',
          sameGenderOnly: false,
        })
      ).structuredContent as { id: string };

      const genSched = await callTool('generate_monthly_schedule', { year: 2027, month: 10 });
      const firstDate = (genSched.structuredContent as { schedules: Array<{ date: string }> })
        .schedules[0].date;

      const dryPlan = await callTool('update_day_plan', {
        date: firstDate,
        mode: 'combined',
        groups: [{ groupNumber: 1, memberIds: [enParent.id, jpHelper1.id, jpHelper2.id] }],
        dryRun: true,
      });
      expect(dryPlan.isError).toBe(false);
      const violations = (
        dryPlan.structuredContent as { violations: Array<{ type: string; messageKey: string }> }
      ).violations;
      expect(
        violations.some(
          (v) =>
            v.type === 'LANGUAGE_COMMUNICATION' &&
            v.messageKey === 'violations.languageCommunication',
        ),
      ).toBe(true);

      // 候補取得ツールで、すでに enParent + jpHelper1 が入っている合同日に jpHelper2 を選ぶと languageCommunication 警告が付く
      const candidatesRes = await callTool('list_assignment_candidates', {
        date: firstDate,
        excludeIds: [enParent.id, jpHelper1.id],
        partnerIds: [enParent.id, jpHelper1.id],
        includeNonRecommended: true,
      });
      expect(candidatesRes.isError).toBe(false);
      const candidates = (
        candidatesRes.structuredContent as {
          candidates: Array<{ id: string; warnings: string[]; recommended: boolean }>;
        }
      ).candidates;
      const helper2Candidate = candidates.find((c) => c.id === jpHelper2.id);
      expect(helper2Candidate).toBeDefined();
      expect(helper2Candidate?.recommended).toBe(false);
      expect(helper2Candidate?.warnings).toContain('languageCommunication');
    });

    it('enforces 3-week minimum interval (2 weeks off) in update_day_plan dryRun and candidate picker', async () => {
      const members = await seedStandardMembers(t.request);
      const m1 = members[0];
      const m2 = members[1];
      const m3 = members[2];

      // 2027年1月スケジュール生成 (1/3, 1/10, 1/17, 1/24, 1/31)
      await callTool('generate_monthly_schedule', { year: 2027, month: 1 });

      // 2027-01-10 に m1, m2, m3 を割り当て
      const jan10 = await callTool('update_day_plan', {
        date: '2027-01-10',
        mode: 'combined',
        groups: [{ groupNumber: 1, memberIds: [m1.id, m2.id, m3.id] }],
        dryRun: false,
      });
      expect(jan10.isError).toBe(false);

      // 2027-01-24（14日差: 1週空き）は MIN_INTERVAL 警告が出る
      const jan24Dry = await callTool('update_day_plan', {
        date: '2027-01-24',
        mode: 'combined',
        groups: [{ groupNumber: 1, memberIds: [m1.id, members[3].id, members[4].id] }],
        dryRun: true,
      });
      const jan24Viols = (jan24Dry.structuredContent as { violations: Array<{ type: string }> })
        .violations;
      expect(jan24Viols.some((v) => v.type === 'MIN_INTERVAL')).toBe(true);

      // 候補一覧でも 1/24 の m1 には minInterval 警告が付く
      const jan24Cands = await callTool('list_assignment_candidates', {
        date: '2027-01-24',
        includeNonRecommended: true,
      });
      const m1Jan24 = (
        jan24Cands.structuredContent as {
          candidates: Array<{ id: string; warnings: string[] }>;
        }
      ).candidates.find((c) => c.id === m1.id);
      expect(m1Jan24?.warnings).toContain('minInterval');

      // 2027-01-31（21日差: 2週空き）は MIN_INTERVAL 警告が出ない
      const jan31Dry = await callTool('update_day_plan', {
        date: '2027-01-31',
        mode: 'combined',
        groups: [{ groupNumber: 1, memberIds: [m1.id, members[3].id, members[4].id] }],
        dryRun: true,
      });
      const jan31Viols = (jan31Dry.structuredContent as { violations: Array<{ type: string }> })
        .violations;
      expect(jan31Viols.some((v) => v.type === 'MIN_INTERVAL')).toBe(false);

      const jan31Cands = await callTool('list_assignment_candidates', {
        date: '2027-01-31',
        includeNonRecommended: true,
      });
      const m1Jan31 = (
        jan31Cands.structuredContent as {
          candidates: Array<{ id: string; warnings: string[] }>;
        }
      ).candidates.find((c) => c.id === m1.id);
      expect(m1Jan31?.warnings).not.toContain('minInterval');
    });
  });
});
