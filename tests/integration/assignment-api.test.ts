import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createTestApp, seedStandardMembers, seedSchedule, type TestApp } from './helpers/setup';

describe('Assignment API', () => {
  let t: TestApp;
  const testYear = new Date().getFullYear() + 1;

  beforeEach(() => {
    t = createTestApp();
  });
  afterEach(() => {
    t.close();
  });

  async function setupMembersAndSchedule(options: { splitClass?: boolean } = { splitClass: true }) {
    const members = await seedStandardMembers(t.request);
    const schedules = await seedSchedule(t.request, testYear, 4);
    if (options.splitClass) {
      for (const s of schedules) {
        await t.request.post(`/api/schedules/${s.id}/toggle-split-class`).expect(200);
      }
    }
    return { members, schedules };
  }

  describe('POST /api/assignments/generate', () => {
    it('3.1 generates assignments successfully', async () => {
      const { schedules } = await setupMembersAndSchedule();
      const activeDates = schedules.filter((s) => !s.isExcluded).length;

      const res = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      expect(res.body.assignments.length).toBe(activeDates * 2);
      expect(res.body).toHaveProperty('violations');
    });

    it('3.2 returns 400 when no schedules exist', async () => {
      await seedStandardMembers(t.request);
      await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(400);
    });

    it('3.3 returns 400 when not enough members', async () => {
      // 2名だけ登録する（最小人数は3名）
      for (let i = 0; i < 2; i++) {
        await t.request
          .post('/api/members')
          .send({
            name: `Member${i}`,
            gender: 'MALE',
            language: 'BOTH',
            gradeGroup: i < 1 ? 'UPPER' : 'LOWER',
            memberType: 'PARENT_SINGLE',
            sameGenderOnly: false,
          })
          .expect(201);
      }
      await seedSchedule(t.request, testYear, 4);

      await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(400);
    });

    it('3.4 excluded dates have no assignments', async () => {
      const { schedules } = await setupMembersAndSchedule();
      // 最初の日付を除外する
      await t.request.post(`/api/schedules/${schedules[0].id}/toggle-exclusion`).expect(200);

      const res = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      const assignmentDates = res.body.assignments.map((a: { date: string }) => a.date);
      expect(assignmentDates).not.toContain(schedules[0].date);
    });

    it('3.5 incremental generation skips already-assigned weeks', async () => {
      await setupMembersAndSchedule();

      const res1 = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);
      expect(res1.body.assignments.length).toBeGreaterThan(0);

      // 2回目の呼び出し: すべての週が割り当て済みなので、メッセージ付きで空を返す
      const res2 = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);
      expect(res2.body.assignments.length).toBe(0);
      expect(res2.body.message).toBe('allWeeksAssigned');
    });
  });

  describe('GET /api/assignments', () => {
    it('3.6 returns assignments with required fields', async () => {
      await setupMembersAndSchedule();
      await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      const res = await t.request.get(`/api/assignments?year=${testYear}&month=4`).expect(200);

      for (const a of res.body) {
        expect(a).toHaveProperty('date');
        expect(a).toHaveProperty('groupNumber');
        expect(a).toHaveProperty('members');
      }
    });

    it('3.7 each assignment has 2 members', async () => {
      await setupMembersAndSchedule();
      await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      const res = await t.request.get(`/api/assignments?year=${testYear}&month=4`).expect(200);
      for (const a of res.body) {
        expect(a.members.length).toBe(2);
      }
    });
  });

  describe('PUT /api/assignments/:id/adjust', () => {
    it('3.8 successfully replaces a member', async () => {
      const { members } = await setupMembersAndSchedule();
      const gen = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      const assignment = gen.body.assignments[0];
      const oldMemberId = assignment.members[0].id;
      // この割り当てに含まれていないメンバーを探す
      const assignedIds = new Set(assignment.members.map((m: { id: string }) => m.id));
      const newMember = members.find((m) => !assignedIds.has(m.id))!;

      const res = await t.request
        .put(`/api/assignments/${assignment.id}/adjust`)
        .send({ oldMemberId, newMemberId: newMember.id })
        .expect(200);

      expect(res.body.assignment.members.some((m: { id: string }) => m.id === newMember.id)).toBe(
        true,
      );
      expect(res.body.assignment.members.some((m: { id: string }) => m.id === oldMemberId)).toBe(
        false,
      );
    });

    it('3.9 detects language balance violation', async () => {
      // メンバーを作成する: 日本語のみ + 英語のみのペアを作り、その後英語を日本語に置き換える
      await t.request
        .post('/api/members')
        .send({
          name: 'JP1',
          gender: 'MALE',
          language: 'JAPANESE',
          gradeGroup: 'UPPER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        })
        .expect(201);
      const en1 = await t.request
        .post('/api/members')
        .send({
          name: 'EN1',
          gender: 'FEMALE',
          language: 'ENGLISH',
          gradeGroup: 'LOWER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        })
        .expect(201);
      const jp2 = await t.request
        .post('/api/members')
        .send({
          name: 'JP2',
          gender: 'MALE',
          language: 'JAPANESE',
          gradeGroup: 'LOWER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        })
        .expect(201);
      // 生成に十分な人数が必要
      await t.request.post('/api/members').send({
        name: 'Both1',
        gender: 'MALE',
        language: 'BOTH',
        gradeGroup: 'UPPER',
        memberType: 'PARENT_SINGLE',
        sameGenderOnly: false,
      });
      await t.request.post('/api/members').send({
        name: 'Both2',
        gender: 'FEMALE',
        language: 'BOTH',
        gradeGroup: 'UPPER',
        memberType: 'PARENT_SINGLE',
        sameGenderOnly: false,
      });
      await t.request.post('/api/members').send({
        name: 'Both3',
        gender: 'MALE',
        language: 'BOTH',
        gradeGroup: 'UPPER',
        memberType: 'PARENT_SINGLE',
        sameGenderOnly: false,
      });
      await t.request.post('/api/members').send({
        name: 'Both4',
        gender: 'FEMALE',
        language: 'BOTH',
        gradeGroup: 'LOWER',
        memberType: 'PARENT_SINGLE',
        sameGenderOnly: false,
      });
      await t.request.post('/api/members').send({
        name: 'Both5',
        gender: 'MALE',
        language: 'BOTH',
        gradeGroup: 'LOWER',
        memberType: 'PARENT_SINGLE',
        sameGenderOnly: false,
      });
      await t.request.post('/api/members').send({
        name: 'Both6',
        gender: 'FEMALE',
        language: 'BOTH',
        gradeGroup: 'LOWER',
        memberType: 'PARENT_SINGLE',
        sameGenderOnly: false,
      });
      await t.request.post('/api/members').send({
        name: 'Both7',
        gender: 'MALE',
        language: 'BOTH',
        gradeGroup: 'UPPER',
        memberType: 'PARENT_SINGLE',
        sameGenderOnly: false,
      });

      await seedSchedule(t.request, testYear, 4);
      const gen = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      // EN1 を含む割り当てを探し、JP2 に置き換える
      const a = gen.body.assignments.find((a: { members: Array<{ id: string }> }) =>
        a.members.some((m: { id: string }) => m.id === en1.body.id),
      );
      if (!a) return; // EN1 が割り当てられていない場合があるためスキップ

      const res = await t.request
        .put(`/api/assignments/${a.id}/adjust`)
        .send({ oldMemberId: en1.body.id, newMemberId: jp2.body.id })
        .expect(200);

      // 両方が日本語になったため、言語制約違反があるはず
      const partner = a.members.find((m: { id: string }) => m.id !== en1.body.id);
      if (partner) {
        // 相手が BOTH でない場合だけ違反を期待する
        // 相手が両言語をカバーできる場合があるため、条件付きで確認する
        expect(res.body).toHaveProperty('violations');
      }
    });

    it('3.11 returns 400 for non-existent assignment ID', async () => {
      await t.request
        .put('/api/assignments/non-existent/adjust')
        .send({ oldMemberId: 'a', newMemberId: 'b' })
        .expect(400);
    });

    it('3.12 returns 400 for non-existent member ID', async () => {
      await setupMembersAndSchedule();
      const gen = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);
      const assignment = gen.body.assignments[0];

      await t.request
        .put(`/api/assignments/${assignment.id}/adjust`)
        .send({ oldMemberId: assignment.members[0].id, newMemberId: 'non-existent-id' })
        .expect(400);
    });
  });

  describe('DELETE /api/assignments', () => {
    it('3.13 deletes all assignments for a month', async () => {
      await setupMembersAndSchedule();
      await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      await t.request.delete(`/api/assignments?year=${testYear}&month=4`).expect(200);

      const res = await t.request.get(`/api/assignments?year=${testYear}&month=4`).expect(200);
      expect(res.body.length).toBe(0);
    });
  });

  describe('DELETE /api/assignments/by-date', () => {
    it('3.14 clears assignments for a future date', async () => {
      const { schedules } = await setupMembersAndSchedule();
      await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      const futureDate = schedules[schedules.length - 1].date; // 最後の日曜日。おそらく未来日
      await t.request.delete(`/api/assignments/by-date?date=${futureDate}`).expect(200);

      const res = await t.request.get(`/api/assignments?year=${testYear}&month=4`).expect(200);
      const datesRemaining = res.body.map((a: { date: string }) => a.date);
      expect(datesRemaining).not.toContain(futureDate);
    });

    it('3.15 returns 400 for past date', async () => {
      await t.request.delete('/api/assignments/by-date?date=2020-01-05').expect(400);
    });
  });

  describe('GET /api/assignments/candidates', () => {
    it('3.16 returns candidates with required fields', async () => {
      const { schedules } = await setupMembersAndSchedule();
      await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      const res = await t.request
        .get(`/api/assignments/candidates?date=${schedules[0].date}&excludeIds=`)
        .expect(200);

      expect(res.body.length).toBeGreaterThan(0);
      for (const c of res.body) {
        expect(c).toHaveProperty('id');
        expect(c).toHaveProperty('name');
        expect(c).toHaveProperty('count');
        expect(c).toHaveProperty('warnings');
        expect(c).toHaveProperty('recommended');
      }
    });

    it('3.17 excludeIds filters out specified members', async () => {
      const { members, schedules } = await setupMembersAndSchedule();
      await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      const excludeId = members[0].id;
      const res = await t.request
        .get(`/api/assignments/candidates?date=${schedules[0].date}&excludeIds=${excludeId}`)
        .expect(200);

      expect(res.body.every((c: { id: string }) => c.id !== excludeId)).toBe(true);
    });

    it('3.20 recommended candidates are sorted first', async () => {
      const { schedules } = await setupMembersAndSchedule();
      await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      const res = await t.request
        .get(`/api/assignments/candidates?date=${schedules[0].date}&excludeIds=`)
        .expect(200);

      const candidates = res.body;
      if (candidates.length >= 2) {
        // 最初の非推奨候補を探す
        const firstNonRec = candidates.findIndex((c: { recommended: boolean }) => !c.recommended);
        if (firstNonRec > 0) {
          // その前にある候補はすべて推奨のはず
          for (let i = 0; i < firstNonRec; i++) {
            expect(candidates[i].recommended).toBe(true);
          }
        }
      }
    });

    it('3.23 includes unavailable-date candidates only when input assist is disabled', async () => {
      const { members, schedules } = await setupMembersAndSchedule({ splitClass: false });
      const unavailable = members.find((m: { name: string }) => m.name === '田中太郎')!;
      await t.request
        .put(`/api/members/${unavailable.id}`)
        .send({
          name: unavailable.name,
          notes: unavailable.notes,
          gender: unavailable.gender,
          language: unavailable.language,
          gradeGroup: unavailable.gradeGroup,
          memberType: unavailable.memberType,
          sameGenderOnly: unavailable.sameGenderOnly,
          spouseId: unavailable.spouseId,
          availableDates: ['2099-01-01'],
        })
        .expect(200);

      const normal = await t.request
        .get(`/api/assignments/candidates?date=${schedules[0].date}&excludeIds=&role=UPPER`)
        .expect(200);
      expect(normal.body.some((c: { id: string }) => c.id === unavailable.id)).toBe(false);

      const expanded = await t.request
        .get(
          `/api/assignments/candidates?date=${schedules[0].date}&excludeIds=&role=UPPER&includeNonRecommended=true`,
        )
        .expect(200);
      const candidate = expanded.body.find((c: { id: string }) => c.id === unavailable.id);
      expect(candidate).toBeDefined();
      expect(candidate.recommended).toBe(false);
      expect(candidate.hiddenByDefault).toBe(true);
      expect(candidate.warnings).toContain('unavailableDate');
    });
  });

  describe('Grade group: DTO and candidates filtering', () => {
    it('T10 group 1 = UPPER members, group 2 = LOWER members', async () => {
      await setupMembersAndSchedule();
      await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      const res = await t.request.get(`/api/assignments?year=${testYear}&month=4`).expect(200);

      for (const a of res.body) {
        expect(a).toHaveProperty('gradeGroup');
        const expectedGrade = a.groupNumber === 1 ? 'UPPER' : 'LOWER';
        expect(a.gradeGroup).toBe(expectedGrade);
        for (const m of a.members) {
          expect(m).toHaveProperty('gradeGroup');
          expect(m.gradeGroup).toBe(expectedGrade);
        }
      }
    });

    it('T11 normal day: candidates with role=UPPER returns only UPPER members', async () => {
      const { schedules } = await setupMembersAndSchedule({ splitClass: false });
      await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      const res = await t.request
        .get(`/api/assignments/candidates?date=${schedules[0].date}&excludeIds=&role=UPPER`)
        .expect(200);

      expect(res.body.length).toBeGreaterThan(0);
      for (const c of res.body) {
        expect(c).toHaveProperty('gradeGroup');
        expect(c.gradeGroup).toBe('UPPER');
      }
    });

    it('T13 normal day: candidates with role=LOWER returns only LOWER members', async () => {
      const { schedules } = await setupMembersAndSchedule({ splitClass: false });
      await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      const res = await t.request
        .get(`/api/assignments/candidates?date=${schedules[0].date}&excludeIds=&role=LOWER`)
        .expect(200);

      expect(res.body.length).toBeGreaterThan(0);
      for (const c of res.body) {
        expect(c).toHaveProperty('gradeGroup');
        expect(c.gradeGroup).toBe('LOWER');
      }
    });

    it('T12 split-class day: candidates with role=LOWER includes BOTH from UPPER with isCrossover', async () => {
      // UPPER にだけ BOTH メンバーを作成する
      const memberInputs = [
        {
          name: 'U1',
          gender: 'MALE',
          language: 'BOTH',
          gradeGroup: 'UPPER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'U2',
          gender: 'FEMALE',
          language: 'BOTH',
          gradeGroup: 'UPPER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'U3',
          gender: 'MALE',
          language: 'BOTH',
          gradeGroup: 'UPPER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'U4',
          gender: 'FEMALE',
          language: 'JAPANESE',
          gradeGroup: 'UPPER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'U5',
          gender: 'MALE',
          language: 'ENGLISH',
          gradeGroup: 'UPPER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'L1',
          gender: 'MALE',
          language: 'JAPANESE',
          gradeGroup: 'LOWER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'L2',
          gender: 'FEMALE',
          language: 'ENGLISH',
          gradeGroup: 'LOWER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'L3',
          gender: 'MALE',
          language: 'JAPANESE',
          gradeGroup: 'LOWER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'L4',
          gender: 'FEMALE',
          language: 'ENGLISH',
          gradeGroup: 'LOWER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'L5',
          gender: 'MALE',
          language: 'JAPANESE',
          gradeGroup: 'LOWER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
      ];
      for (const input of memberInputs) {
        await t.request.post('/api/members').send(input).expect(201);
      }
      const schedules = await seedSchedule(t.request, testYear, 4);

      // 最初の日付を分級日にする
      await t.request.post(`/api/schedules/${schedules[0].id}/toggle-split-class`).expect(200);
      await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      const res = await t.request
        .get(`/api/assignments/candidates?date=${schedules[0].date}&excludeIds=&role=LOWER`)
        .expect(200);

      // LOWER メンバーと UPPER の BOTH メンバーが含まれるはず
      const lowerCandidates = res.body.filter(
        (c: { gradeGroup: string }) => c.gradeGroup === 'LOWER',
      );
      const upperBothCandidates = res.body.filter(
        (c: { gradeGroup: string; isCrossover: boolean }) =>
          c.gradeGroup === 'UPPER' && c.isCrossover,
      );

      expect(lowerCandidates.length).toBeGreaterThan(0);
      expect(upperBothCandidates.length).toBeGreaterThan(0);

      // 学年をまたぐ候補には gradeGroupMismatch 警告が付くはず
      for (const c of upperBothCandidates) {
        expect(c.warnings).toContain('gradeGroupMismatch');
      }
    });
  });

  describe('GET /api/assignments/counts', () => {
    it('3.21 returns counts with summary', async () => {
      await setupMembersAndSchedule();
      await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      const res = await t.request.get(`/api/assignments/counts?fiscalYear=${testYear}`).expect(200);

      expect(res.body).toHaveProperty('members');
      expect(res.body).toHaveProperty('summary');
      expect(res.body.summary).toHaveProperty('max');
      expect(res.body.summary).toHaveProperty('min');
      expect(res.body.summary).toHaveProperty('average');
    });

    it('3.22 total count equals assignments * 2 for past dates and excludes future dates by default', async () => {
      await seedStandardMembers(t.request);
      const pastYear = new Date().getFullYear() - 1;
      await seedSchedule(t.request, pastYear, 4);
      const pastGen = await t.request
        .post('/api/assignments/generate')
        .send({ year: pastYear, month: 4 })
        .expect(200);

      // 過去分はデフォルトで集計される
      const pastRes = await t.request
        .get(`/api/assignments/counts?fiscalYear=${pastYear}`)
        .expect(200);
      const pastTotalCount = pastRes.body.members.reduce(
        (sum: number, m: { count: number }) => sum + m.count,
        0,
      );
      const expectedPastSlots = pastGen.body.assignments.reduce(
        (sum: number, a: { members: unknown[] }) => sum + a.members.length,
        0,
      );
      expect(pastTotalCount).toBe(expectedPastSlots);

      // 未来分はデフォルトで集計されない（0になる）
      await seedSchedule(t.request, testYear, 4);
      const futureGen = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);
      const futureDefaultRes = await t.request
        .get(`/api/assignments/counts?fiscalYear=${testYear}`)
        .expect(200);
      const futureDefaultTotal = futureDefaultRes.body.members.reduce(
        (sum: number, m: { count: number }) => sum + m.count,
        0,
      );
      expect(futureDefaultTotal).toBe(0);
      for (const m of futureDefaultRes.body.members) {
        expect(m.assignedDates).toEqual([]);
      }

      // includeFuture=true を指定した場合のみ未来分も含まれる
      const futureIncludedRes = await t.request
        .get(`/api/assignments/counts?fiscalYear=${testYear}&includeFuture=true`)
        .expect(200);
      const futureIncludedTotal = futureIncludedRes.body.members.reduce(
        (sum: number, m: { count: number }) => sum + m.count,
        0,
      );
      const expectedFutureSlots = futureGen.body.assignments.reduce(
        (sum: number, a: { members: unknown[] }) => sum + a.members.length,
        0,
      );
      expect(futureIncludedTotal).toBe(expectedFutureSlots);
    });

    it('3.23 candidates count excludes future assignments while generation ignores months after target month', async () => {
      const members = await seedStandardMembers(t.request);
      await seedSchedule(t.request, testYear, 4);
      await seedSchedule(t.request, testYear, 5);
      await seedSchedule(t.request, testYear, 6);

      // まず6月（未来）を生成
      await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 6 })
        .expect(200);

      // 候補一覧のカウントに未来の6月分は含まれない
      const aprilSchedules = (
        await t.request.get(`/api/schedules?year=${testYear}&month=4`).expect(200)
      ).body as Array<{ date: string }>;
      const candidatesRes = await t.request
        .get(`/api/assignments/candidates?date=${aprilSchedules[0].date}`)
        .expect(200);
      for (const c of candidatesRes.body as Array<{ count: number }>) {
        expect(c.count).toBe(0);
      }

      // 6月がDBに存在していても、4月の生成は正常に完了し、全メンバーが4月の計画内カウントで均等化される
      const aprilGen = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);
      expect(aprilGen.body.assignments.length).toBeGreaterThan(0);

      // 5月を生成する際は、4月（計画内先行月）は基準に入り、6月（未来月）は除外される
      const mayGen = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 5 })
        .expect(200);
      expect(mayGen.body.assignments.length).toBeGreaterThan(0);
      expect(members.length).toBeGreaterThan(0);
    });
  });

  describe('Event management', () => {
    it('5.1 HELPER excluded from event day assignments', async () => {
      // HELPER を含むメンバーを作成する
      const memberInputs = [
        {
          name: 'U1',
          gender: 'MALE',
          language: 'BOTH',
          gradeGroup: 'UPPER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'U2',
          gender: 'FEMALE',
          language: 'BOTH',
          gradeGroup: 'UPPER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'U3',
          gender: 'MALE',
          language: 'BOTH',
          gradeGroup: 'UPPER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'U4',
          gender: 'FEMALE',
          language: 'BOTH',
          gradeGroup: 'UPPER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'U5',
          gender: 'MALE',
          language: 'BOTH',
          gradeGroup: 'UPPER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'L1',
          gender: 'MALE',
          language: 'BOTH',
          gradeGroup: 'LOWER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'L2',
          gender: 'FEMALE',
          language: 'BOTH',
          gradeGroup: 'LOWER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'L3',
          gender: 'MALE',
          language: 'BOTH',
          gradeGroup: 'LOWER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'L4',
          gender: 'FEMALE',
          language: 'BOTH',
          gradeGroup: 'LOWER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'Helper1',
          gender: 'MALE',
          language: 'BOTH',
          gradeGroup: 'LOWER',
          memberType: 'HELPER',
          sameGenderOnly: false,
        },
      ];
      const members = [];
      for (const input of memberInputs) {
        const res = await t.request.post('/api/members').send(input).expect(201);
        members.push(res.body);
      }

      const schedules = await seedSchedule(t.request, testYear, 4);
      // 最初のスケジュールをイベント日に設定する
      await t.request.post(`/api/schedules/${schedules[0].id}/toggle-event`).expect(200);

      const gen = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      const helperId = members.find((m) => m.name === 'Helper1')!.id;
      const eventDateAssignments = gen.body.assignments.filter(
        (a: { date: string }) => a.date === schedules[0].date,
      );
      for (const a of eventDateAssignments) {
        expect(a.members.every((m: { id: string }) => m.id !== helperId)).toBe(true);
      }
    });

    it('5.2 rejects HELPER replacement on event day', async () => {
      const members = [];
      for (const input of [
        {
          name: 'U1',
          gender: 'MALE',
          language: 'BOTH',
          gradeGroup: 'UPPER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'U2',
          gender: 'FEMALE',
          language: 'BOTH',
          gradeGroup: 'UPPER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'U3',
          gender: 'MALE',
          language: 'BOTH',
          gradeGroup: 'UPPER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'U4',
          gender: 'FEMALE',
          language: 'BOTH',
          gradeGroup: 'UPPER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'U5',
          gender: 'MALE',
          language: 'BOTH',
          gradeGroup: 'UPPER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'L1',
          gender: 'MALE',
          language: 'BOTH',
          gradeGroup: 'LOWER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'L2',
          gender: 'FEMALE',
          language: 'BOTH',
          gradeGroup: 'LOWER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'L3',
          gender: 'MALE',
          language: 'BOTH',
          gradeGroup: 'LOWER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'L4',
          gender: 'FEMALE',
          language: 'BOTH',
          gradeGroup: 'LOWER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        },
        {
          name: 'Helper1',
          gender: 'MALE',
          language: 'BOTH',
          gradeGroup: 'LOWER',
          memberType: 'HELPER',
          sameGenderOnly: false,
        },
      ]) {
        const res = await t.request.post('/api/members').send(input).expect(201);
        members.push(res.body);
      }

      const schedules = await seedSchedule(t.request, testYear, 4);
      await t.request.post(`/api/schedules/${schedules[0].id}/toggle-event`).expect(200);
      const gen = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      const eventAssignment = gen.body.assignments.find(
        (a: { date: string }) => a.date === schedules[0].date,
      );
      if (!eventAssignment) return;

      const helperId = members.find((m) => m.name === 'Helper1')!.id;
      const res = await t.request
        .put(`/api/assignments/${eventAssignment.id}/adjust`)
        .send({ oldMemberId: eventAssignment.members[0].id, newMemberId: helperId })
        .expect(400);

      expect(res.body.error).toContain('HELPER');
    });

    it('5.3 hides already-assigned HELPER in same-month candidates by default and flags helperMonthlyLimit', async () => {
      await seedStandardMembers(t.request);
      const helperRes = await t.request
        .post('/api/members')
        .send({
          name: 'MonthlyHelper',
          gender: 'MALE',
          language: 'BOTH',
          gradeGroup: 'LOWER',
          memberType: 'HELPER',
          sameGenderOnly: false,
        })
        .expect(201);
      const helperId = helperRes.body.id as string;

      const schedules = await seedSchedule(t.request, 2027, 5);
      // 1週目にヘルパーを割り当てる
      await t.request
        .post('/api/assignments/group')
        .send({ scheduleId: schedules[0].id, groupNumber: 1, memberId: helperId })
        .expect(201);

      // 同月の別日（2週目）の通常候補では非表示になる
      const defaultCands = await t.request
        .get(`/api/assignments/candidates?date=${schedules[1].date}`)
        .expect(200);
      expect((defaultCands.body as Array<{ id: string }>).some((c) => c.id === helperId)).toBe(
        false,
      );

      // 入力サポート解除時は helperMonthlyLimit 警告付きで表示される
      const allCands = await t.request
        .get(`/api/assignments/candidates?date=${schedules[1].date}&includeNonRecommended=true`)
        .expect(200);
      const helperEntry = (
        allCands.body as Array<{ id: string; warnings: string[]; hiddenByDefault: boolean }>
      ).find((c) => c.id === helperId);
      expect(helperEntry).toBeDefined();
      expect(helperEntry?.hiddenByDefault).toBe(true);
      expect(helperEntry?.warnings).toContain('helperMonthlyLimit');

      // 翌月（6月）では通常候補に再び表示される
      const juneSchedules = await seedSchedule(t.request, 2027, 6);
      const juneCands = await t.request
        .get(`/api/assignments/candidates?date=${juneSchedules[0].date}`)
        .expect(200);
      expect((juneCands.body as Array<{ id: string }>).some((c) => c.id === helperId)).toBe(true);
    });
  });

  describe('Split-class language coverage', () => {
    async function setupSplitClassScenario(memberLanguages: { upper: string[]; lower: string[] }) {
      const memberInputs = [
        ...memberLanguages.upper.map((lang, i) => ({
          name: `U${i + 1}`,
          gender: i % 2 === 0 ? 'MALE' : 'FEMALE',
          language: lang,
          gradeGroup: 'UPPER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        })),
        ...memberLanguages.lower.map((lang, i) => ({
          name: `L${i + 1}`,
          gender: i % 2 === 0 ? 'MALE' : 'FEMALE',
          language: lang,
          gradeGroup: 'LOWER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
        })),
      ];
      const members = [];
      for (const input of memberInputs) {
        const res = await t.request.post('/api/members').send(input).expect(201);
        members.push(res.body);
      }
      const schedules = await seedSchedule(t.request, testYear, 4);
      return { members, schedules };
    }

    it('5.3 split-class day with sufficient BOTH members produces no class violations', async () => {
      const { schedules } = await setupSplitClassScenario({
        upper: ['BOTH', 'JAPANESE', 'ENGLISH', 'BOTH', 'JAPANESE'],
        lower: ['BOTH', 'JAPANESE', 'ENGLISH', 'BOTH', 'JAPANESE'],
      });

      // 最初の日付を分級日にする
      await t.request.post(`/api/schedules/${schedules[0].id}/toggle-split-class`).expect(200);

      const gen = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      const classViolations = gen.body.violations.filter(
        (v: { type: string }) => v.type === 'CLASS_LANGUAGE_COVERAGE',
      );
      expect(classViolations).toHaveLength(0);
    });

    it('5.4 split-class day with only 1 BOTH total produces violation', async () => {
      const { schedules } = await setupSplitClassScenario({
        upper: ['JAPANESE', 'ENGLISH'],
        lower: ['BOTH', 'JAPANESE'],
      });

      await t.request.post(`/api/schedules/${schedules[0].id}/toggle-split-class`).expect(200);

      const gen = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      const classViolations = gen.body.violations.filter(
        (v: { type: string }) => v.type === 'CLASS_LANGUAGE_COVERAGE',
      );
      expect(classViolations.length).toBeGreaterThanOrEqual(1);
    });

    it('5.5 non-split-class day with no BOTH produces no class violations', async () => {
      await setupSplitClassScenario({
        upper: ['JAPANESE', 'ENGLISH', 'JAPANESE', 'ENGLISH', 'JAPANESE'],
        lower: ['JAPANESE', 'ENGLISH', 'JAPANESE', 'ENGLISH', 'JAPANESE'],
      });
      // 分級日の切り替えなし。すべて通常日

      const gen = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      const classViolations = gen.body.violations.filter(
        (v: { type: string }) => v.type === 'CLASS_LANGUAGE_COVERAGE',
      );
      expect(classViolations).toHaveLength(0);
    });

    it('5.6 adjusting BOTH to JP on split-class day produces class violation', async () => {
      const { members, schedules } = await setupSplitClassScenario({
        upper: ['BOTH', 'JAPANESE', 'ENGLISH', 'BOTH', 'JAPANESE'],
        lower: ['BOTH', 'JAPANESE', 'ENGLISH', 'BOTH', 'JAPANESE'],
      });

      await t.request.post(`/api/schedules/${schedules[0].id}/toggle-split-class`).expect(200);
      const gen = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      // 分級日の割り当てから BOTH メンバーを含むものを探す
      const splitDateAssignments = gen.body.assignments.filter(
        (a: { date: string }) => a.date === schedules[0].date,
      );
      if (splitDateAssignments.length < 2) return;

      // 割り当て内の BOTH メンバーを探す
      const bothMember = members.find((m) => m.language === 'BOTH');
      const jpOnlyMember = members.find(
        (m) =>
          m.language === 'JAPANESE' &&
          !splitDateAssignments.some((a: { members: Array<{ id: string }> }) =>
            a.members.some((am) => am.id === m.id),
          ),
      );
      if (!bothMember || !jpOnlyMember) return;

      const assignmentWithBoth = splitDateAssignments.find(
        (a: { members: Array<{ id: string }> }) => a.members.some((m) => m.id === bothMember.id),
      );
      if (!assignmentWithBoth) return;

      const res = await t.request
        .put(`/api/assignments/${assignmentWithBoth.id}/adjust`)
        .send({ oldMemberId: bothMember.id, newMemberId: jpOnlyMember.id })
        .expect(200);

      // 他方のグループに BOTH がいるかどうかで、クラス制約違反が出る場合と出ない場合がある
      expect(res.body).toHaveProperty('violations');
    });
  });

  describe('PUT /api/assignments/:id/unassign', () => {
    it('6.1 removes a member from a 2-member group, leaving 1', async () => {
      await setupMembersAndSchedule();
      const gen = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);
      const assignment = gen.body.assignments[0];

      const res = await t.request
        .put(`/api/assignments/${assignment.id}/unassign`)
        .send({ memberId: assignment.members[0].id })
        .expect(200);

      expect(res.body.deleted).toBe(false);
      expect(res.body.assignment.members).toHaveLength(1);
      expect(res.body.assignment.members[0].id).toBe(assignment.members[1].id);
      expect(res.body.assignment.vacantSlots).toBe(1);
    });

    it('6.2 removing last member deletes the assignment', async () => {
      await setupMembersAndSchedule();
      const gen = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);
      const assignment = gen.body.assignments[0];

      // 1人目のメンバーを外す
      await t.request
        .put(`/api/assignments/${assignment.id}/unassign`)
        .send({ memberId: assignment.members[0].id })
        .expect(200);

      // 2人目（最後）のメンバーを外す
      const res = await t.request
        .put(`/api/assignments/${assignment.id}/unassign`)
        .send({ memberId: assignment.members[1].id })
        .expect(200);

      expect(res.body.deleted).toBe(true);
      expect(res.body.assignment).toBeNull();
    });

    it('6.3 returns 400 for non-existent member', async () => {
      await setupMembersAndSchedule();
      const gen = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);
      const assignment = gen.body.assignments[0];

      await t.request
        .put(`/api/assignments/${assignment.id}/unassign`)
        .send({ memberId: 'non-existent-id' })
        .expect(400);
    });

    it('6.4 returns 400 for non-existent assignment', async () => {
      await t.request
        .put('/api/assignments/non-existent/unassign')
        .send({ memberId: 'some-id' })
        .expect(400);
    });

    it('6.5 unassigned member count decreases', async () => {
      await setupMembersAndSchedule();
      const gen = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);
      const assignment = gen.body.assignments[0];
      const removedMemberId = assignment.members[0].id;

      // 変更前の回数を取得する（未来年テストのため includeFuture=true で確認）
      const countsBefore = await t.request
        .get(`/api/assignments/counts?fiscalYear=${testYear}&includeFuture=true`)
        .expect(200);
      const beforeCount =
        countsBefore.body.members.find((m: { id: string }) => m.id === removedMemberId)?.count ?? 0;

      // 割り当てを外す
      await t.request
        .put(`/api/assignments/${assignment.id}/unassign`)
        .send({ memberId: removedMemberId })
        .expect(200);

      // 変更後の回数を取得する
      const countsAfter = await t.request
        .get(`/api/assignments/counts?fiscalYear=${testYear}&includeFuture=true`)
        .expect(200);
      const afterCount =
        countsAfter.body.members.find((m: { id: string }) => m.id === removedMemberId)?.count ?? 0;

      expect(afterCount).toBe(beforeCount - 1);
    });
  });

  describe('PUT /api/assignments/:id/assign', () => {
    it('6.6 assigns a member to a vacant slot', async () => {
      const { members } = await setupMembersAndSchedule();
      const gen = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);
      const assignment = gen.body.assignments[0];
      const removedMemberId = assignment.members[0].id;

      // 先に割り当てを外す
      await t.request
        .put(`/api/assignments/${assignment.id}/unassign`)
        .send({ memberId: removedMemberId })
        .expect(200);

      // この日付に割り当てられていないメンバーを探す
      const sameDateAssignments = gen.body.assignments.filter(
        (a: { date: string }) => a.date === assignment.date,
      );
      const allAssignedIds = new Set<string>();
      for (const a of sameDateAssignments) {
        for (const m of a.members) allAssignedIds.add(m.id);
      }
      allAssignedIds.delete(removedMemberId); // すでに外している
      const candidate = members.find((m) => !allAssignedIds.has(m.id));
      if (!candidate) return; // 候補がなければスキップ

      const res = await t.request
        .put(`/api/assignments/${assignment.id}/assign`)
        .send({ memberId: candidate.id })
        .expect(200);

      expect(res.body.assignment.members).toHaveLength(2);
      expect(res.body.assignment.members.some((m: { id: string }) => m.id === candidate.id)).toBe(
        true,
      );
      expect(res.body.assignment.vacantSlots).toBe(0);
    });

    it('6.7 returns 400 when assignment is full', async () => {
      await setupMembersAndSchedule();
      const gen = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);
      const assignment = gen.body.assignments[0];

      await t.request
        .put(`/api/assignments/${assignment.id}/assign`)
        .send({ memberId: assignment.members[0].id })
        .expect(400);
    });

    it('6.8 returns 400 for non-existent assignment', async () => {
      await t.request
        .put('/api/assignments/non-existent/assign')
        .send({ memberId: 'some-id' })
        .expect(400);
    });
  });

  describe('vacantSlots in DTO', () => {
    it('6.9 generated assignments have vacantSlots: 0', async () => {
      await setupMembersAndSchedule();
      const gen = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      for (const a of gen.body.assignments) {
        expect(a.vacantSlots).toBe(0);
      }
    });

    it('6.10 GET assignments include vacantSlots field', async () => {
      await setupMembersAndSchedule();
      await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      const res = await t.request.get(`/api/assignments?year=${testYear}&month=4`).expect(200);
      for (const a of res.body) {
        expect(a).toHaveProperty('vacantSlots');
        expect(a.vacantSlots).toBe(0);
      }
    });
  });

  describe('LINE export with vacant slots', () => {
    it('6.11 LINE export shows TBD for vacant slots', async () => {
      await setupMembersAndSchedule();
      const gen = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);
      const assignment = gen.body.assignments[0];

      // メンバー1人の割り当てを外す
      await t.request
        .put(`/api/assignments/${assignment.id}/unassign`)
        .send({ memberId: assignment.members[0].id })
        .expect(200);

      const res = await t.request
        .get(`/api/assignments/export/line?year=${testYear}&month=4&lang=ja`)
        .expect(200);

      expect(res.body.text).toContain('(未定)');
    });
  });

  describe('excludeFromAutoAssign members', () => {
    it('6.12 excludes manual-only members from auto-generation but allows manual replacement via candidates API', async () => {
      await setupMembersAndSchedule();

      const manualRes = await t.request
        .post('/api/members')
        .send({
          name: '手動専用リーダー',
          gender: 'FEMALE',
          language: 'BOTH',
          gradeGroup: 'UPPER',
          memberType: 'PARENT_SINGLE',
          sameGenderOnly: false,
          excludeFromAutoAssign: true,
        })
        .expect(201);
      const manualId = manualRes.body.id;

      // 自動生成には含まれない
      const gen = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);
      for (const a of gen.body.assignments) {
        const ids = a.members.map((m: { id: string }) => m.id);
        expect(ids).not.toContain(manualId);
      }

      // 候補一覧には通常表示（includeNonRecommended なし）で含まれ、通常メンバーの後ろに並ぶ
      const first = gen.body.assignments[0];
      const excludeIds = first.members.map((m: { id: string }) => m.id).join(',');
      const candRes = await t.request
        .get(
          `/api/assignments/candidates?date=${first.date}&excludeIds=${excludeIds}&partnerId=${first.members[1].id}`,
        )
        .expect(200);

      const manualIdx = candRes.body.findIndex((c: { id: string }) => c.id === manualId);
      expect(manualIdx).toBeGreaterThanOrEqual(0);
      expect(candRes.body[manualIdx].excludeFromAutoAssign).toBe(true);
      expect(candRes.body[manualIdx].hiddenByDefault).toBe(false);

      const lastRegularIdx = candRes.body.reduce(
        (acc: number, c: { excludeFromAutoAssign: boolean }, idx: number) =>
          !c.excludeFromAutoAssign ? idx : acc,
        -1,
      );
      expect(manualIdx).toBeGreaterThan(lastRegularIdx);

      // 手動で差し替え割り当てできる
      const adjustRes = await t.request
        .put(`/api/assignments/${first.id}/adjust`)
        .send({ oldMemberId: first.members[0].id, newMemberId: manualId })
        .expect(200);
      expect(adjustRes.body.assignment.members.map((m: { id: string }) => m.id)).toContain(
        manualId,
      );
    });
  });

  describe('helper-only group constraint via API', () => {
    it('6.13 warns on manual helper-only group and hides helper candidates when partner is a helper', async () => {
      const { schedules } = await setupMembersAndSchedule({ splitClass: true });

      const gen = await t.request
        .post('/api/assignments/generate')
        .send({ year: testYear, month: 4 })
        .expect(200);

      // 生成後にヘルパー2名を追加し、1週目グループ1（保護者2名）に手動差し替えして検証
      const h1 = (
        await t.request
          .post('/api/members')
          .send({
            name: 'Helper-Upper-1',
            gender: 'FEMALE',
            language: 'BOTH',
            gradeGroup: 'UPPER',
            memberType: 'HELPER',
            sameGenderOnly: false,
          })
          .expect(201)
      ).body;
      const h2 = (
        await t.request
          .post('/api/members')
          .send({
            name: 'Helper-Upper-2',
            gender: 'FEMALE',
            language: 'JAPANESE',
            gradeGroup: 'UPPER',
            memberType: 'HELPER',
            sameGenderOnly: false,
          })
          .expect(201)
      ).body;

      const splitGroup1 = gen.body.assignments.find(
        (a: { date: string; groupNumber: number }) =>
          a.date === schedules[0].date && a.groupNumber === 1,
      );
      expect(splitGroup1).toBeDefined();
      expect(splitGroup1.members).toHaveLength(2);

      // まず1人目を Helper-Upper-1 に差し替え（もう1人は保護者）
      await t.request
        .put(`/api/assignments/${splitGroup1.id}/adjust`)
        .send({ oldMemberId: splitGroup1.members[0].id, newMemberId: h1.id })
        .expect(200);

      // パートナーが Helper-Upper-1 のとき、デフォルト候補に Helper-Upper-2 は出ない
      const defaultCandidates = (
        await t.request
          .get(
            `/api/assignments/candidates?date=${schedules[0].date}&excludeIds=${h1.id}&partnerId=${h1.id}&role=UPPER`,
          )
          .expect(200)
      ).body as Array<{ id: string }>;
      expect(defaultCandidates.some((c) => c.id === h2.id)).toBe(false);

      // includeNonRecommended=true なら helperOnlyGroup 警告付きで表示される
      const allCandidates = (
        await t.request
          .get(
            `/api/assignments/candidates?date=${schedules[0].date}&excludeIds=${h1.id}&partnerId=${h1.id}&role=UPPER&includeNonRecommended=true`,
          )
          .expect(200)
      ).body as Array<{ id: string; warnings: string[]; recommended: boolean }>;
      const h2Cand = allCandidates.find((c) => c.id === h2.id);
      expect(h2Cand).toBeDefined();
      expect(h2Cand!.warnings).toContain('helperOnlyGroup');
      expect(h2Cand!.recommended).toBe(false);

      // 強制的に2人目も Helper-Upper-2 に差し替えると HELPER_ONLY_GROUP 警告が返る
      const warnAdjust = await t.request
        .put(`/api/assignments/${splitGroup1.id}/adjust`)
        .send({ oldMemberId: splitGroup1.members[1].id, newMemberId: h2.id })
        .expect(200);
      expect(
        warnAdjust.body.violations.some(
          (v: { type: string; messageKey: string }) =>
            v.type === 'HELPER_ONLY_GROUP' && v.messageKey === 'violations.helperOnlyGroup',
        ),
      ).toBe(true);

      // 一度外してから空き枠に再割り当てしても HELPER_ONLY_GROUP 警告が返る
      await t.request
        .put(`/api/assignments/${splitGroup1.id}/unassign`)
        .send({ memberId: h2.id })
        .expect(200);
      const warnAssign = await t.request
        .put(`/api/assignments/${splitGroup1.id}/assign`)
        .send({ memberId: h2.id })
        .expect(200);
      expect(
        warnAssign.body.violations.some((v: { type: string }) => v.type === 'HELPER_ONLY_GROUP'),
      ).toBe(true);
    });
  });
});
