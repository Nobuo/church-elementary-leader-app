import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { JUNIOR_LEADER_SHEET_URL } from '@domain/services/line-message-formatter';
import { createTestApp, seedStandardMembers, seedSchedule, type TestApp } from './helpers/setup';

describe('Export API', () => {
  let t: TestApp;
  const testYear = new Date().getFullYear() + 1;

  beforeEach(async () => {
    t = createTestApp();
    await seedStandardMembers(t.request);
    const schedules = await seedSchedule(t.request, testYear, 4);
    for (const s of schedules) {
      await t.request.post(`/api/schedules/${s.id}/toggle-split-class`).expect(200);
    }
    await t.request
      .post('/api/assignments/generate')
      .send({ year: testYear, month: 4 })
      .expect(200);
  });
  afterEach(() => {
    t.close();
  });

  describe('GET /api/assignments/export/csv', () => {
    it('4.1 exports CSV in Japanese with BOM', async () => {
      const res = await t.request
        .get(`/api/assignments/export/csv?year=${testYear}&month=4&lang=ja`)
        .expect(200);

      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.text).toContain('\uFEFF');
      expect(res.text).toContain('日付');
    });

    it('4.2 exports CSV in English', async () => {
      const res = await t.request
        .get(`/api/assignments/export/csv?year=${testYear}&month=4&lang=en`)
        .expect(200);

      expect(res.text).toContain('Date');
    });

    it('4.3 has correct Content-Disposition filename', async () => {
      const res = await t.request
        .get(`/api/assignments/export/csv?year=${testYear}&month=4&lang=ja`)
        .expect(200);

      expect(res.headers['content-disposition']).toContain(`schedule-${testYear}-4.csv`);
    });
  });

  describe('GET /api/assignments/export/line', () => {
    it('4.4 exports LINE text in Japanese', async () => {
      const res = await t.request
        .get(`/api/assignments/export/line?year=${testYear}&month=4&lang=ja`)
        .expect(200);

      expect(res.body).toHaveProperty('text');
      expect(res.body.text).toContain(String(testYear));
      expect(res.body.text).toContain('※ヘルパーの方で難しい日がありましたら');
    });

    it('4.5 exports LINE text in English', async () => {
      const res = await t.request
        .get(`/api/assignments/export/line?year=${testYear}&month=4&lang=en`)
        .expect(200);

      expect(res.body.text).toContain('Leader Schedule');
      expect(res.body.text).toContain('If any helper');
      expect(res.body.text).toContain('Junior Leader schedule');
    });

    it('4.6 exports LINE text in bilingual (EN + JA) format', async () => {
      const res = await t.request
        .get(`/api/assignments/export/line?year=${testYear}&month=4&lang=both`)
        .expect(200);

      const text: string = res.body.text;
      const enIdx = text.indexOf(`📅 ${testYear}/4 Leader Schedule`);
      const jaIdx = text.indexOf(`📅 ${testYear}年4月 リーダー担当表`);
      expect(enIdx).toBe(0);
      expect(jaIdx).toBeGreaterThan(enIdx);
      expect(text).toContain('Junior Leader schedule');
      expect(text).toContain('以下日直の表です');
      expect(text.split(JUNIOR_LEADER_SHEET_URL)).toHaveLength(2);
      expect(res.body.monthCount).toBe(1);
    });

    it('4.7 exports LINE text across multiple months (3m, 6m, all_future) and validates range', async () => {
      // Seed May, June, July with assignments, and August with schedule only (no assignments)
      for (const m of [5, 6, 7]) {
        await seedSchedule(t.request, testYear, m);
        await t.request
          .post('/api/assignments/generate')
          .send({ year: testYear, month: m })
          .expect(200);
      }
      await seedSchedule(t.request, testYear, 8);

      // 3m starting April -> April, May, June only (excludes July)
      const res3m = await t.request
        .get(`/api/assignments/export/line?year=${testYear}&month=4&lang=both&range=3m`)
        .expect(200);
      expect(res3m.body.startYear).toBe(testYear);
      expect(res3m.body.startMonth).toBe(4);
      expect(res3m.body.endYear).toBe(testYear);
      expect(res3m.body.endMonth).toBe(6);
      expect(res3m.body.monthCount).toBe(3);
      expect(res3m.body.text).toContain(`📅 ${testYear}/4-6 Leader Schedule`);
      expect(res3m.body.text).toContain(`📅 ${testYear}年4月〜6月 リーダー担当表`);
      expect(res3m.body.text).toContain(`■ ${testYear}年6月`);
      expect(res3m.body.text).not.toContain(`■ ${testYear}年7月`);
      expect(res3m.body.text.split(JUNIOR_LEADER_SHEET_URL)).toHaveLength(2);

      // all_future starting May -> May, June, July (stops at last assigned month, ignores August)
      const resAll = await t.request
        .get(`/api/assignments/export/line?year=${testYear}&month=5&lang=both&range=all_future`)
        .expect(200);
      expect(resAll.body.startMonth).toBe(5);
      expect(resAll.body.endMonth).toBe(7);
      expect(resAll.body.monthCount).toBe(3);
      expect(resAll.body.text).toContain(`📅 ${testYear}/5-7 Leader Schedule`);
      expect(resAll.body.text).toContain(`📅 ${testYear}年5月〜7月 リーダー担当表`);
      expect(resAll.body.text).not.toContain(`■ ${testYear}年8月`);
      expect(resAll.body.text.split(JUNIOR_LEADER_SHEET_URL)).toHaveLength(2);

      // Invalid range returns 400
      await t.request
        .get(`/api/assignments/export/line?year=${testYear}&month=4&lang=both&range=invalid`)
        .expect(400);
    });
  });
});
