import type { DegreeProgressData } from './degree-progress-schema';

// SYNTHETIC snapshot for dev (Vite stub KV), Playwright, Storybook and unit tests. The plan
// structure (codes, names, semesters) is the public curriculum; every status, grade, score and
// date below is INVENTED — real data only ever lives in KV (§14.1 decision 5). Don't paste a
// real sync output here.

type Subject = DegreeProgressData['years'][number]['semesters'][number]['subjects'][number];

const passed = (code: string, name: string, grade: number, date: string): Subject => ({
  code,
  name,
  duration: 'semestral',
  status: 'approved',
  officialStatus: 'Aprobada',
  finalGrade: { grade, label: 'Aprobado', date },
  evaluations: [],
});

const partial = (
  status: 'approved' | 'pendingReview' | 'pending',
  score: number | null
): Subject['evaluations'][number] => ({
  name: 'Ev. Parcial N° 1',
  kind: 'partial',
  required: true,
  period: '02/2026',
  window: { from: '2026-09-01', to: '2026-12-15' },
  result: {
    status,
    score,
    label:
      status === 'approved'
        ? `Aprobado (${score?.toFixed(2)})`
        : status === 'pendingReview'
          ? 'Para corregir'
          : null,
  },
});

const blocked = (code: string, name: string): Subject => ({
  code,
  name,
  duration: 'semestral',
  status: 'blocked',
  officialStatus: 'No puede cursar',
  finalGrade: null,
  evaluations: [],
});

export const DEGREE_PROGRESS_FIXTURE: DegreeProgressData = {
  _schema: { version: 1 },
  syncedAt: '2026-11-20T09:17:00.000Z',
  plan: {
    name: 'Licenciatura en Inteligencia Artificial',
    planYear: 2025,
    modality: 'A distancia',
    code: 'LIC-EN-IA-2025-D',
    semesters: 3,
    monthsPerSemester: 6,
    entryPeriod: '01/2026',
  },
  summary: {
    total: 19,
    approved: 9,
    regular: 2,
    regularityPending: 1,
    blocked: 7,
    unknown: 0,
    average: 7.9,
    averageWithDeferrals: 7.6,
  },
  years: [
    {
      year: 1,
      semesters: [
        {
          semester: 1,
          period: '01/2026',
          subjects: [
            passed('AED', 'Algoritmos y Estructuras de Datos', 7, '2026-07-20'),
            passed('EIA', 'Ética en Inteligencia Artificial', 9, '2026-07-22'),
            passed('FIA', 'Fundamentos de Inteligencia Artificial', 8, '2026-07-24'),
            passed('MIA', 'Matemáticas para Inteligencia Artificial', 6, '2026-07-27'),
            passed('PIA', 'Programación para Inteligencia Artificial', 9, '2026-07-29'),
            passed('S-DP', 'Seminario de Diseño de Prompts', 8, '2026-07-31'),
          ],
        },
        {
          semester: 2,
          period: '02/2026',
          subjects: [
            {
              code: 'AA',
              name: 'Aprendizaje Automático (Machine Learning)',
              duration: 'semestral',
              status: 'regular',
              officialStatus: 'Regular',
              finalGrade: null,
              evaluations: [partial('approved', 7)],
            },
            {
              ...passed('BD', 'Big Data y Herramienta de Análisis de Datos', 8, '2026-11-10'),
              evaluations: [partial('approved', 9)],
            },
            {
              code: 'PLN',
              name: 'Procesamiento de Lenguaje Natural (NLP)',
              duration: 'semestral',
              status: 'regularityPending',
              officialStatus: 'Regularidad pend.',
              finalGrade: null,
              evaluations: [partial('pendingReview', null)],
            },
            {
              ...passed('S-AD', 'Seminario de Asistentes Digitales con IA', 8, '2026-11-12'),
              evaluations: [partial('approved', 8)],
            },
            {
              code: 'TDVM',
              name: 'Técnicas de Diseño y Validación de Modelos',
              duration: 'semestral',
              status: 'regular',
              officialStatus: 'Regular',
              finalGrade: null,
              evaluations: [partial('approved', 6)],
            },
            {
              ...passed('VC', 'Visión por Computadora', 9, '2026-11-14'),
              evaluations: [partial('approved', 9)],
            },
          ],
        },
      ],
    },
    {
      year: 2,
      semesters: [
        {
          semester: 3,
          period: null,
          subjects: [
            blocked('GPA', 'Gestión de Proyectos Ágiles'),
            blocked('IAN', 'Inteligencia Artificial en Negocios'),
            blocked('PTD', 'Proyectos de Transformación Digital con IA'),
            blocked('PTI', 'Proyecto Tecnológico Integrador'),
            blocked('RNDL', 'Redes Neuronales y Deep Learning'),
            blocked('S-AT', 'Seminario de Actualización y Tendencias en IA'),
            blocked('SD', 'Sistemas de Decisiones Basados en IA'),
          ],
        },
      ],
    },
  ],
};
