import { Router, Request, Response } from 'express';
import { isValidYear, isValidMonth, isValidDateString } from '@shared/validators';
import { MemberId } from '@shared/types';
import { Member } from '@domain/entities/member';
import { MemberRepository } from '@domain/repositories/member-repository';
import { ScheduleRepository } from '@domain/repositories/schedule-repository';
import { AssignmentRepository } from '@domain/repositories/assignment-repository';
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
import { formatCsv } from '@domain/services/csv-formatter';
import { LineExportRange, LineMessageLang } from '@domain/services/line-message-formatter';
import {
  exportLineMessage,
  isValidLineExportRange,
} from '@application/use-cases/export-line-message';

export function createAssignmentController(
  memberRepo: MemberRepository,
  scheduleRepo: ScheduleRepository,
  assignmentRepo: AssignmentRepository,
): Router {
  const router = Router();

  router.get('/', (req: Request, res: Response) => {
    const year = parseInt(req.query.year as string);
    const month = parseInt(req.query.month as string);
    if (isNaN(year) || isNaN(month)) {
      res.status(400).json({ error: 'year and month are required' });
      return;
    }
    if (!isValidYear(year)) {
      res.status(400).json({ error: 'year must be between 2000 and 2100' });
      return;
    }
    if (!isValidMonth(month)) {
      res.status(400).json({ error: 'month must be between 1 and 12' });
      return;
    }
    res.json(getAssignmentsForMonth(year, month, memberRepo, scheduleRepo, assignmentRepo));
  });

  router.post('/generate', (req: Request, res: Response) => {
    const { year, month } = req.body;
    if (!year || !month) {
      res.status(400).json({ error: 'year and month are required' });
      return;
    }
    if (!isValidYear(year)) {
      res.status(400).json({ error: 'year must be between 2000 and 2100' });
      return;
    }
    if (!isValidMonth(month)) {
      res.status(400).json({ error: 'month must be between 1 and 12' });
      return;
    }
    const result = generateMonthlyAssignments(
      year,
      month,
      memberRepo,
      scheduleRepo,
      assignmentRepo,
    );
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result.value);
  });

  router.put('/:id/adjust', (req: Request, res: Response) => {
    const { oldMemberId, newMemberId } = req.body;
    const result = adjustAssignment(
      String(req.params.id),
      oldMemberId,
      newMemberId,
      assignmentRepo,
      memberRepo,
      scheduleRepo,
    );
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result.value);
  });

  router.put('/:id/unassign', (req: Request, res: Response) => {
    const { memberId } = req.body;
    if (!memberId) {
      res.status(400).json({ error: 'memberId is required' });
      return;
    }
    const result = unassignMember(
      String(req.params.id),
      memberId,
      assignmentRepo,
      memberRepo,
      scheduleRepo,
    );
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result.value);
  });

  router.put('/:id/assign', (req: Request, res: Response) => {
    const { memberId } = req.body;
    if (!memberId) {
      res.status(400).json({ error: 'memberId is required' });
      return;
    }
    const result = assignToVacantSlot(
      String(req.params.id),
      memberId,
      assignmentRepo,
      memberRepo,
      scheduleRepo,
    );
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result.value);
  });

  // 分級日で存在しないグループを、担当1人を入れて新規に作る。
  // 既存の /:id/assign は assignment が既にあることが前提のため、こちらが要る。
  router.post('/group', (req: Request, res: Response) => {
    const { scheduleId, groupNumber, memberId } = req.body;
    if (!scheduleId || !memberId) {
      res.status(400).json({ error: 'scheduleId and memberId are required' });
      return;
    }
    const result = createAssignmentGroup(
      String(scheduleId),
      Number(groupNumber),
      String(memberId),
      assignmentRepo,
      memberRepo,
      scheduleRepo,
    );
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.status(201).json(result.value);
  });

  router.delete('/', (req: Request, res: Response) => {
    const year = parseInt(req.query.year as string);
    const month = parseInt(req.query.month as string);
    if (isNaN(year) || isNaN(month)) {
      res.status(400).json({ error: 'year and month are required' });
      return;
    }
    if (!isValidYear(year)) {
      res.status(400).json({ error: 'year must be between 2000 and 2100' });
      return;
    }
    if (!isValidMonth(month)) {
      res.status(400).json({ error: 'month must be between 1 and 12' });
      return;
    }
    const now = new Date();
    if (year < now.getFullYear() || (year === now.getFullYear() && month <= now.getMonth() + 1)) {
      res.status(400).json({ error: 'Cannot clear current or past month assignments' });
      return;
    }
    deleteAssignments(year, month, scheduleRepo, assignmentRepo);
    res.json({ success: true });
  });

  router.delete('/by-date', (req: Request, res: Response) => {
    const date = req.query.date as string;
    if (!date) {
      res.status(400).json({ error: 'date is required' });
      return;
    }
    if (!isValidDateString(date)) {
      res.status(400).json({ error: 'Invalid date format' });
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    if (date < today) {
      res.status(400).json({ error: 'Cannot clear past assignments' });
      return;
    }
    const schedule = scheduleRepo.findByDate(date);
    if (!schedule) {
      res.status(400).json({ error: 'Schedule not found for this date' });
      return;
    }
    assignmentRepo.deleteByScheduleId(schedule.id);
    res.json({ success: true });
  });

  router.get('/candidates', (req: Request, res: Response) => {
    const date = req.query.date as string;
    const excludeIds = ((req.query.excludeIds as string) || '').split(',').filter(Boolean);
    const partnerId = (req.query.partnerId as string) || '';
    const role = (req.query.role as string) || '';
    const includeNonRecommended = req.query.includeNonRecommended === 'true';
    if (!date) {
      res.status(400).json({ error: 'date is required' });
      return;
    }
    if (!isValidDateString(date)) {
      res.status(400).json({ error: 'Invalid date format' });
      return;
    }

    const partnerIds = partnerId ? partnerId.split(',').filter(Boolean) : [];
    const candidates = getAssignmentCandidates(
      { date, excludeIds, partnerIds, role, includeNonRecommended },
      memberRepo,
      scheduleRepo,
      assignmentRepo,
    );

    res.json(candidates);
  });

  router.get('/counts', (req: Request, res: Response) => {
    const fiscalYear = parseInt(req.query.fiscalYear as string);
    if (isNaN(fiscalYear)) {
      res.status(400).json({ error: 'fiscalYear is required' });
      return;
    }
    if (!isValidYear(fiscalYear)) {
      res.status(400).json({ error: 'fiscalYear must be between 2000 and 2100' });
      return;
    }
    const includeFuture = req.query.includeFuture === 'true';
    const asOfDate = typeof req.query.asOfDate === 'string' ? req.query.asOfDate : undefined;
    if (asOfDate !== undefined && !isValidDateString(asOfDate)) {
      res.status(400).json({ error: 'Invalid asOfDate format' });
      return;
    }
    res.json(
      getAssignmentCounts(fiscalYear, memberRepo, assignmentRepo, scheduleRepo, {
        maxDate: includeFuture ? null : asOfDate,
      }),
    );
  });

  router.get('/export/csv', (req: Request, res: Response) => {
    const year = parseInt(req.query.year as string);
    const month = parseInt(req.query.month as string);
    const lang = (req.query.lang as string) === 'en' ? 'en' : 'ja';
    if (isNaN(year) || isNaN(month)) {
      res.status(400).json({ error: 'year and month are required' });
      return;
    }
    if (!isValidYear(year)) {
      res.status(400).json({ error: 'year must be between 2000 and 2100' });
      return;
    }
    if (!isValidMonth(month)) {
      res.status(400).json({ error: 'month must be between 1 and 12' });
      return;
    }

    const schedules = scheduleRepo.findByMonth(year, month);
    const scheduleIds = schedules.map((s) => s.id);
    const assignments = assignmentRepo.findByScheduleIds(scheduleIds);
    const members = memberRepo.findAll(false);
    const memberMap = new Map<MemberId, Member>();
    for (const m of members) memberMap.set(m.id, m);

    const csv = formatCsv(assignments, schedules, memberMap, lang);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=schedule-${year}-${month}.csv`);
    res.send(csv);
  });

  router.get('/export/line', (req: Request, res: Response) => {
    const year = parseInt(req.query.year as string);
    const month = parseInt(req.query.month as string);
    const rawLang = req.query.lang as string;
    const lang: LineMessageLang = rawLang === 'both' ? 'both' : rawLang === 'en' ? 'en' : 'ja';
    const rawRange = req.query.range as string | undefined;
    if (rawRange !== undefined && !isValidLineExportRange(rawRange)) {
      res.status(400).json({ error: 'range must be one of 1m, 3m, 6m, all_future' });
      return;
    }
    const range: LineExportRange = rawRange ?? '1m';
    if (isNaN(year) || isNaN(month)) {
      res.status(400).json({ error: 'year and month are required' });
      return;
    }
    if (!isValidYear(year)) {
      res.status(400).json({ error: 'year must be between 2000 and 2100' });
      return;
    }
    if (!isValidMonth(month)) {
      res.status(400).json({ error: 'month must be between 1 and 12' });
      return;
    }

    const result = exportLineMessage(
      { year, month, lang, range },
      memberRepo,
      scheduleRepo,
      assignmentRepo,
    );
    res.json(result);
  });

  return router;
}
