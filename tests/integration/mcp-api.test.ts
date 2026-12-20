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
    });
  });
});
