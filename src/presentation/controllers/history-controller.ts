import { Router, Request, Response, NextFunction } from 'express';
import { HistoryService } from '@infrastructure/persistence/history-service';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function describeApiAction(req: Request): string {
  const method = req.method.toUpperCase();
  const fullPath = `${req.baseUrl}${req.path}`.replace(/\/+$/, '');
  const body = (typeof req.body === 'object' && req.body !== null ? req.body : {}) as Record<
    string,
    unknown
  >;
  const ym =
    body.year && body.month
      ? ` (${body.year}/${String(body.month).padStart(2, '0')})`
      : req.query.year && req.query.month
        ? ` (${req.query.year}/${String(req.query.month).padStart(2, '0')})`
        : '';

  if (fullPath === '/api/members' && method === 'POST') return 'register_member';
  if (fullPath.startsWith('/api/members/') && fullPath.includes('/unavailabilities'))
    return 'manage_member_unavailability';
  if (fullPath.startsWith('/api/members/') && fullPath.endsWith('/deactivate'))
    return 'deactivate_member';
  if (fullPath.startsWith('/api/members/') && fullPath.endsWith('/reactivate'))
    return 'reactivate_member';
  if (fullPath.startsWith('/api/members/') && (method === 'PUT' || method === 'PATCH'))
    return 'update_member';

  if (fullPath === '/api/schedules/generate') return `generate_monthly_schedule${ym}`;
  if (fullPath.includes('/toggle-exclusion')) return 'toggle_schedule_exclusion';
  if (fullPath.includes('/toggle-event')) return 'toggle_schedule_event';
  if (fullPath.includes('/toggle-ebt')) return 'toggle_schedule_ebt';
  if (fullPath.includes('/toggle-split-class')) return 'toggle_schedule_split_class';
  if (fullPath.includes('/event-name')) return 'set_schedule_event_name';
  if (fullPath.endsWith('/note')) return 'set_schedule_note';
  if (fullPath.includes('/split-type')) return 'update_schedule_split_type';
  if (fullPath.includes('/leader-count')) return 'update_schedule_leader_count';

  if (fullPath === '/api/assignments/generate') return `generate_monthly_assignments${ym}`;
  if (fullPath === '/api/assignments/group' || fullPath === '/api/assignments/create-group')
    return 'create_assignment_group';
  if (fullPath.includes('/unassign')) return 'unassign_member';
  if (fullPath.endsWith('/assign') || fullPath.includes('/assign-slot'))
    return 'assign_to_vacant_slot';
  if (fullPath === '/api/assignments/by-date' && typeof req.query.date === 'string') {
    return `delete_assignments_by_date (${req.query.date})`;
  }
  if (fullPath.startsWith('/api/assignments/by-date/')) {
    const date = fullPath.split('/').pop() ?? '';
    return `delete_assignments_by_date (${date})`;
  }
  if (fullPath === '/api/assignments' && method === 'DELETE')
    return `delete_monthly_assignments${ym}`;
  if (fullPath.startsWith('/api/assignments/') && (method === 'PUT' || method === 'PATCH'))
    return 'adjust_assignment';

  return `${method} ${fullPath}`;
}

/**
 * 更新系 API リクエストの直前スナップショットをメモリに確保し、
 * リクエストが 2xx で成功した場合のみ履歴テーブルに保存するミドルウェア。
 */
export function createHistoryMiddleware(historyService: HistoryService) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const beforeSnapshot = historyService.buildSnapshotPayload();
    const action = describeApiAction(req);

    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        try {
          historyService.saveSnapshot(action, 'web', beforeSnapshot);
        } catch (err) {
          console.error('Failed to save history snapshot:', err);
        }
      }
    });

    next();
  };
}

export function createHistoryController(historyService: HistoryService): Router {
  const router = Router();

  router.get('/', (req: Request, res: Response) => {
    const rawLimit = req.query.limit ? Number(req.query.limit) : 50;
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? rawLimit : 50;
    const entries = historyService.listSnapshots(limit);
    res.json({ entries });
  });

  router.get('/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid history id' });
      return;
    }
    const detail = historyService.getSnapshotDetail(id);
    if (!detail) {
      res.status(404).json({ error: 'History snapshot not found' });
      return;
    }
    res.json(detail);
  });

  router.post('/:id/restore', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid history id' });
      return;
    }
    const result = historyService.restoreSnapshot(id, 'web');
    if (!result) {
      res.status(404).json({ error: 'History snapshot not found' });
      return;
    }
    res.json(result);
  });

  return router;
}
