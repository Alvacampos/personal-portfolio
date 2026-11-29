// @vitest-environment node
import { createHmac } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { parseDegreeProgress } from '~/data/degree-progress-schema';

import { signRequest } from './client.ts';
import { implausibleReason } from './sync.ts';
import {
  evaluationsFromActivities,
  parseCareerName,
  parseResultLabel,
  titleCaseEs,
  transform,
} from './transform.ts';

// Synthetic fixture shaped like the live responses (no real ids or personal data).
const subject = (code: string, semester: string, status: string, name = code) => ({
  subjectCode: code,
  subjectName: name,
  semester,
  status,
  statusText: { A: 'Aprobada', R: 'Regular', RP: 'Regularidad pend.', NPC: 'No puede cursar' }[
    status
  ] as string,
  duration: 'Semestral',
  // Not-started subjects echo the current term — must not date their semester.
  coursePeriod: status === 'NPC' ? '202602' : semester === '1' ? '202601' : '202602',
  encryptedId: `enc-${code}`,
});

const raw = {
  careerInfo: {
    id: 'x',
    careerName: 'LICENCIATURA EN INTELIGENCIA ARTIFICIAL - 2025 (A distancia)',
    careerCode: 'LIC-EN-IA-2025-D',
  },
  subjects: [
    subject('AED', '1', 'A', 'ALGORITMOS Y ESTRUCTURAS DE DATOS'),
    subject('PLN', '2', 'R', 'PROCESAMIENTO DE LENGUAJE NATURAL (NLP)'),
    subject('VC', '2', 'RP'),
    subject('SD', '3', 'NPC'),
  ],
  curriculum: { averageWithoutDeferrals: 8.5, averageWithDeferrals: 8.25, entryPeriod: '01/2026' },
  examsByCode: {
    AED: [
      { date: '2026-02-01T00:00:00', grade: '2.00', gradeText: 'Desaprobado', approved: false },
      { date: '2026-07-29T00:00:00', grade: '8.00', gradeText: 'Aprobado', approved: true },
    ],
  },
  activities: [
    {
      code: 'EVAL',
      subgroups: [
        {
          title: 'PLN - (02/2026 A) - LIC.EN IA  - 2025 (D)',
          resources: [
            {
              name: 'Ev. Parcial N° 1',
              startDate: '2026-08-17T00:00:00',
              endDate: '2026-12-20T00:00:00',
              detail: [
                { description: 'Obligatoria', style: null },
                { description: 'Aprobado (8.00)', style: '{"color":"#009933"}' },
              ],
            },
          ],
        },
        {
          title: 'COMP-INI - (03/2025 B) - CURSO DE INGRESO 2022 (D)',
          resources: [{ name: 'Ev. Parcial N° 1', detail: [] }],
        },
      ],
    },
  ],
};

describe('ubp transform', () => {
  const out = transform(raw, { syncedAt: '2026-11-28T00:00:00.000Z' });

  it('groups semesters into years (ceil(semester / 2))', () => {
    expect(out.years.map((y) => [y.year, y.semesters.map((s) => s.semester)])).toEqual([
      [1, [1, 2]],
      [2, [3]],
    ]);
  });

  it('maps statuses and counts them', () => {
    expect(out.summary).toMatchObject({
      total: 4,
      approved: 1,
      regular: 1,
      regularityPending: 1,
      blocked: 1,
      average: 8.5,
    });
  });

  it('takes the latest approved exam as the final grade', () => {
    expect(out.years[0].semesters[0].subjects[0].finalGrade).toEqual({
      grade: 8,
      label: 'Aprobado',
      date: '2026-07-29',
    });
  });

  it('attaches evaluations by subject code and drops non-plan modules', () => {
    const pln = out.years[0].semesters[1].subjects.find((s) => s.code === 'PLN')!;
    expect(pln.evaluations).toEqual([
      {
        name: 'Ev. Parcial N° 1',
        kind: 'partial',
        required: true,
        period: '02/2026',
        window: { from: '2026-08-17', to: '2026-12-20' },
        result: { status: 'approved', score: 8, label: 'Aprobado (8.00)' },
      },
    ]);
    expect(evaluationsFromActivities(raw.activities, ['AED'])).toEqual({});
  });

  it('produces a snapshot the route schema accepts (writer ↔ reader contract)', () => {
    expect(parseDegreeProgress(out)).toEqual(out);
    expect(implausibleReason(out)).toBeNull();
  });

  it('flags implausible snapshots so the cron keeps the previous one', () => {
    const renamed = transform(
      { ...raw, subjects: raw.subjects.map((s) => ({ ...s, status: 'XYZ' })) },
      { syncedAt: '2026-11-28T00:00:00.000Z' }
    );
    expect(implausibleReason(renamed)).toMatch(/unknown status/);
  });

  it('never leaks encrypted ids', () => {
    expect(JSON.stringify(out)).not.toContain('enc-');
  });

  it('parses plan name, labels and Spanish title case', () => {
    expect(parseCareerName(raw.careerInfo.careerName)).toEqual({
      name: 'Licenciatura en Inteligencia Artificial',
      planYear: 2025,
      modality: 'A distancia',
    });
    expect(titleCaseEs('PROCESAMIENTO DE LENGUAJE NATURAL (NLP)')).toBe(
      'Procesamiento de Lenguaje Natural (NLP)'
    );
    expect(parseResultLabel('Para corregir')?.status).toBe('pendingReview');
    expect(parseResultLabel('Desaprobado (3,50)')).toMatchObject({ status: 'failed', score: 3.5 });
  });
});

describe('ubp transform terms', () => {
  it('dates taken semesters from coursePeriod and leaves not-started ones null', () => {
    const out = transform(raw, { syncedAt: '2026-11-28T00:00:00.000Z' });
    expect(out.plan.entryPeriod).toBe('01/2026');
    expect(out.years.flatMap((y) => y.semesters.map((s) => [s.semester, s.period]))).toEqual([
      [1, '01/2026'],
      [2, '02/2026'],
      [3, null],
    ]);
  });
});

describe('ubp signRequest', () => {
  it('matches the portal HMAC (CryptoJS.HmacSHA256 hex) bit for bit', async () => {
    const key = 'test-session-key';
    const nonce = '0123456789abcdef0123456789abcdef';
    const headers = await signRequest(
      'post',
      'https://services.ubp.edu.ar/api/x?no-loader=1',
      key,
      {
        now: 1795906434104,
        nonce,
      }
    );
    const expected = createHmac('sha256', key)
      .update(`POST|/api/x?no-loader=1|1795906434104|${nonce}`)
      .digest('hex');
    expect(headers).toEqual({
      'X-Integrity-Nonce': nonce,
      'X-Integrity-Signature': expected,
      'X-Integrity-Timestamp': '1795906434104',
    });
  });
});
