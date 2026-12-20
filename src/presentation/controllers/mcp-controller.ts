import { Router, Request, Response } from 'express';
import { MemberId } from '@shared/types';
import { isValidYear, isValidMonth, isValidDateString } from '@shared/validators';
import { Member } from '@domain/entities/member';
import { MemberRepository } from '@domain/repositories/member-repository';
import { ScheduleRepository } from '@domain/repositories/schedule-repository';
import { AssignmentRepository } from '@domain/repositories/assignment-repository';
import { listMembers } from '@application/use-cases/list-members';
import { registerMember } from '@application/use-cases/register-member';
import { updateMember } from '@application/use-cases/update-member';
import { deactivateMember, reactivateMember } from '@application/use-cases/deactivate-member';
import {
  generateMonthlySchedule,
  toggleExclusion,
  toggleEvent,
  toggleEbt,
  toggleSplitClass,
  updateSplitType,
  updateLeaderCount,
  setEventName,
  listSchedules,
} from '@application/use-cases/generate-monthly-schedule';
import {
  generateMonthlyAssignments,
  adjustAssignment,
  unassignMember,
  assignToVacantSlot,
  createAssignmentGroup,
  deleteAssignments,
  getAssignmentsForMonth,
} from '@application/use-cases/generate-assignments';
import { getAssignmentCounts } from '@application/use-cases/get-assignment-counts';
import { getAssignmentCandidates } from '@application/use-cases/get-assignment-candidates';
import { formatLineMessage } from '@domain/services/line-message-formatter';
import { verifyBearerToken } from '@infrastructure/config/mcp-token';
import { HistoryService } from '@infrastructure/persistence/history-service';

const MCP_PROTOCOL_VERSION = '2025-03-26';
const SERVER_INFO = {
  name: 'church-elementary-leader-app',
  version: '1.2.0',
};

interface JsonRpcRequest {
  jsonrpc?: unknown;
  id?: string | number | null;
  method?: unknown;
  params?: unknown;
}

interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const MCP_TOOLS: McpToolDefinition[] = [
  // --- Read tools ---
  {
    name: 'list_members',
    description: 'List leader members. By default returns active members only.',
    inputSchema: {
      type: 'object',
      properties: {
        activeOnly: { type: 'boolean', description: 'Return active members only (default: true)' },
      },
    },
  },
  {
    name: 'list_schedules',
    description: 'List Sunday schedules for a given year and month.',
    inputSchema: {
      type: 'object',
      properties: {
        year: { type: 'integer', minimum: 2000, maximum: 2100 },
        month: { type: 'integer', minimum: 1, maximum: 12 },
      },
      required: ['year', 'month'],
    },
  },
  {
    name: 'list_assignments',
    description: 'List assignments and constraint violations for a given year and month.',
    inputSchema: {
      type: 'object',
      properties: {
        year: { type: 'integer', minimum: 2000, maximum: 2100 },
        month: { type: 'integer', minimum: 1, maximum: 12 },
      },
      required: ['year', 'month'],
    },
  },
  {
    name: 'get_assignment_counts',
    description: 'Get fiscal-year assignment counts summary and per-member breakdown.',
    inputSchema: {
      type: 'object',
      properties: {
        fiscalYear: { type: 'integer', minimum: 2000, maximum: 2100 },
      },
      required: ['fiscalYear'],
    },
  },
  {
    name: 'list_assignment_candidates',
    description: 'List candidate members for substituting or filling a slot on a specific date.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'Date in YYYY-MM-DD format' },
        excludeIds: { type: 'array', items: { type: 'string' } },
        partnerIds: { type: 'array', items: { type: 'string' } },
        role: { type: 'string', description: 'UPPER, LOWER, or empty string' },
        includeNonRecommended: { type: 'boolean' },
      },
      required: ['date'],
    },
  },
  {
    name: 'export_line_message',
    description: 'Generate formatted LINE summary message for a given year and month.',
    inputSchema: {
      type: 'object',
      properties: {
        year: { type: 'integer', minimum: 2000, maximum: 2100 },
        month: { type: 'integer', minimum: 1, maximum: 12 },
        lang: { type: 'string', enum: ['ja', 'en'] },
      },
      required: ['year', 'month'],
    },
  },
  // --- Write tools ---
  {
    name: 'register_member',
    description: 'Register a new leader member.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        gender: { type: 'string', enum: ['MALE', 'FEMALE'] },
        language: { type: 'string', enum: ['JAPANESE', 'ENGLISH', 'BOTH'] },
        gradeGroup: { type: 'string', enum: ['UPPER', 'LOWER', 'ANY'] },
        memberType: { type: 'string', enum: ['PARENT_COUPLE', 'PARENT_SINGLE', 'HELPER'] },
        sameGenderOnly: { type: 'boolean' },
        spouseId: { type: ['string', 'null'] },
        availableDates: { type: ['array', 'null'], items: { type: 'string' } },
        notes: { type: 'string' },
        excludeFromAutoAssign: { type: 'boolean' },
      },
      required: ['name', 'gender', 'language', 'gradeGroup', 'memberType'],
    },
  },
  {
    name: 'update_member',
    description: 'Update an existing leader member.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        gender: { type: 'string', enum: ['MALE', 'FEMALE'] },
        language: { type: 'string', enum: ['JAPANESE', 'ENGLISH', 'BOTH'] },
        gradeGroup: { type: 'string', enum: ['UPPER', 'LOWER', 'ANY'] },
        memberType: { type: 'string', enum: ['PARENT_COUPLE', 'PARENT_SINGLE', 'HELPER'] },
        sameGenderOnly: { type: 'boolean' },
        spouseId: { type: ['string', 'null'] },
        availableDates: { type: ['array', 'null'], items: { type: 'string' } },
        notes: { type: 'string' },
        excludeFromAutoAssign: { type: 'boolean' },
      },
      required: ['id'],
    },
  },
  {
    name: 'deactivate_member',
    description: 'Deactivate a leader member.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
    },
  },
  {
    name: 'reactivate_member',
    description: 'Reactivate a deactivated leader member.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
    },
  },
  {
    name: 'generate_monthly_schedule',
    description: 'Generate Sunday schedules for a given year and month.',
    inputSchema: {
      type: 'object',
      properties: {
        year: { type: 'integer', minimum: 2000, maximum: 2100 },
        month: { type: 'integer', minimum: 1, maximum: 12 },
      },
      required: ['year', 'month'],
    },
  },
  {
    name: 'toggle_schedule_flag',
    description: 'Toggle a boolean flag (exclusion, event, ebt, splitClass) on a schedule.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        flag: { type: 'string', enum: ['exclusion', 'event', 'ebt', 'splitClass'] },
      },
      required: ['id', 'flag'],
    },
  },
  {
    name: 'set_schedule_event_name',
    description: 'Set or clear Japanese/English event name on a schedule.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        eventNameJa: { type: ['string', 'null'] },
        eventNameEn: { type: ['string', 'null'] },
      },
      required: ['id'],
    },
  },
  {
    name: 'update_schedule_split_type',
    description: 'Update split class type (standard or senior_discussion) on a schedule.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        splitType: { type: 'string', enum: ['standard', 'senior_discussion'] },
      },
      required: ['id', 'splitType'],
    },
  },
  {
    name: 'update_schedule_leader_count',
    description: 'Update leader count (3 or 4) on a combined-day schedule.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        leaderCount: { type: 'integer', enum: [3, 4] },
      },
      required: ['id', 'leaderCount'],
    },
  },
  {
    name: 'generate_monthly_assignments',
    description: 'Auto-generate leader assignments for unassigned Sundays in a month.',
    inputSchema: {
      type: 'object',
      properties: {
        year: { type: 'integer', minimum: 2000, maximum: 2100 },
        month: { type: 'integer', minimum: 1, maximum: 12 },
      },
      required: ['year', 'month'],
    },
  },
  {
    name: 'adjust_assignment',
    description: 'Replace a member in an existing assignment.',
    inputSchema: {
      type: 'object',
      properties: {
        assignmentId: { type: 'string' },
        oldMemberId: { type: 'string' },
        newMemberId: { type: 'string' },
      },
      required: ['assignmentId', 'oldMemberId', 'newMemberId'],
    },
  },
  {
    name: 'unassign_member',
    description: 'Remove a member from an assignment, leaving a vacant slot.',
    inputSchema: {
      type: 'object',
      properties: {
        assignmentId: { type: 'string' },
        memberId: { type: 'string' },
      },
      required: ['assignmentId', 'memberId'],
    },
  },
  {
    name: 'assign_to_vacant_slot',
    description: 'Assign a member to a vacant slot in an existing assignment.',
    inputSchema: {
      type: 'object',
      properties: {
        assignmentId: { type: 'string' },
        memberId: { type: 'string' },
      },
      required: ['assignmentId', 'memberId'],
    },
  },
  {
    name: 'create_assignment_group',
    description: 'Create a new assignment group with an initial member on a split-class day.',
    inputSchema: {
      type: 'object',
      properties: {
        scheduleId: { type: 'string' },
        groupNumber: { type: 'integer', enum: [1, 2] },
        memberId: { type: 'string' },
      },
      required: ['scheduleId', 'groupNumber', 'memberId'],
    },
  },
  {
    name: 'delete_assignments_by_date',
    description: 'Delete all assignments for a future date (YYYY-MM-DD).',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string' },
      },
      required: ['date'],
    },
  },
  {
    name: 'delete_monthly_assignments',
    description: 'Delete all assignments for a future month.',
    inputSchema: {
      type: 'object',
      properties: {
        year: { type: 'integer', minimum: 2000, maximum: 2100 },
        month: { type: 'integer', minimum: 1, maximum: 12 },
      },
      required: ['year', 'month'],
    },
  },
  {
    name: 'list_history',
    description: 'List saved database history snapshots (newest first).',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
      },
    },
  },
  {
    name: 'restore_history',
    description:
      'Restore database state to a previous history snapshot ID (auto-backs up current state first).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer', minimum: 1 },
      },
      required: ['id'],
    },
  },
];

const MCP_MUTATING_TOOLS = new Set([
  'register_member',
  'update_member',
  'deactivate_member',
  'reactivate_member',
  'generate_monthly_schedule',
  'toggle_schedule_flag',
  'set_schedule_event_name',
  'update_schedule_split_type',
  'update_schedule_leader_count',
  'generate_monthly_assignments',
  'adjust_assignment',
  'unassign_member',
  'assign_to_vacant_slot',
  'create_assignment_group',
  'delete_assignments_by_date',
  'delete_monthly_assignments',
]);

function describeMcpAction(name: string, rawArgs: unknown): string {
  const args = asRecord(rawArgs);
  if (args.year && args.month) {
    return `${name} (${args.year}/${String(args.month).padStart(2, '0')})`;
  }
  if (typeof args.date === 'string' && args.date) {
    return `${name} (${args.date})`;
  }
  if (name === 'toggle_schedule_flag' && typeof args.flag === 'string') {
    return `toggle_schedule_${args.flag}`;
  }
  return name;
}

function toolSuccess(data: unknown) {
  return {
    content: [{ type: 'text', text: JSON.stringify(data) }],
    structuredContent: data,
    isError: false,
  };
}

function toolError(message: string) {
  return {
    content: [{ type: 'text', text: message }],
    isError: true,
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function requireYearMonth(args: Record<string, unknown>): { year: number; month: number } | string {
  const year = Number(args.year);
  const month = Number(args.month);
  if (!Number.isInteger(year) || !Number.isInteger(month)) {
    return 'year and month are required integers';
  }
  if (!isValidYear(year)) return 'year must be between 2000 and 2100';
  if (!isValidMonth(month)) return 'month must be between 1 and 12';
  return { year, month };
}

function executeTool(
  name: string,
  rawArgs: unknown,
  memberRepo: MemberRepository,
  scheduleRepo: ScheduleRepository,
  assignmentRepo: AssignmentRepository,
  historyService?: HistoryService,
) {
  const args = asRecord(rawArgs);

  switch (name) {
    case 'list_members': {
      const activeOnly = args.activeOnly !== false;
      return toolSuccess({ members: listMembers(memberRepo, activeOnly) });
    }

    case 'list_schedules': {
      const ym = requireYearMonth(args);
      if (typeof ym === 'string') return toolError(ym);
      return toolSuccess({ schedules: listSchedules(ym.year, ym.month, scheduleRepo) });
    }

    case 'list_assignments': {
      const ym = requireYearMonth(args);
      if (typeof ym === 'string') return toolError(ym);
      return toolSuccess(
        getAssignmentsForMonth(ym.year, ym.month, memberRepo, scheduleRepo, assignmentRepo),
      );
    }

    case 'get_assignment_counts': {
      const fiscalYear = Number(args.fiscalYear);
      if (!Number.isInteger(fiscalYear) || !isValidYear(fiscalYear)) {
        return toolError('fiscalYear must be an integer between 2000 and 2100');
      }
      return toolSuccess(getAssignmentCounts(fiscalYear, memberRepo, assignmentRepo, scheduleRepo));
    }

    case 'list_assignment_candidates': {
      const date = typeof args.date === 'string' ? args.date : '';
      if (!date || !isValidDateString(date)) {
        return toolError('date must be a valid YYYY-MM-DD string');
      }
      const excludeIds = Array.isArray(args.excludeIds)
        ? args.excludeIds.filter((v): v is string => typeof v === 'string')
        : [];
      const partnerIds = Array.isArray(args.partnerIds)
        ? args.partnerIds.filter((v): v is string => typeof v === 'string')
        : [];
      const role = typeof args.role === 'string' ? args.role : '';
      const includeNonRecommended = args.includeNonRecommended === true;
      const candidates = getAssignmentCandidates(
        { date, excludeIds, partnerIds, role, includeNonRecommended },
        memberRepo,
        scheduleRepo,
        assignmentRepo,
      );
      return toolSuccess({ candidates });
    }

    case 'export_line_message': {
      const ym = requireYearMonth(args);
      if (typeof ym === 'string') return toolError(ym);
      const lang = args.lang === 'en' ? 'en' : 'ja';
      const schedules = scheduleRepo.findByMonth(ym.year, ym.month);
      const scheduleIds = schedules.map((s) => s.id);
      const assignments = assignmentRepo.findByScheduleIds(scheduleIds);
      const members = memberRepo.findAll(false);
      const memberMap = new Map<MemberId, Member>();
      for (const m of members) memberMap.set(m.id, m);
      const text = formatLineMessage(assignments, schedules, memberMap, ym.year, ym.month, lang);
      return toolSuccess({ text });
    }

    case 'register_member': {
      const result = registerMember(
        {
          name: String(args.name ?? ''),
          gender: String(args.gender ?? ''),
          language: String(args.language ?? ''),
          gradeGroup: String(args.gradeGroup ?? ''),
          memberType: String(args.memberType ?? ''),
          sameGenderOnly: Boolean(args.sameGenderOnly),
          spouseId: typeof args.spouseId === 'string' ? args.spouseId : null,
          availableDates: Array.isArray(args.availableDates)
            ? args.availableDates.filter((d): d is string => typeof d === 'string')
            : null,
          notes: typeof args.notes === 'string' ? args.notes : undefined,
          excludeFromAutoAssign: Boolean(args.excludeFromAutoAssign),
        },
        memberRepo,
      );
      return result.ok ? toolSuccess(result.value) : toolError(result.error);
    }

    case 'update_member': {
      const id = typeof args.id === 'string' ? args.id : '';
      if (!id) return toolError('id is required');
      const result = updateMember(
        {
          id,
          name: typeof args.name === 'string' ? args.name : undefined,
          gender: typeof args.gender === 'string' ? args.gender : undefined,
          language: typeof args.language === 'string' ? args.language : undefined,
          gradeGroup: typeof args.gradeGroup === 'string' ? args.gradeGroup : undefined,
          memberType: typeof args.memberType === 'string' ? args.memberType : undefined,
          sameGenderOnly:
            typeof args.sameGenderOnly === 'boolean' ? args.sameGenderOnly : undefined,
          spouseId:
            args.spouseId === null || typeof args.spouseId === 'string' ? args.spouseId : undefined,
          availableDates:
            args.availableDates === null
              ? null
              : Array.isArray(args.availableDates)
                ? args.availableDates.filter((d): d is string => typeof d === 'string')
                : undefined,
          notes: typeof args.notes === 'string' ? args.notes : undefined,
          excludeFromAutoAssign:
            typeof args.excludeFromAutoAssign === 'boolean'
              ? args.excludeFromAutoAssign
              : undefined,
        },
        memberRepo,
      );
      return result.ok ? toolSuccess(result.value) : toolError(result.error);
    }

    case 'deactivate_member': {
      const id = typeof args.id === 'string' ? args.id : '';
      if (!id) return toolError('id is required');
      const result = deactivateMember(id, memberRepo);
      return result.ok ? toolSuccess(result.value) : toolError(result.error);
    }

    case 'reactivate_member': {
      const id = typeof args.id === 'string' ? args.id : '';
      if (!id) return toolError('id is required');
      const result = reactivateMember(id, memberRepo);
      return result.ok ? toolSuccess(result.value) : toolError(result.error);
    }

    case 'generate_monthly_schedule': {
      const ym = requireYearMonth(args);
      if (typeof ym === 'string') return toolError(ym);
      const result = generateMonthlySchedule(ym.year, ym.month, scheduleRepo);
      return result.ok ? toolSuccess({ schedules: result.value }) : toolError(result.error);
    }

    case 'toggle_schedule_flag': {
      const id = typeof args.id === 'string' ? args.id : '';
      const flag = typeof args.flag === 'string' ? args.flag : '';
      if (!id) return toolError('id is required');
      let result;
      switch (flag) {
        case 'exclusion':
          result = toggleExclusion(id, scheduleRepo);
          break;
        case 'event':
          result = toggleEvent(id, scheduleRepo);
          break;
        case 'ebt':
          result = toggleEbt(id, scheduleRepo);
          break;
        case 'splitClass':
          result = toggleSplitClass(id, scheduleRepo);
          break;
        default:
          return toolError('flag must be one of: exclusion, event, ebt, splitClass');
      }
      return result.ok ? toolSuccess(result.value) : toolError(result.error);
    }

    case 'set_schedule_event_name': {
      const id = typeof args.id === 'string' ? args.id : '';
      if (!id) return toolError('id is required');
      const nameJa =
        typeof args.eventNameJa === 'string' && args.eventNameJa.trim() !== ''
          ? args.eventNameJa.trim()
          : null;
      const nameEn =
        typeof args.eventNameEn === 'string' && args.eventNameEn.trim() !== ''
          ? args.eventNameEn.trim()
          : null;
      const result = setEventName(id, nameJa, nameEn, scheduleRepo);
      return result.ok ? toolSuccess(result.value) : toolError(result.error);
    }

    case 'update_schedule_split_type': {
      const id = typeof args.id === 'string' ? args.id : '';
      const splitType = args.splitType;
      if (!id) return toolError('id is required');
      if (splitType !== 'standard' && splitType !== 'senior_discussion') {
        return toolError('splitType must be "standard" or "senior_discussion"');
      }
      const result = updateSplitType(id, splitType, scheduleRepo);
      return result.ok ? toolSuccess(result.value) : toolError(result.error);
    }

    case 'update_schedule_leader_count': {
      const id = typeof args.id === 'string' ? args.id : '';
      const leaderCount = Number(args.leaderCount);
      if (!id) return toolError('id is required');
      if (leaderCount !== 3 && leaderCount !== 4) {
        return toolError('leaderCount must be 3 or 4');
      }
      const result = updateLeaderCount(id, leaderCount, scheduleRepo);
      return result.ok ? toolSuccess(result.value) : toolError(result.error);
    }

    case 'generate_monthly_assignments': {
      const ym = requireYearMonth(args);
      if (typeof ym === 'string') return toolError(ym);
      const result = generateMonthlyAssignments(
        ym.year,
        ym.month,
        memberRepo,
        scheduleRepo,
        assignmentRepo,
      );
      return result.ok ? toolSuccess(result.value) : toolError(result.error);
    }

    case 'adjust_assignment': {
      const assignmentId = typeof args.assignmentId === 'string' ? args.assignmentId : '';
      const oldMemberId = typeof args.oldMemberId === 'string' ? args.oldMemberId : '';
      const newMemberId = typeof args.newMemberId === 'string' ? args.newMemberId : '';
      if (!assignmentId || !oldMemberId || !newMemberId) {
        return toolError('assignmentId, oldMemberId, and newMemberId are required');
      }
      const result = adjustAssignment(
        assignmentId,
        oldMemberId,
        newMemberId,
        assignmentRepo,
        memberRepo,
        scheduleRepo,
      );
      return result.ok ? toolSuccess(result.value) : toolError(result.error);
    }

    case 'unassign_member': {
      const assignmentId = typeof args.assignmentId === 'string' ? args.assignmentId : '';
      const memberId = typeof args.memberId === 'string' ? args.memberId : '';
      if (!assignmentId || !memberId) return toolError('assignmentId and memberId are required');
      const result = unassignMember(
        assignmentId,
        memberId,
        assignmentRepo,
        memberRepo,
        scheduleRepo,
      );
      return result.ok ? toolSuccess(result.value) : toolError(result.error);
    }

    case 'assign_to_vacant_slot': {
      const assignmentId = typeof args.assignmentId === 'string' ? args.assignmentId : '';
      const memberId = typeof args.memberId === 'string' ? args.memberId : '';
      if (!assignmentId || !memberId) return toolError('assignmentId and memberId are required');
      const result = assignToVacantSlot(
        assignmentId,
        memberId,
        assignmentRepo,
        memberRepo,
        scheduleRepo,
      );
      return result.ok ? toolSuccess(result.value) : toolError(result.error);
    }

    case 'create_assignment_group': {
      const scheduleId = typeof args.scheduleId === 'string' ? args.scheduleId : '';
      const groupNumber = Number(args.groupNumber);
      const memberId = typeof args.memberId === 'string' ? args.memberId : '';
      if (!scheduleId || !memberId || (groupNumber !== 1 && groupNumber !== 2)) {
        return toolError('scheduleId, groupNumber (1 or 2), and memberId are required');
      }
      const result = createAssignmentGroup(
        scheduleId,
        groupNumber,
        memberId,
        assignmentRepo,
        memberRepo,
        scheduleRepo,
      );
      return result.ok ? toolSuccess(result.value) : toolError(result.error);
    }

    case 'delete_assignments_by_date': {
      const date = typeof args.date === 'string' ? args.date : '';
      if (!date || !isValidDateString(date)) return toolError('Invalid date format');
      const today = new Date().toISOString().slice(0, 10);
      if (date < today) return toolError('Cannot clear past assignments');
      const schedule = scheduleRepo.findByDate(date);
      if (!schedule) return toolError('Schedule not found for this date');
      assignmentRepo.deleteByScheduleId(schedule.id);
      return toolSuccess({ success: true });
    }

    case 'delete_monthly_assignments': {
      const ym = requireYearMonth(args);
      if (typeof ym === 'string') return toolError(ym);
      const now = new Date();
      if (
        ym.year < now.getFullYear() ||
        (ym.year === now.getFullYear() && ym.month <= now.getMonth() + 1)
      ) {
        return toolError('Cannot clear current or past month assignments');
      }
      deleteAssignments(ym.year, ym.month, scheduleRepo, assignmentRepo);
      return toolSuccess({ success: true });
    }

    case 'list_history': {
      if (!historyService) return toolError('History service is not enabled');
      const rawLimit = args.limit !== undefined ? Number(args.limit) : 50;
      const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? rawLimit : 50;
      return toolSuccess({ entries: historyService.listSnapshots(limit) });
    }

    case 'restore_history': {
      if (!historyService) return toolError('History service is not enabled');
      const id = Number(args.id);
      if (!Number.isInteger(id) || id <= 0) return toolError('id must be a positive integer');
      const restored = historyService.restoreSnapshot(id, 'mcp');
      if (!restored) return toolError(`History snapshot #${id} not found`);
      return toolSuccess(restored);
    }

    default:
      return null;
  }
}

export function createMcpController(
  memberRepo: MemberRepository,
  scheduleRepo: ScheduleRepository,
  assignmentRepo: AssignmentRepository,
  authToken: string,
  historyService?: HistoryService,
): Router {
  const router = Router();

  // すべての /mcp リクエストで共有トークン（Bearer 認証）を必須とする
  router.use((req: Request, res: Response, next) => {
    if (!verifyBearerToken(req.headers.authorization, authToken)) {
      res.setHeader('WWW-Authenticate', 'Bearer realm="mcp"');
      res.status(401).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32001, message: 'Unauthorized: invalid or missing bearer token' },
      });
      return;
    }
    next();
  });

  // Streamable HTTP 仕様: GET SSE は未提供のため 405
  router.get('/', (_req: Request, res: Response) => {
    res.status(405).json({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32000, message: 'Method not allowed: use POST for MCP JSON-RPC requests' },
    });
  });

  router.post('/', (req: Request, res: Response) => {
    const body = req.body as JsonRpcRequest;
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      body.jsonrpc !== '2.0' ||
      typeof body.method !== 'string'
    ) {
      res.status(400).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request' },
      });
      return;
    }

    const id = body.id;
    const isNotification = id === undefined;

    if (body.method === 'notifications/initialized') {
      res.status(202).end();
      return;
    }

    if (isNotification) {
      res.status(202).end();
      return;
    }

    switch (body.method) {
      case 'initialize': {
        res.json({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: MCP_PROTOCOL_VERSION,
            capabilities: {
              tools: { listChanged: false },
            },
            serverInfo: SERVER_INFO,
          },
        });
        return;
      }

      case 'ping': {
        res.json({ jsonrpc: '2.0', id, result: {} });
        return;
      }

      case 'tools/list': {
        res.json({
          jsonrpc: '2.0',
          id,
          result: { tools: MCP_TOOLS },
        });
        return;
      }

      case 'tools/call': {
        const params = asRecord(body.params);
        const toolName = typeof params.name === 'string' ? params.name : '';
        if (!toolName) {
          res.json({
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: 'Missing tool name' },
          });
          return;
        }
        const beforeSnapshot =
          historyService && MCP_MUTATING_TOOLS.has(toolName)
            ? historyService.buildSnapshotPayload()
            : undefined;
        const toolResult = executeTool(
          toolName,
          params.arguments,
          memberRepo,
          scheduleRepo,
          assignmentRepo,
          historyService,
        );
        if (!toolResult) {
          res.json({
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: `Unknown tool: ${toolName}` },
          });
          return;
        }
        if (beforeSnapshot && historyService && !toolResult.isError) {
          try {
            historyService.saveSnapshot(
              describeMcpAction(toolName, params.arguments),
              'mcp',
              beforeSnapshot,
            );
          } catch (err) {
            console.error('Failed to save MCP history snapshot:', err);
          }
        }
        res.json({
          jsonrpc: '2.0',
          id,
          result: toolResult,
        });
        return;
      }

      default: {
        res.json({
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${body.method}` },
        });
      }
    }
  });

  return router;
}
