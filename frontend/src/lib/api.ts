import type {
  AssignmentActionResult,
  AssignmentCandidateDto,
  AssignmentCountsResult,
  AssignmentDto,
  GenerateAssignmentsResult,
  GenerateFiscalYearScheduleDto,
  HistoryDetailDto,
  HistoryEntryDto,
  LeaderCount,
  LineExportLang,
  LineExportRange,
  LineExportResultDto,
  MemberCsvImportResult,
  MemberDto,
  MemberFormInput,
  RestoreSnapshotResult,
  ScheduleDto,
  SplitType,
} from '@/types/api';

async function parseError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    return body.error || res.statusText;
  } catch {
    return res.statusText;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    throw new Error(await parseError(res));
  }
  return (await res.json()) as T;
}

export const api = {
  // Members
  listMembers(activeOnly: boolean) {
    return requestJson<MemberDto[]>(`/api/members?activeOnly=${activeOnly}`);
  },
  createMember(data: MemberFormInput) {
    return requestJson<MemberDto>('/api/members', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },
  updateMember(id: string, data: MemberFormInput) {
    return requestJson<MemberDto>(`/api/members/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },
  deactivateMember(id: string) {
    return requestJson<MemberDto>(`/api/members/${encodeURIComponent(id)}/deactivate`, {
      method: 'POST',
    });
  },
  reactivateMember(id: string) {
    return requestJson<MemberDto>(`/api/members/${encodeURIComponent(id)}/reactivate`, {
      method: 'POST',
    });
  },
  importMembersCsv(csvText: string) {
    return requestJson<MemberCsvImportResult>('/api/members/import/csv', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      body: csvText,
    });
  },

  // Schedules
  listSchedules(year: number, month: number) {
    return requestJson<ScheduleDto[]>(`/api/schedules?year=${year}&month=${month}`);
  },
  listFiscalYearSchedules(fiscalYear: number) {
    return requestJson<ScheduleDto[]>(`/api/schedules/fiscal-year?fiscalYear=${fiscalYear}`);
  },
  generateMonthlySchedule(year: number, month: number) {
    return requestJson<ScheduleDto[]>('/api/schedules/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ year, month }),
    });
  },
  generateFiscalYearSchedule(fiscalYear: number) {
    return requestJson<GenerateFiscalYearScheduleDto>('/api/schedules/generate-fiscal-year', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fiscalYear }),
    });
  },
  toggleScheduleExclusion(id: string) {
    return requestJson<ScheduleDto>(`/api/schedules/${encodeURIComponent(id)}/toggle-exclusion`, {
      method: 'POST',
    });
  },
  toggleScheduleEvent(id: string) {
    return requestJson<ScheduleDto>(`/api/schedules/${encodeURIComponent(id)}/toggle-event`, {
      method: 'POST',
    });
  },
  toggleScheduleEbt(id: string) {
    return requestJson<ScheduleDto>(`/api/schedules/${encodeURIComponent(id)}/toggle-ebt`, {
      method: 'POST',
    });
  },
  toggleScheduleSplitClass(id: string) {
    return requestJson<ScheduleDto>(`/api/schedules/${encodeURIComponent(id)}/toggle-split-class`, {
      method: 'POST',
    });
  },
  setEventName(id: string, eventNameJa: string, eventNameEn: string) {
    return requestJson<ScheduleDto>(`/api/schedules/${encodeURIComponent(id)}/event-name`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventNameJa, eventNameEn }),
    });
  },
  setScheduleNote(id: string, noteJa: string, noteEn: string) {
    return requestJson<ScheduleDto>(`/api/schedules/${encodeURIComponent(id)}/note`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ noteJa, noteEn }),
    });
  },
  setSplitType(id: string, splitType: SplitType) {
    return requestJson<ScheduleDto>(`/api/schedules/${encodeURIComponent(id)}/split-type`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ splitType }),
    });
  },
  setLeaderCount(id: string, leaderCount: LeaderCount) {
    return requestJson<ScheduleDto>(`/api/schedules/${encodeURIComponent(id)}/leader-count`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ leaderCount }),
    });
  },

  // Assignments
  listAssignments(year: number, month: number) {
    return requestJson<AssignmentDto[]>(`/api/assignments?year=${year}&month=${month}`);
  },
  generateAssignments(year: number, month: number) {
    return requestJson<GenerateAssignmentsResult>('/api/assignments/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ year, month }),
    });
  },
  getAssignmentCounts(fiscalYear: number) {
    return requestJson<AssignmentCountsResult>(`/api/assignments/counts?fiscalYear=${fiscalYear}`);
  },
  getCandidates(params: {
    date: string;
    excludeIds: string[];
    partnerIds: string[];
    role: string;
    includeNonRecommended: boolean;
  }) {
    const qs = new URLSearchParams({
      date: params.date,
      excludeIds: params.excludeIds.join(','),
      partnerId: params.partnerIds.join(','),
      role: params.role,
    });
    if (params.includeNonRecommended) {
      qs.set('includeNonRecommended', 'true');
    }
    return requestJson<AssignmentCandidateDto[]>(`/api/assignments/candidates?${qs.toString()}`);
  },
  adjustAssignment(assignmentId: string, oldMemberId: string, newMemberId: string) {
    return requestJson<AssignmentActionResult>(
      `/api/assignments/${encodeURIComponent(assignmentId)}/adjust`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ oldMemberId, newMemberId }),
      },
    );
  },
  unassignMember(assignmentId: string, memberId: string) {
    return requestJson<AssignmentActionResult>(
      `/api/assignments/${encodeURIComponent(assignmentId)}/unassign`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ memberId }),
      },
    );
  },
  assignToVacantSlot(assignmentId: string, memberId: string) {
    return requestJson<AssignmentActionResult>(
      `/api/assignments/${encodeURIComponent(assignmentId)}/assign`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ memberId }),
      },
    );
  },
  createAssignmentGroup(scheduleId: string, groupNumber: number, memberId: string) {
    return requestJson<AssignmentActionResult>('/api/assignments/group', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scheduleId, groupNumber, memberId }),
    });
  },
  clearDayAssignments(date: string) {
    return requestJson<{ success: boolean }>(
      `/api/assignments/by-date?date=${encodeURIComponent(date)}`,
      {
        method: 'DELETE',
      },
    );
  },
  clearMonthAssignments(year: number, month: number) {
    return requestJson<{ success: boolean }>(`/api/assignments?year=${year}&month=${month}`, {
      method: 'DELETE',
    });
  },
  exportLineText(
    year: number,
    month: number,
    lang: LineExportLang = 'both',
    range: LineExportRange = '1m',
  ) {
    return requestJson<LineExportResultDto>(
      `/api/assignments/export/line?year=${year}&month=${month}&lang=${lang}&range=${range}`,
    );
  },

  // History
  listHistory(limit = 50) {
    return requestJson<{ entries: HistoryEntryDto[] }>(`/api/history?limit=${limit}`);
  },
  getHistoryDetail(id: number) {
    return requestJson<HistoryDetailDto>(`/api/history/${id}`);
  },
  restoreHistory(id: number) {
    return requestJson<RestoreSnapshotResult>(`/api/history/${id}/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
  },
};
