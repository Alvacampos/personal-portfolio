#!/usr/bin/env node
// Fallback: build the snapshot from a DevTools HAR export of the portal (no credentials used).
//
//   npm run ubp:import -- <file.har> [--out <path>]
//
// Record with DevTools → Network → "Preserve log" while opening Plan de estudios, Situación
// académica, the exams of taken subjects and Actividades académicas; then Export HAR.
// Delete the HAR afterwards — it contains session material.

import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { transform } from '../../app/utils/ubp/transform.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const harPath = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--out');
const OUT = resolve(ROOT, outIdx >= 0 ? args[outIdx + 1] : '.ubp-cache/degree-progress.json');

if (!harPath) {
  console.error('usage: npm run ubp:import -- <file.har> [--out <path>]');
  process.exit(1);
}

const har = JSON.parse(readFileSync(resolve(process.cwd(), harPath), 'utf8'));

/** UBP envelope `{ Data, Message }` → Data, for every successful call to `path`. */
function responses(path) {
  return har.log.entries
    .filter((e) => new URL(e.request.url).pathname === path && e.response.status === 200)
    .flatMap((e) => {
      const { text, encoding } = e.response.content ?? {};
      if (!text) return [];
      const json = JSON.parse(
        encoding === 'base64' ? Buffer.from(text, 'base64').toString() : text
      );
      const body = e.request.postData?.text ? JSON.parse(e.request.postData.text) : undefined;
      return [
        { body, data: json && typeof json === 'object' && 'Data' in json ? json.Data : json },
      ];
    });
}
const last = (list) => list.at(-1)?.data;

const subjects = last(responses('/api/career/subjects'));
if (!Array.isArray(subjects)) {
  console.error(
    '✗ HAR has no /api/career/subjects response — open "Plan de estudios" while recording.'
  );
  process.exit(1);
}

// career/exams is called with { id: subject.encryptedId } — map back to the subject code.
const codeById = new Map(subjects.map((s) => [s.encryptedId, s.subjectCode]));
const examsByCode = {};
for (const { body, data } of responses('/api/career/exams')) {
  const code = codeById.get(body?.id);
  if (code) examsByCode[code] = data;
}

const raw = {
  careerInfo: last(responses('/api/career/info')),
  subjects,
  curriculum: last(responses('/api/career/curriculum')),
  examsByCode,
  activities: last(responses('/api/acadactivities/list')),
};
for (const [k, v] of Object.entries({ ...raw, examsByCode: Object.keys(examsByCode).length })) {
  if (!v) console.warn(`!! HAR has no ${k} — that part stays empty`);
}

const data = transform(raw, { syncedAt: new Date().toISOString() });
await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, `${JSON.stringify(data, null, 2)}\n`);
const s = data.summary;
console.info(
  `✓ ${OUT.replace(`${ROOT}/`, '')}: ${s.approved}/${s.total} approved · ${s.regular} regular`
);
