import { Router, Request, Response } from 'express';
import { isValidYear, isValidMonth, isValidDateString } from '@shared/validators';
import { MemberUnavailabilityInput } from '@domain/entities/member';
import { LeaderCount, SplitType } from '@domain/entities/schedule';
import { MemberRepository } from '@domain/repositories/member-repository';
import { ScheduleRepository } from '@domain/repositories/schedule-repository';
import { AssignmentRepository } from '@domain/repositories/assignment-repository';
import { listMembers } from '@application/use-cases/list-members';
import { registerMember } from '@application/use-cases/register-member';
import { updateMember } from '@application/use-cases/update-member';
import { deactivateMember, reactivateMember } from '@application/use-cases/deactivate-member';
import { manageMemberUnavailability } from '@application/use-cases/manage-member-unavailability';
import {
  generateMonthlySchedule,
  toggleExclusion,
  toggleEvent,
  toggleEbt,
  toggleSplitClass,
  setScheduleFlag,
  ScheduleFlag,
  updateSplitType,
  updateLeaderCount,
  setEventName,
  setScheduleNote,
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
import { updateDayPlan, DayPlanGroupInput } from '@application/use-cases/update-day-plan';
import { swapAssignments } from '@application/use-cases/swap-assignments';
import { getAssignmentCounts } from '@application/use-cases/get-assignment-counts';
import { getAssignmentCandidates } from '@application/use-cases/get-assignment-candidates';
import { LineExportRange, LineMessageLang } from '@domain/services/line-message-formatter';
import {
  exportLineMessage,
  isValidLineExportRange,
} from '@application/use-cases/export-line-message';
import { verifyBearerToken } from '@infrastructure/config/mcp-token';
import { HistoryService } from '@infrastructure/persistence/history-service';
import type { AppDatabase } from '@infrastructure/persistence/app-database';

const MCP_PROTOCOL_VERSION = '2025-03-26';
const SERVER_INFO = {
  name: 'church-elementary-leader-app',
  version: '1.3.0',
};

interface JsonRpcRequest {
  jsonrpc?: unknown;
  id?: string | number | null;
  method?: unknown;
  params?: unknown;
}

interface McpToolAnnotations {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: McpToolAnnotations;
}

const READ_ONLY_ANNOTATIONS: McpToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const WRITE_NON_DESTRUCTIVE: McpToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};

const WRITE_IDEMPOTENT: McpToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const WRITE_DESTRUCTIVE: McpToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: false,
};

const WRITE_DESTRUCTIVE_IDEMPOTENT: McpToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: false,
};

const REASON_PROPERTY = {
  reason: {
    type: 'string',
    description: 'Optional audit log reason recorded in history snapshots (max 200 chars).',
  },
};

const UNAVAILABILITY_ITEM_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    startDate: { type: 'string', description: 'Start date in YYYY-MM-DD format' },
    endDate: { type: 'string', description: 'End date in YYYY-MM-DD format' },
    reason: { type: 'string' },
  },
  required: ['startDate', 'endDate'],
};

const MCP_TOOLS: McpToolDefinition[] = [
  // --- Read tools ---
  {
    name: 'list_members',
    description:
      'List leader members including unavailablePeriods. By default returns active members only.',
    annotations: READ_ONLY_ANNOTATIONS,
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
    annotations: READ_ONLY_ANNOTATIONS,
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
    annotations: READ_ONLY_ANNOTATIONS,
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
    description:
      'Get fiscal-year assignment counts summary and per-member breakdown (past and today only by default; excludes future dates unless includeFuture=true).',
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: {
        fiscalYear: { type: 'integer', minimum: 2000, maximum: 2100 },
        includeFuture: {
          type: 'boolean',
          description: 'Include future scheduled assignments (default: false)',
        },
      },
      required: ['fiscalYear'],
    },
  },
  {
    name: 'list_assignment_candidates',
    description: 'List candidate members for substituting or filling a slot on a specific date.',
    annotations: READ_ONLY_ANNOTATIONS,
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
    description:
      'Generate formatted LINE note summary message starting from a given year and month, supporting 1m, 3m, 6m, or all_future ranges (ja, en, or both combined).',
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: {
        year: { type: 'integer', minimum: 2000, maximum: 2100 },
        month: { type: 'integer', minimum: 1, maximum: 12 },
        lang: { type: 'string', enum: ['both', 'ja', 'en'] },
        range: {
          type: 'string',
          enum: ['1m', '3m', '6m', 'all_future'],
          description: 'Export period starting from year/month (default: 1m)',
        },
      },
      required: ['year', 'month'],
    },
  },
  // --- High-level atomic AI-safe write tools (dryRun + reason supported) ---
  {
    name: 'update_day_plan',
    description:
      'Atomically update a Sunday schedule mode (combined/split, splitType, leaderCount, flags) and/or replace its assigned members in one transaction and one history snapshot. Supports dryRun preview with before/after diff and constraint warnings.',
    annotations: WRITE_IDEMPOTENT,
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'Target Sunday date in YYYY-MM-DD format' },
        mode: {
          type: 'string',
          enum: ['combined', 'split'],
          description:
            'Explicitly set day mode to combined (isSplitClass=false) or split (isSplitClass=true)',
        },
        splitType: { type: 'string', enum: ['standard', 'senior_discussion'] },
        leaderCount: { type: 'integer', enum: [3, 4] },
        isEvent: { type: 'boolean' },
        isEbt: { type: 'boolean' },
        isExcluded: { type: 'boolean' },
        memberIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Shorthand member IDs for combined day group 1 (cannot combine with groups)',
        },
        groups: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              groupNumber: { type: 'integer', enum: [1, 2] },
              memberIds: { type: 'array', items: { type: 'string' } },
            },
            required: ['groupNumber', 'memberIds'],
          },
          description: 'Explicit group assignments to set for the date',
        },
        dryRun: {
          type: 'boolean',
          description: 'If true, preview before/after and constraint warnings without saving',
        },
        ...REASON_PROPERTY,
      },
      required: ['date'],
    },
  },
  {
    name: 'swap_assignments',
    description:
      'Atomically swap two assigned members across two assignment groups (same day or different days) in one transaction and one history snapshot. Supports dryRun preview.',
    annotations: WRITE_NON_DESTRUCTIVE,
    inputSchema: {
      type: 'object',
      properties: {
        assignmentIdA: { type: 'string' },
        memberIdA: { type: 'string' },
        assignmentIdB: { type: 'string' },
        memberIdB: { type: 'string' },
        dryRun: {
          type: 'boolean',
          description: 'If true, preview before/after and constraint warnings without saving',
        },
        ...REASON_PROPERTY,
      },
      required: ['assignmentIdA', 'memberIdA', 'assignmentIdB', 'memberIdB'],
    },
  },
  {
    name: 'manage_member_unavailability',
    description:
      'List, add, or remove unavailable periods (single date, date range, or full month YYYY-MM) for a member. Reports conflicting existing assignments and supports dryRun preview.',
    annotations: WRITE_NON_DESTRUCTIVE,
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'add', 'remove'] },
        memberId: { type: 'string' },
        month: {
          type: 'string',
          description: 'Full month to block in YYYY-MM format (for action=add)',
        },
        startDate: {
          type: 'string',
          description: 'Start date in YYYY-MM-DD format (for action=add)',
        },
        endDate: {
          type: 'string',
          description: 'End date in YYYY-MM-DD format (optional; defaults to startDate)',
        },
        periodReason: {
          type: 'string',
          description: 'Optional reason stored on the unavailability record (e.g., travel)',
        },
        unavailabilityId: {
          type: 'string',
          description: 'Unavailability record ID (required for action=remove)',
        },
        dryRun: {
          type: 'boolean',
          description: 'If true, preview changes and conflicts without saving',
        },
        ...REASON_PROPERTY,
      },
      required: ['action', 'memberId'],
    },
  },
  {
    name: 'set_schedule_flag',
    description:
      'Idempotently set a boolean schedule flag (exclusion, event, ebt, splitClass) to an explicit true/false value. Prefer this over toggle_schedule_flag for safe AI updates.',
    annotations: WRITE_IDEMPOTENT,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        flag: { type: 'string', enum: ['exclusion', 'event', 'ebt', 'splitClass'] },
        value: { type: 'boolean' },
        dryRun: { type: 'boolean' },
        ...REASON_PROPERTY,
      },
      required: ['id', 'flag', 'value'],
    },
  },
  // --- Standard write tools ---
  {
    name: 'register_member',
    description: 'Register a new leader member.',
    annotations: WRITE_NON_DESTRUCTIVE,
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
        unavailablePeriods: { type: 'array', items: UNAVAILABILITY_ITEM_SCHEMA },
        unavailableWeeks: {
          type: 'array',
          items: { type: 'integer', minimum: 1, maximum: 5 },
          description: 'Recurring unavailable Sundays of each month (1=1st Sunday .. 5=5th Sunday)',
        },
        notes: { type: 'string' },
        excludeFromAutoAssign: { type: 'boolean' },
        ...REASON_PROPERTY,
      },
      required: ['name', 'gender', 'language', 'gradeGroup', 'memberType'],
    },
  },
  {
    name: 'update_member',
    description: 'Update an existing leader member.',
    annotations: WRITE_IDEMPOTENT,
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
        unavailablePeriods: { type: 'array', items: UNAVAILABILITY_ITEM_SCHEMA },
        unavailableWeeks: {
          type: 'array',
          items: { type: 'integer', minimum: 1, maximum: 5 },
          description: 'Recurring unavailable Sundays of each month (1=1st Sunday .. 5=5th Sunday)',
        },
        notes: { type: 'string' },
        excludeFromAutoAssign: { type: 'boolean' },
        ...REASON_PROPERTY,
      },
      required: ['id'],
    },
  },
  {
    name: 'deactivate_member',
    description: 'Deactivate a leader member.',
    annotations: WRITE_DESTRUCTIVE_IDEMPOTENT,
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, ...REASON_PROPERTY },
      required: ['id'],
    },
  },
  {
    name: 'reactivate_member',
    description: 'Reactivate a deactivated leader member.',
    annotations: WRITE_IDEMPOTENT,
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, ...REASON_PROPERTY },
      required: ['id'],
    },
  },
  {
    name: 'generate_monthly_schedule',
    description: 'Generate Sunday schedules for a given year and month.',
    annotations: WRITE_IDEMPOTENT,
    inputSchema: {
      type: 'object',
      properties: {
        year: { type: 'integer', minimum: 2000, maximum: 2100 },
        month: { type: 'integer', minimum: 1, maximum: 12 },
        ...REASON_PROPERTY,
      },
      required: ['year', 'month'],
    },
  },
  {
    name: 'toggle_schedule_flag',
    description:
      'Toggle a boolean flag (exclusion, event, ebt, splitClass) on a schedule. Pass explicit value (true/false) or use set_schedule_flag for idempotent updates.',
    annotations: WRITE_NON_DESTRUCTIVE,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        flag: { type: 'string', enum: ['exclusion', 'event', 'ebt', 'splitClass'] },
        value: {
          type: 'boolean',
          description: 'Optional explicit boolean target value (recommended for idempotency)',
        },
        dryRun: { type: 'boolean' },
        ...REASON_PROPERTY,
      },
      required: ['id', 'flag'],
    },
  },
  {
    name: 'set_schedule_event_name',
    description: 'Set or clear Japanese/English event name on a schedule.',
    annotations: WRITE_IDEMPOTENT,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        eventNameJa: { type: ['string', 'null'] },
        eventNameEn: { type: ['string', 'null'] },
        ...REASON_PROPERTY,
      },
      required: ['id'],
    },
  },
  {
    name: 'set_schedule_note',
    description:
      'Set or clear per-date Japanese/English memo note on a schedule (separate from event name; included in LINE export).',
    annotations: WRITE_IDEMPOTENT,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        noteJa: { type: ['string', 'null'] },
        noteEn: { type: ['string', 'null'] },
        ...REASON_PROPERTY,
      },
      required: ['id'],
    },
  },
  {
    name: 'update_schedule_split_type',
    description: 'Update split class type (standard or senior_discussion) on a schedule.',
    annotations: WRITE_IDEMPOTENT,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        splitType: { type: 'string', enum: ['standard', 'senior_discussion'] },
        ...REASON_PROPERTY,
      },
      required: ['id', 'splitType'],
    },
  },
  {
    name: 'update_schedule_leader_count',
    description: 'Update leader count (3 or 4) on a combined-day schedule.',
    annotations: WRITE_IDEMPOTENT,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        leaderCount: { type: 'integer', enum: [3, 4] },
        ...REASON_PROPERTY,
      },
      required: ['id', 'leaderCount'],
    },
  },
  {
    name: 'generate_monthly_assignments',
    description: 'Auto-generate leader assignments for unassigned Sundays in a month.',
    annotations: WRITE_NON_DESTRUCTIVE,
    inputSchema: {
      type: 'object',
      properties: {
        year: { type: 'integer', minimum: 2000, maximum: 2100 },
        month: { type: 'integer', minimum: 1, maximum: 12 },
        ...REASON_PROPERTY,
      },
      required: ['year', 'month'],
    },
  },
  {
    name: 'adjust_assignment',
    description: 'Replace a member in an existing assignment.',
    annotations: WRITE_NON_DESTRUCTIVE,
    inputSchema: {
      type: 'object',
      properties: {
        assignmentId: { type: 'string' },
        oldMemberId: { type: 'string' },
        newMemberId: { type: 'string' },
        ...REASON_PROPERTY,
      },
      required: ['assignmentId', 'oldMemberId', 'newMemberId'],
    },
  },
  {
    name: 'unassign_member',
    description: 'Remove a member from an assignment, leaving a vacant slot.',
    annotations: WRITE_DESTRUCTIVE,
    inputSchema: {
      type: 'object',
      properties: {
        assignmentId: { type: 'string' },
        memberId: { type: 'string' },
        ...REASON_PROPERTY,
      },
      required: ['assignmentId', 'memberId'],
    },
  },
  {
    name: 'assign_to_vacant_slot',
    description: 'Assign a member to a vacant slot in an existing assignment.',
    annotations: WRITE_NON_DESTRUCTIVE,
    inputSchema: {
      type: 'object',
      properties: {
        assignmentId: { type: 'string' },
        memberId: { type: 'string' },
        ...REASON_PROPERTY,
      },
      required: ['assignmentId', 'memberId'],
    },
  },
  {
    name: 'create_assignment_group',
    description: 'Create a new assignment group with an initial member on a split-class day.',
    annotations: WRITE_NON_DESTRUCTIVE,
    inputSchema: {
      type: 'object',
      properties: {
        scheduleId: { type: 'string' },
        groupNumber: { type: 'integer', enum: [1, 2] },
        memberId: { type: 'string' },
        ...REASON_PROPERTY,
      },
      required: ['scheduleId', 'groupNumber', 'memberId'],
    },
  },
  {
    name: 'delete_assignments_by_date',
    description: 'Delete all assignments for a future date (YYYY-MM-DD).',
    annotations: WRITE_DESTRUCTIVE_IDEMPOTENT,
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string' },
        ...REASON_PROPERTY,
      },
      required: ['date'],
    },
  },
  {
    name: 'delete_monthly_assignments',
    description: 'Delete all assignments for a future month.',
    annotations: WRITE_DESTRUCTIVE_IDEMPOTENT,
    inputSchema: {
      type: 'object',
      properties: {
        year: { type: 'integer', minimum: 2000, maximum: 2100 },
        month: { type: 'integer', minimum: 1, maximum: 12 },
        ...REASON_PROPERTY,
      },
      required: ['year', 'month'],
    },
  },
  {
    name: 'list_history',
    description: 'List saved database history snapshots (newest first).',
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
      },
    },
  },
  {
    name: 'get_history_detail',
    description:
      'Get detailed before/after diff for a specific history snapshot ID (assignments, schedules, notes, members, unavailabilities).',
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer', minimum: 1 },
      },
      required: ['id'],
    },
  },
  {
    name: 'restore_history',
    description:
      'Restore database state to a previous history snapshot ID (auto-backs up current state first).',
    annotations: WRITE_DESTRUCTIVE,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer', minimum: 1 },
        ...REASON_PROPERTY,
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
  'set_schedule_flag',
  'set_schedule_event_name',
  'set_schedule_note',
  'update_schedule_split_type',
  'update_schedule_leader_count',
  'generate_monthly_assignments',
  'adjust_assignment',
  'unassign_member',
  'assign_to_vacant_slot',
  'create_assignment_group',
  'delete_assignments_by_date',
  'delete_monthly_assignments',
  'update_day_plan',
  'swap_assignments',
  'manage_member_unavailability',
]);

const MAX_AUDIT_REASON_LENGTH = 200;

function formatAuditReason(rawArgs: Record<string, unknown>): string {
  if (typeof rawArgs.reason !== 'string') return '';
  const trimmed = rawArgs.reason.trim().replace(/\s+/g, ' ');
  if (!trimmed) return '';
  return trimmed.length > MAX_AUDIT_REASON_LENGTH
    ? trimmed.slice(0, MAX_AUDIT_REASON_LENGTH)
    : trimmed;
}

function describeMcpAction(name: string, rawArgs: unknown): string {
  const args = asRecord(rawArgs);
  let base: string;
  if (args.year && args.month) {
    base = `${name} (${args.year}/${String(args.month).padStart(2, '0')})`;
  } else if (typeof args.date === 'string' && args.date) {
    base = `${name} (${args.date})`;
  } else if (name === 'toggle_schedule_flag' && typeof args.flag === 'string') {
    base =
      typeof args.value === 'boolean'
        ? `set_schedule_flag (${args.flag}=${args.value})`
        : `toggle_schedule_${args.flag}`;
  } else if (name === 'set_schedule_flag' && typeof args.flag === 'string') {
    base = `set_schedule_flag (${args.flag}=${String(args.value)})`;
  } else if (name === 'manage_member_unavailability' && typeof args.action === 'string') {
    const scope =
      typeof args.month === 'string' && args.month
        ? args.month
        : typeof args.startDate === 'string' && args.startDate
          ? args.startDate
          : args.action;
    base = `${name} (${args.action}: ${scope})`;
  } else {
    base = name;
  }

  const reason = formatAuditReason(args);
  return reason ? `${base} — ${reason}` : base;
}

function shouldSnapshotCall(toolName: string, rawArgs: unknown): boolean {
  if (!MCP_MUTATING_TOOLS.has(toolName)) return false;
  const args = asRecord(rawArgs);
  if (args.dryRun === true) return false;
  if (toolName === 'manage_member_unavailability' && args.action === 'list') return false;
  return true;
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

function parseUnavailablePeriodsArg(raw: unknown): MemberUnavailabilityInput[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const parsed: MemberUnavailabilityInput[] = [];
  for (const item of raw) {
    const rec = asRecord(item);
    parsed.push({
      id: typeof rec.id === 'string' ? rec.id : undefined,
      startDate: typeof rec.startDate === 'string' ? rec.startDate : '',
      endDate: typeof rec.endDate === 'string' ? rec.endDate : '',
      reason: typeof rec.reason === 'string' ? rec.reason : '',
    });
  }
  return parsed;
}

function isScheduleFlag(value: string): value is ScheduleFlag {
  return value === 'exclusion' || value === 'event' || value === 'ebt' || value === 'splitClass';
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
  db?: AppDatabase,
) {
  const args = asRecord(rawArgs);
  const runInTransaction = db ? <T>(fn: () => T) => db.transaction(fn)() : <T>(fn: () => T) => fn();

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
      const includeFuture = args.includeFuture === true;
      return toolSuccess(
        getAssignmentCounts(fiscalYear, memberRepo, assignmentRepo, scheduleRepo, {
          maxDate: includeFuture ? null : undefined,
        }),
      );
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
      const lang: LineMessageLang =
        args.lang === 'both' ? 'both' : args.lang === 'en' ? 'en' : 'ja';
      if (
        args.range !== undefined &&
        (typeof args.range !== 'string' || !isValidLineExportRange(args.range))
      ) {
        return toolError('range must be one of 1m, 3m, 6m, all_future');
      }
      const range: LineExportRange = (args.range as LineExportRange | undefined) ?? '1m';
      const result = exportLineMessage(
        { year: ym.year, month: ym.month, lang, range },
        memberRepo,
        scheduleRepo,
        assignmentRepo,
      );
      return toolSuccess(result);
    }

    case 'update_day_plan': {
      const date = typeof args.date === 'string' ? args.date : '';
      if (!date) return toolError('date is required');

      const mode =
        args.mode === 'combined' || args.mode === 'split'
          ? (args.mode as 'combined' | 'split')
          : args.mode === undefined
            ? undefined
            : null;
      if (mode === null) return toolError('mode must be "combined" or "split"');

      const splitType =
        args.splitType === 'standard' || args.splitType === 'senior_discussion'
          ? (args.splitType as SplitType)
          : args.splitType === undefined
            ? undefined
            : null;
      if (splitType === null) {
        return toolError('splitType must be "standard" or "senior_discussion"');
      }

      const leaderCount =
        args.leaderCount === 3 || args.leaderCount === 4
          ? (args.leaderCount as LeaderCount)
          : args.leaderCount === undefined
            ? undefined
            : null;
      if (leaderCount === null) return toolError('leaderCount must be 3 or 4');

      const memberIds =
        args.memberIds !== undefined
          ? Array.isArray(args.memberIds)
            ? args.memberIds.filter((v): v is string => typeof v === 'string')
            : null
          : undefined;
      if (memberIds === null) return toolError('memberIds must be an array of strings');

      let groups: DayPlanGroupInput[] | undefined;
      if (args.groups !== undefined) {
        if (!Array.isArray(args.groups)) return toolError('groups must be an array');
        groups = [];
        for (const item of args.groups) {
          const rec = asRecord(item);
          const groupNumber = Number(rec.groupNumber);
          if (groupNumber !== 1 && groupNumber !== 2) {
            return toolError('groupNumber must be 1 or 2');
          }
          if (!Array.isArray(rec.memberIds)) {
            return toolError('Each group must include memberIds array');
          }
          groups.push({
            groupNumber,
            memberIds: rec.memberIds.filter((v): v is string => typeof v === 'string'),
          });
        }
      }

      const result = updateDayPlan(
        {
          date,
          mode,
          splitType,
          leaderCount,
          isEvent: typeof args.isEvent === 'boolean' ? args.isEvent : undefined,
          isEbt: typeof args.isEbt === 'boolean' ? args.isEbt : undefined,
          isExcluded: typeof args.isExcluded === 'boolean' ? args.isExcluded : undefined,
          memberIds,
          groups,
          dryRun: args.dryRun === true,
        },
        memberRepo,
        scheduleRepo,
        assignmentRepo,
        runInTransaction,
      );
      return result.ok ? toolSuccess(result.value) : toolError(result.error);
    }

    case 'swap_assignments': {
      const assignmentIdA = typeof args.assignmentIdA === 'string' ? args.assignmentIdA : '';
      const memberIdA = typeof args.memberIdA === 'string' ? args.memberIdA : '';
      const assignmentIdB = typeof args.assignmentIdB === 'string' ? args.assignmentIdB : '';
      const memberIdB = typeof args.memberIdB === 'string' ? args.memberIdB : '';
      if (!assignmentIdA || !memberIdA || !assignmentIdB || !memberIdB) {
        return toolError('assignmentIdA, memberIdA, assignmentIdB, and memberIdB are required');
      }
      const result = swapAssignments(
        {
          assignmentIdA,
          memberIdA,
          assignmentIdB,
          memberIdB,
          dryRun: args.dryRun === true,
        },
        assignmentRepo,
        memberRepo,
        scheduleRepo,
        runInTransaction,
      );
      return result.ok ? toolSuccess(result.value) : toolError(result.error);
    }

    case 'manage_member_unavailability': {
      const action =
        args.action === 'list' || args.action === 'add' || args.action === 'remove'
          ? args.action
          : null;
      const memberId = typeof args.memberId === 'string' ? args.memberId : '';
      if (!action) return toolError('action must be one of: list, add, remove');
      if (!memberId) return toolError('memberId is required');

      const result = manageMemberUnavailability(
        {
          action,
          memberId,
          month: typeof args.month === 'string' ? args.month : undefined,
          startDate: typeof args.startDate === 'string' ? args.startDate : undefined,
          endDate: typeof args.endDate === 'string' ? args.endDate : undefined,
          periodReason: typeof args.periodReason === 'string' ? args.periodReason : undefined,
          unavailabilityId:
            typeof args.unavailabilityId === 'string' ? args.unavailabilityId : undefined,
          dryRun: args.dryRun === true,
        },
        memberRepo,
        scheduleRepo,
        assignmentRepo,
      );
      return result.ok ? toolSuccess(result.value) : toolError(result.error);
    }

    case 'set_schedule_flag': {
      const id = typeof args.id === 'string' ? args.id : '';
      const flag = typeof args.flag === 'string' ? args.flag : '';
      if (!id) return toolError('id is required');
      if (!isScheduleFlag(flag)) {
        return toolError('flag must be one of: exclusion, event, ebt, splitClass');
      }
      if (typeof args.value !== 'boolean') {
        return toolError('value must be a boolean');
      }
      const result = setScheduleFlag(id, flag, args.value, scheduleRepo, args.dryRun === true);
      return result.ok ? toolSuccess(result.value) : toolError(result.error);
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
          unavailablePeriods: parseUnavailablePeriodsArg(args.unavailablePeriods),
          unavailableWeeks: Array.isArray(args.unavailableWeeks)
            ? args.unavailableWeeks.map(Number)
            : undefined,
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
          unavailablePeriods: parseUnavailablePeriodsArg(args.unavailablePeriods),
          unavailableWeeks: Array.isArray(args.unavailableWeeks)
            ? args.unavailableWeeks.map(Number)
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
      if (!isScheduleFlag(flag)) {
        return toolError('flag must be one of: exclusion, event, ebt, splitClass');
      }
      if (typeof args.value === 'boolean') {
        const result = setScheduleFlag(id, flag, args.value, scheduleRepo, args.dryRun === true);
        return result.ok ? toolSuccess(result.value.after) : toolError(result.error);
      }
      if (args.dryRun === true) {
        return toolError('dryRun requires explicit boolean value');
      }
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

    case 'set_schedule_note': {
      const id = typeof args.id === 'string' ? args.id : '';
      if (!id) return toolError('id is required');
      const rawJa = args.noteJa !== undefined ? args.noteJa : args.note;
      const noteJa = typeof rawJa === 'string' && rawJa.trim() !== '' ? rawJa.trim() : null;
      const noteEn =
        typeof args.noteEn === 'string' && args.noteEn.trim() !== '' ? args.noteEn.trim() : null;
      const result = setScheduleNote(id, noteJa, noteEn, scheduleRepo);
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

    case 'get_history_detail': {
      if (!historyService) return toolError('History service is not enabled');
      const id = Number(args.id);
      if (!Number.isInteger(id) || id <= 0) return toolError('id must be a positive integer');
      const detail = historyService.getSnapshotDetail(id);
      if (!detail) return toolError(`History snapshot #${id} not found`);
      return toolSuccess(detail);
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
  db?: AppDatabase,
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
          historyService && shouldSnapshotCall(toolName, params.arguments)
            ? historyService.buildSnapshotPayload()
            : undefined;
        const toolResult = executeTool(
          toolName,
          params.arguments,
          memberRepo,
          scheduleRepo,
          assignmentRepo,
          historyService,
          db,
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
