# Degree section — investigation (UBP API)

Status: **live on render (2026-11-29, branch `feat/degree-live`) — see §17.** §15 describes the
first (cron) release it replaces; §16 holds pinned UI/UX improvements. Started 2026-11-28

Decisions so far:

- **Show per-subject grades** (decided 2026-11-28).
- **Auth via a credential handshake** (id + password → session), not pasted tokens — ADFS
  tokens expire after 1 h and aren't reliable for a repeatable sync. See §3.1.

Goal: a page that showcases the B.S. in Artificial Intelligence (Universidad Blas Pascal) in depth —
full curriculum, approved vs pending subjects, grades, current year, and in-progress finals/classes —
sourced from the UBP student portal API instead of hand-maintained JSON.

> Never commit tokens, session keys, or UBP credentials to this repo (including this file).

---

## 1. What already exists in the portfolio

- `public/data/education.json` → `degree` entry (title, dates `2024-03 → 2027-09`, summary,
  description, skills). Validated by `app/data/education-schema.ts`.
- `/education/degree` is already a route (`app/routes/education.$slug/`, `SLUG_MAP.degree`).
  It renders a single card: title, dates, institution, description, skill chips, in-progress badge.

**Implication:** the "degree in depth" section is most naturally an extension of
`/education/degree` (curriculum + progress below the existing card), not a brand-new top-level
route. A separate `/degree` route would duplicate the existing page. (Decision pending — §6.)

## 2. The UBP portal

- Frontend: `https://miubp3.ubp.edu.ar/main` — Angular app (`main.<hash>.js`, ~15 MB, plus ~61
  lazy chunks listed in `runtime.<hash>.js`).
- API base: `https://services.ubp.edu.ar/` (from the bundle's env module).
- Env constants (public, from the bundle):
  - `appId: "miUBP"`, `tenant: "adfs"`, `instance: "https://fs.ubp.edu.ar/"`
  - `clientId: "45ccd0c0-2a68-4a78-9082-573c2621242f"` (ADFS client / JWT `aud`)
- CORS: `Access-Control-Allow-Origin: https://miubp3.ubp.edu.ar`, credentials allowed. Irrelevant
  for a server-side/script caller, but means a browser on our domain can't call it directly.

## 3. Authentication — how it actually works

There are **two login paths** in the bundle. Both end at the same `PUT /api/auth/complete`,
which returns the `authUser` holding the `sessionKey` that signs every later request.

### 3.1 Native credential login (the one we use) — found in lazy chunk 52 (`app-login`)

The mobile app / `/auth/login` screen posts credentials straight to the UBP API — no ADFS
redirect, no browser. This is what `scripts/ubp/client.mjs` implements.

```text
POST /api/login/auth-login                      (unsigned, no bearer)
  body: { user, password }                       ← same values as the login form
  resp: { isSuccess, flowId, baseUrl, isExpiredPwd, message }
        isExpiredPwd → portal redirects to /auth/renovar-clave-inicial/{flowId}

PUT  /api/auth/complete?no-loader=1             (unsigned, no bearer)
  body: { UPN: user, flowId, authenticated: true, browser: <user agent> }
  resp: authUser → { sessionId, sessionKey, UPN, roles, theme, baseUrl, tokenId?, ... }
```

(The ADFS/web path calls the same `complete` with `{ tokenId: <adfs jwt>, UPN, browser }`.)

Other `/api/login` methods in the same service: `/info`, `/countries`, `/document-types`,
`/user-info`, `/password-info` (POST), `/password` (PUT — password change, never call).

Expected `authUser` fields above are inferred from how the portal uses the object
(`sessionKey`, `sessionId`, `roles`, `theme`, `baseUrl`, `UPN`, `tokenId`). **Confirm with the
first real probe run (§8) and write the actual shape here.**

### 3.2 ADFS web login (the portal's default)

Not an id/password POST to `/api/auth/session`. It's a two-layer scheme:

### Layer 1 — ADFS OAuth (Microsoft AD FS, via `adal-angular`)

- Discovery: `https://fs.ubp.edu.ar/adfs/.well-known/openid-configuration`
- Token endpoint: `https://fs.ubp.edu.ar/adfs/oauth2/token/`
- Advertised grants include `authorization_code`, `refresh_token`, `implicit`, **`password`**,
  **`device_code`**. Whether `password` (ROPC) is enabled _for the miUBP client_ is untested.
- The access token is an RS256 JWT, **1 hour lifetime** (`exp = iat + 3600`). Claims include
  `upn`, `unique_name`, `sid` — personal; don't log them.
- Sent as `Authorization: Bearer <jwt>`.

### Layer 2 — miUBP session + HMAC request signing (the blocker)

From the `buildHeaders(url, method)` function in the bundle:

```js
headers.authorization = 'Bearer ' + adfsToken;
const sessionKey = authUser?.sessionKey;
if (sessionKey) {
  const ts = Date.now().toString();
  const nonce = CryptoJS.lib.WordArray.random(16).toString(); // 32 hex chars
  const sig = CryptoJS.HmacSHA256(
    `${METHOD}|${url.pathname + url.search}|${ts}|${nonce}`,
    sessionKey
  ).toString();
  headers['X-Integrity-Nonce'] = nonce;
  headers['X-Integrity-Signature'] = sig; // hex
  headers['X-Integrity-Timestamp'] = ts; // ms epoch
}
```

- `authUser` comes from `PUT /api/auth/complete?no-loader=1` after the ADFS redirect, and is
  cached in `localStorage["user"]` **AES-encrypted with the passphrase `"miUBP"`** (CryptoJS
  passphrase mode → OpenSSL `Salted__` format). So the `sessionKey` can be recovered from a
  logged-in browser by decrypting that value.
- Other auth endpoints (all under `/api/auth`, all `?no-loader=1`):
  `PUT /complete`, `PUT /connect`, `POST /session` (method name `valid` — session check),
  `POST /init-action`, `POST /refresh`, `DELETE /signout`.

### What we observed with the bearer token alone (2026-11-28)

| Request                                                            | Result                                     |
| ------------------------------------------------------------------ | ------------------------------------------ |
| `GET /api/career/subjects`                                         | `405` — only POST supported                |
| `GET /api/acadactivities/list`                                     | `405` — only POST supported                |
| `POST /api/career/subjects` `{}`                                   | `400` `"La solicitud no ha sido recibida"` |
| `POST /api/acadactivities/list` `{}`                               | `400` same                                 |
| `POST /api/career/careers?no-loader=1` `{}` / `{"roleCode":"ALU"}` | `400` same                                 |

Every call — even `careers`, which needs no specific ids — returns the same generic error, so the
missing `X-Integrity-*` signature (i.e. no `sessionKey`) is the most likely cause, not the body.
The request client is standard `ngx-resource`: plain JSON body, no extra wrapping/encryption.

With a pasted ADFS token we never got a `sessionKey` (we didn't call `complete`/`connect`
because they open a portal session). The credential handshake in §3.1 replaces that path.

## 4. Data endpoints (all `POST`, JSON body, signed)

Service prefixes and methods extracted from the bundle:

**`/api/career`**

| Path            | Method name    | Body (from call sites)                                      |
| --------------- | -------------- | ----------------------------------------------------------- |
| `/careers`      | `careers`      | `{ roleCode, includeAdmission, id }` (`?no-loader=1`)       |
| `/subjects`     | `subjects`     | `{ id: career.id }` → array of subjects (curriculum screen) |
| `/requirements` | `requirements` | ? (correlatives / prerequisites)                            |
| `/equivalences` | `equivalences` | ?                                                           |

The curriculum screen (chunk 43) calls `subjects({ id: career.id })` where `career` comes from
`careers(...)`, and treats the result as an array with a `status` / `statusText` per subject,
grouped by `semesterLabel`. Other screens call `subjects({ careerId })` on _different_ services
(enrollment, exams) — don't confuse them.

**`/api/acadactivities`**

| Path             | Method name     | Body         |
| ---------------- | --------------- | ------------ |
| `/list`          | `list`          | `{ id }` (?) |
| `/grading-scale` | `gradingScale`  | ?            |
| `/repository`    | `getRepository` | ?            |

Exact response shapes are unknown until one signed call succeeds — capture a real response and
write the Zod schema from it, not from guesses.

## 5. Recommended architecture

**Do not call UBP from the Cloudflare Worker at request time.** Instead: a local sync script
that snapshots the data into the repo.

```text
scripts/ubp/sync.mjs   (run manually, e.g. after each exam period) — not written yet
  1. POST /api/login/auth-login {user, password} → flowId      (creds from .env.ubp)
  2. PUT  /api/auth/complete {UPN, flowId, ...} → sessionKey
  3. signed POST /api/career/careers → career id
  4. signed POST /api/career/subjects, /api/acadactivities/list
  5. map → strip personal fields → write public/data/degree-progress.json
→ commit → deploy (existing pipeline)
```

Why not live:

- **Credentials in prod.** University SSO credentials as a Worker secret is a much bigger blast
  radius than the site's other secrets (Resend key). The same account likely covers email/Office.
- **Session model is interactive.** 1 h tokens + a portal session + HMAC signing — brittle to
  automate on a server, and may trip ADFS lockout / MFA policies.
- **Availability + latency.** The portal being down would break a CV page; the current site has
  no external runtime dependencies on content routes.
- **Change frequency.** Grades change a few times a year. A snapshot (with a "last synced" date
  on the page) is honest and cheap.
- Fits the existing pattern: content is static JSON in `public/data/`, Zod-validated at boot.

Output shape sketch (finalize after seeing real data):

```jsonc
{
  "_schema": { "version": 1 },
  "syncedAt": "2026-11-28",
  "plan": { "name": "…", "currentYear": 2, "totalSubjects": 0, "approved": 0 },
  "subjects": [
    { "code": "…", "name": "…", "year": 1, "semester": 1,
      "status": "approved" | "regular" | "in-progress" | "pending",
      "grade": 0, "date": "YYYY-MM" }
  ],
  "current": [ /* this year's classes + upcoming finals from acadactivities */ ]
}
```

Grades are shown (decided). The sync step must still whitelist fields — copy only subject
name/code/year/semester/status/grade/date into the snapshot, never the raw response (it can carry
student id, document numbers, session ids, emails).

## 6. Open decisions

1. **Where it lives:** extend `/education/degree` (recommended) vs new `/degree` route + NavBar entry.
2. ~~Privacy~~ — **decided: show per-subject grades.**
3. ~~Auth for the sync script~~ — **decided: native credential handshake (§3.1).** ADFS
   `password`/`device_code` grants stay as a fallback if `/api/login/auth-login` is ever removed.
4. Spanish/English: subject names come in Spanish from UBP; add `name_en` overrides in a small
   mapping file or leave Spanish everywhere (proper nouns of the plan).
5. Failed/absent exam attempts: show only the final approval grade, or the attempt history?

## 7. Local tooling (added 2026-11-28)

| File                     | Purpose                                                                      |
| ------------------------ | ---------------------------------------------------------------------------- |
| `.env.ubp.example`       | Committed template: `UBP_USER`, `UBP_PASSWORD`.                              |
| `.env.ubp`               | **Gitignored.** Real credentials. `chmod 600`.                               |
| `scripts/ubp/client.mjs` | API client: login handshake + HMAC signing "interceptor" on every request.   |
| `scripts/ubp/probe.mjs`  | Investigation run: handshake → careers → subjects → acadactivities → signout |
| `.ubp-cache/`            | **Gitignored.** Raw JSON of every response (personal data).                  |
| `npm run ubp:probe`      | Runs the probe.                                                              |

Why `.env.ubp` and not `.env`: Wrangler 4 loads `.env` into the **local Worker env** when no
`.dev.vars` exists, and Vite also reads `.env`. A dedicated file keeps the university
credentials out of both. Nothing in `app/` or `workers/` may import `scripts/ubp/`.

Probe behaviour:

- stdout prints only the **shape** of each response (keys + types). Values of `sessionKey`,
  `tokenId`, `sessionId`, `flowId`, `password` are replaced with `<secret>` even in the shape.
- Full responses go to `.ubp-cache/NN-<step>.json` for schema work.
- Each data call is wrapped so a wrong body guess logs a warning and the run continues —
  one run tells us which body variants each endpoint accepts.
- Always calls `DELETE /api/auth/signout` at the end, so no session is left open.
- Calls exactly one write-ish endpoint: `PUT /api/auth/complete` (opens the session, same as
  logging into the portal). Never calls `/api/login/password` or `/api/auth/connect`.

Risks to keep in mind:

- Repeated failed logins may lock the institutional account (shared with email/Office) —
  if the probe reports `login: rejected`, check `UBP_USER` format before retrying.
- `UBP_USER` format is unconfirmed: the form field is labelled "usuario" and its value is sent
  as `UPN`, so it's probably the institutional username or `name@ubp.edu.ar`.
- The signature includes a ms timestamp; a badly skewed system clock will be rejected.

## 8. Next steps

1. Fill `.env.ubp`, run `npm run ubp:probe`.
2. Record here: actual `auth-login` + `complete` response shapes, which `careers` /
   `subjects` / `acadactivities` bodies worked, and the status vocabulary (`statusText` values).
3. Write `app/data/degree-progress-schema.ts` (Zod) from the captured responses.
4. Write `scripts/ubp/sync.mjs` → field-whitelisted `public/data/degree-progress.json` +
   `syncedAt`.
5. Build the UI on `/education/degree` (curriculum grid by year/semester with grades, progress
   bar, current year, upcoming finals), tests, stories, i18n keys, visual baselines.

## 9. Probe log

### Run 1 — 2026-11-28

- `POST /api/login/auth-login` → `400 "La solicitud no ha sido recibida"`, before credentials
  were even evaluated.
- **Root cause: missing app headers.** The portal's global `HttpInterceptor` adds these to
  _every_ request (on top of `buildHeaders`' bearer + integrity headers):

  ```text
  applicationId: miUBP
  technologyId: ANGULAR
  locale: es-AR
  Accept-Language: es-AR,es
  ```

  Verified with an unauthenticated `POST /api/auth/session`: without them → the generic 400;
  with them → a real answer ("No se encontró una sesión activa a su nombre…"). This is also
  why every call in §3 failed with the pasted token — signing may not have been the (only)
  blocker. `scripts/ubp/client.mjs` now sends them.

### Run 2 — 2026-11-28

- `POST /api/login/auth-login` → `200`, envelope confirmed:

  ```text
  Data: { isSuccess: boolean, isExpiredPwd: boolean, flowId: string, message: string, baseUrl: string }
  Message: null
  ```

- Result: `isSuccess: false`, message **"El usuario y/o contraseña informados no son válidos"**.
- `UBP_USER` was the full UPN (`<user>@ubp.edu.ar`). Values parsed cleanly (no
  quotes / edge whitespace). The ADFS token's `unique_name` is `INTRANET\<user>`, so the form
  most likely expects the **bare username** (no `@ubp.edu.ar`). Not retried yet — each failure
  counts toward the institutional account's lockout threshold (2 attempts used so far, only
  1 with real credentials checked).

### Run 3 — 2026-11-28

- Same request with the **bare username** (UPN minus `@ubp.edu.ar`, passed as an env override;
  `.env.ubp` untouched) → `200`, `isSuccess: false`, same "usuario y/o contraseña … no son
  válidos".
- Both username forms rejected ⇒ either the password in `.env.ubp` is wrong, or
  `/api/login/auth-login` only authenticates a different user population (it's the mobile-app /
  local-account path; regular students may only exist in ADFS). **Stopped: 2 real credential
  checks failed; no further attempts without the user confirming the password.**
- Data endpoints (`careers`, `subjects`, `acadactivities`) **not reached** — their request
  bodies in §4 are still code-derived and unverified.

### Browser-session mode (added after run 3)

The user's logged-in portal localStorage (`https://miubp3.ubp.edu.ar`) contains:

| Key                                                         | Meaning                                                                     |
| ----------------------------------------------------------- | --------------------------------------------------------------------------- |
| `adal.access.token.key45ccd0c0-2a68-4a78-9082-573c2621242f` | ADFS access token (bearer), ~1 h                                            |
| `adal.expiration.key45ccd0c0-…`                             | its expiry (epoch seconds)                                                  |
| `adal.idtoken`                                              | ADFS id token                                                               |
| `ngx-webstorage\|user`                                      | `authUser`, CryptoJS AES with passphrase `miUBP` (`U2FsdGVk…` = `Salted__`) |

`scripts/ubp/client.mjs` → `decryptPortalUser()` reproduces CryptoJS passphrase decryption
(EVP_BytesToKey/MD5 → AES-256-CBC; verified against `openssl enc -md md5`).
`useBrowserSession({ token, authUser })` sets bearer + `sessionKey` without calling login.
The probe enters this mode when `UBP_BROWSER_USER` is set in `.env.ubp`, writes the decrypted
authUser to `.ubp-cache/00-auth-user.json`, and **skips signout** (it would log the browser out).
Investigation-only: it lasts one portal session, so it can't back a recurring sync.

### Run 4 — browser session (2026-11-28)

- `ngx-webstorage|user` is ~750 KB (embedded avatar) — DevTools "copy value" truncates at 4096
  chars; export it with a console download (`Blob` + `a.download`) instead. The probe reads it from
  `UBP_BROWSER_USER_FILE` (`.ubp-cache/browser-user.txt`).
- Decryption works. Confirmed `authUser` shape (values not recorded): `applicationId`,
  `technologyId`, `sessionId`, `sessionKey`, `tokenId` (= the ADFS access token), `UPN`,
  `encryptedId`, `userId`, `sessionUserId`, `idCard`, `fileNumber`, `firstname`, `lastname`,
  `fullname`, `nickname`, `avatar`, `locale`, `theme`, `accessLevel`, `browser`, `ip`, `roles`,
  `haveCareersMessages`, `baseUrl`, `logoutUrl`, `flowId`, `enabledBanner`, `authenticated`.
- Signed requests with bearer + `sessionKey` + session's own `browser` UA (client now reuses it)
  - same public IP → still `401/403 "No se encontró una sesión activa a su nombre"`.
- `sessionId` is never sent as a header, and the portal sends all calls with
  `withCredentials: true` → the server session is most likely keyed by a **cookie** on
  `services.ubp.edu.ar` that lives in the browser cookie jar, not localStorage.
- Next: capture a HAR (DevTools → Network → Preserve log) of the curriculum and current-activities
  screens. It gives the exact request headers/cookies **and** the real response bodies for the
  schema, without further auth experiments.

### Run 5 — HAR capture (2026-11-28) ✅ request format verified

HAR of the portal (`.ubp-cache/ubp.har`, gitignored) shows the real browser requests:

- **Headers actually sent:** `X-Integrity-{Nonce,Signature,Timestamp}`, `applicationId: miUBP`,
  `technologyId: ANGULAR`, `locale`, `Accept-Language`, `Origin`, `Referer`, `User-Agent`.
  **No `Authorization` header and no cookies.** The client now stops sending the bearer once a
  `sessionKey` exists.
- **Signing verified:** every signed request in the HAR re-computes byte-for-byte with
  `HMAC-SHA256("METHOD|path+query|ts|nonce", sessionKey)` using the exported `sessionKey`.
- So run 4's "no active session" was a dead session, not bad signing. Most likely cause: the
  first run 4 attempt used a generic User-Agent and the server closed the session as hijacked
  ("…el sistema cerró la sesión anterior"). The client now reuses `authUser.browser` as UA from
  the first request. **Retry with a freshly exported session.**

Flow on the "Plan de estudios" screen:

```text
POST /api/career/info      { id: <encrypted career id> }
POST /api/career/subjects  { id: <encrypted career id> }
```

`career/info` → `{ id, careerId, careerName, careerShortName, careerCode, careerOrder,
careerStyle, semesterLabel, style, roles, selected, pinned, actions[] }`.
Our plan: `LICENCIATURA EN INTELIGENCIA ARTIFICIAL - 2025 (A distancia)`, code
`LIC-EN-IA-2025-D`, `semesterLabel: "Semestre"`. Actions include `PlanEst` (Plan de estudios),
`SitAcd` (Situación académica modal), `Correl` (Mapa de correlatividades).

`career/subjects` → array of 19 rows:

```text
{ id, careerId, careerName, subjectCode, subjectName, semester ("1".."3"), specialty,
  status, statusText, coursePeriod ("202601"), courseDivision, duration ("Semestral"),
  enableRequirements, enableExams, enableCourse, enableEquivalence,
  showRequirements, showExams, showCourse, showEquivalence, action, courseId, rowNumber,
  encryptedId }
```

Status vocabulary seen: `A` Aprobada · `R` Regular · `RP` Regularidad pend. ·
`NPC` No puede cursar. **No grades in this endpoint.**

Grades live elsewhere (from the bundle's `/api/career` service + templates):

| Endpoint                      | Body                          | Gives                                                                                                                                                                                                                                         |
| ----------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/career/curriculum` | `{ id: career.id }`           | `averageWithDeferrals`, `averageWithoutDeferrals`, `approvedSubjectsQty`, `subjectsQty`, `mandatorySubjectsQty`, `progress`, `condition`, `entryPeriod`, `lastExam`, `firstCompletedCourse`, `lastCompletedCourse`, … ("Situación académica") |
| `POST /api/career/exams`      | `{ id: subject.encryptedId }` | exam rows: `date`, `grade`, `gradeText`, `gradeStyle`, `approved`, `book`, `record`, …                                                                                                                                                        |
| `POST /api/career/history`    | `{ id: career.id }`           | `{ subjects[], courses[{ year, subjectCode, subjectName, coursePeriod, courseDivision, … }] }`                                                                                                                                                |

The probe now walks: careers → subjects → curriculum → history → exams (for A/R/RP subjects).
Still unknown: the request body for `career/careers` (HAR didn't include it — the portal got the
career id from its route). If `careers {}` fails, take the career id from `career/info`'s
response flow or from the subjects page URL.

## 10. Adversarial review — investigation (2026-11-28)

Question being stress-tested: _"Can we make the API requests we need at any time, and do we
have everything to build the section?"_ **Answer: no — not yet.** Findings, most severe first.

### 10.1 Blockers

1. **No working unattended auth path.** Credential login (§3.1) rejected both username forms
   (run 2–3); the borrowed browser session (run 4) is killable — and we probably killed it. A
   sync that depends on either is not reliable today. The only path proven end-to-end is the
   **HAR capture** (run 5).
   → **Recommendation: make HAR import the sync mechanism.** `npm run ubp:import <file.har>`
   parses the captured responses into `public/data/degree-progress.json`. No credentials, no
   lockout risk, no session side-effects, and grades change only a few times a semester. Keep
   the credential handshake as an optional upgrade if the login path is ever confirmed.
2. **`acadactivities/list` shape unknown.** The "Actividades académicas" screen (screenshot:
   `/main/lms/actividades` → `session`, `list`) was not in the captured HAR. Body and response are
   unverified; the section in §11.3 is designed from the rendered UI only.
3. **Final grades / averages unverified.** `career/exams` and `career/curriculum` are inferred
   from the bundle (field names from templates). Not one live response yet.

### 10.2 Correctness risks

4. **Partial ≠ final grade.** The activities screen shows "Ev. Parcial N° 1 — Aprobado (<score>)".
   That is the **evaluation that unlocks the final**, not the subject grade. Rendering it as
   "the grade" for a `Regular` subject would misstate the record. Schema keeps them separate:
   `evaluations[]` (partials) vs `finalGrade` (from `career/exams`, once captured).
5. **Results are not always numeric.** One evaluation reads "Aprobado (3° inte…)" (attempt
   number, no score). Model result as `{ status, score: number | null, label: string }`.
6. **`coursePeriod` is unreliable for untaken subjects.** All 7 `NPC` rows report `202602`
   (same as current semester) — it's a placeholder, not a schedule. Year/semester grouping must
   come from the plan's `semester` field (1–3), never from `coursePeriod`.
7. **Ingreso-course noise.** The activities list mixes in `CURSO DE INGRESO 2022 (D)` items
   (COMP-INI, ESTR-VU, TALL-DISC). Filter to the current plan's subject codes.
8. **`career/careers` body unknown.** Probe falls back to the encrypted career id from the HAR.
   The encrypted ids look server-encrypted (not session-bound) but that's unproven.
9. **Dates disagree.** `education.json` has the degree as `2024-03 → 2027-09`; the plan is the
   2025 version and periods are `202601/202602` (2026). Reconcile before showing dates.

### 10.3 Process / hygiene

10. **Doc drift.** §5 sketches a credential-based `sync.mjs` and §6.3 says "decided: native
    credential handshake" — both superseded by 10.1(1) if HAR import is adopted.
11. **Secrets at rest.** `.ubp-cache/` holds the HAR (signed headers), the decrypted
    `authUser` (incl. `sessionKey`, document number) and the exported blob. Gitignored, `0600`,
    but should be **deleted after each import**. `.env.ubp` still holds the real password.
12. **We may have logged the user out** of the portal during run 4 (session closed after the
    UA-mismatch request). Any future live attempt must use `authUser.browser` from request one.

### 10.4 What's needed to close it

One HAR (Network → Fetch/XHR → Preserve log → Export with content) covering, in one session:

- [ ] Plan de estudios (have it — re-capture is fine).
- [ ] "Situación académica" modal (info action on the career header) → `career/curriculum`.
- [ ] Exams action on **one Aprobada and one Regular** subject → `career/exams`.
- [ ] Actividades académicas page → `acadactivities/list` (+ anything it calls per subject).

## 11. Frontend design — degree progress section

Goal: open the page and **know where the degree stands in two seconds** (owner first; later,
visitors). ~~Lives on `/education/degree`~~ → **own route `/degree` (decided, §14.1).**

### 11.1 Data model (`public/data/degree-progress.json`, Zod-validated at boot)

The degree is a **18-month completion program = 3 semesters (6 months each)**. Grouping is
derived from the plan's `semester` field: `year = ceil(semester / 2)`, so **Year 1 = S1 + S2**,
**Year 2 = S3**.

```jsonc
{
  "_schema": { "version": 1 },
  "syncedAt": "2026-11-28",
  "plan": {
    "name": "Licenciatura en Inteligencia Artificial",
    "code": "LIC-EN-IA-2025-D",
    "modality": "A distancia",
    "semesters": 3,
    "monthsPerSemester": 6,
  },
  "summary": {
    "total": 19,
    "approved": 6,
    "regular": 4,
    "regularityPending": 1,
    "blocked": 7, // illustrative counts
    "average": null,
  }, // average ← career/curriculum (pending)
  "years": [
    {
      "year": 1,
      "semesters": [
        {
          "semester": 1,
          "subjects": [
            {
              "code": "AED",
              "name": "Algoritmos y Estructuras de Datos",
              "duration": "semestral",
              "status": "approved",
              "finalGrade": null, // ← career/exams (pending)
              "evaluations": [],
            },
          ],
        },
        {
          "semester": 2,
          "subjects": [
            {
              "code": "AA",
              "name": "Aprendizaje Automático (Machine Learning)",
              "duration": "semestral",
              "status": "regular",
              "finalGrade": null,
              "evaluations": [
                {
                  "name": "Ev. Parcial N° 1",
                  "kind": "partial",
                  "result": { "status": "approved", "score": 9.5, "label": "Aprobado (9.50)" },
                },
              ],
            },
          ],
        },
      ],
    },
    { "year": 2, "semesters": [{ "semester": 3, "subjects": [/* 7 × blocked */] }] },
  ],
}
```

Status mapping (portal → site):

| Portal (`status`/`statusText`) | Site key            | EN                          | ES                        | Icon      |
| ------------------------------ | ------------------- | --------------------------- | ------------------------- | --------- |
| `A` Aprobada                   | `approved`          | Passed                      | Aprobada                  | ✓ filled  |
| `R` Regular                    | `regular`           | Final pending               | Regular — final pendiente | ◐ half    |
| `RP` Regularidad pend.         | `regularityPending` | Coursework in review        | Regularidad pendiente     | ◔ quarter |
| `NPC` No puede cursar          | `blocked`           | Not started · prerequisites | Pendiente · correlativas  | ○ outline |

Subject names stay in Spanish (proper nouns of the plan); statuses and chrome are localized via
`react-intl` keys.

### 11.2 "Plan de estudios" — progress header + tree

> Mocks in §11 use **illustrative** codes, counts and scores, not real data (§14.1 #5).

**Header (the two-second answer):**

```text
Plan de estudios · LIC-EN-IA-2025 (a distancia)                     synced 28 Nov 2026
████████████████▓▓▓▓▓▓▓▓▓▓░░░░░░░░░░░░░░   6/19 passed · 6 in progress · 7 to go
■■■■■■ ◐◐◐◐◔◔ ○○○○○○○                      ← one cell per subject, GitHub-style
Next up: 4 finals (XA · XB · XC · XD) · 2 regularities in review (XE · XF)
```

- Stacked progress bar by status (not just "% approved").
- Cell strip reuses the `TenureHeatmap` visual language (square cells, same radius/gap), one
  cell per subject, grouped by semester with a gap. Hover/focus → subject name + status.
- "Next up" line is computed, not authored: `regular` → "final pending", `regularityPending`.

**Tree (GitHub file-tree style), years → semesters → subjects:**

```text
▾ Año 1                                             6/12
  ├─ ▾ Semestre 1  · 6 meses                        6/6  ✓
  │    ├─ ✓ XA1   Materia A                              Semestral  Aprobada
  │    └─ ✓ XA2   Materia B                              Semestral  Aprobada
  └─ ▾ Semestre 2  · 6 meses                        0/6
       ├─ ◐ XB1   Materia C                              Semestral  Regular · final pendiente
       │    └─ ✓ Ev. Parcial N° 1   9.50
       └─ ◔ XB2   Materia D                              Semestral  Regularidad pendiente
            └─ ⏳ Ev. Parcial N° 1   para corregir
▸ Año 2                                             0/7  · se habilitan al cerrar Año 1
```

- Built with nested `<ul role="tree">` / `role="treeitem"` + `aria-expanded`; connectors drawn
  with CSS borders (not box-drawing glyphs) so they align in any font and at any zoom.
- Codes + counts in Monaspace (already preloaded on `/education/:slug`); names in Roboto.
- Default expansion: the current year open; fully-approved semesters collapsed to one line with
  ✓; future year collapsed.
- Columns (name · duration · situación) collapse to two lines below `$bp-md`.

### 11.3 "Actividades académicas" — what unlocks each final

Not a separate list: evaluations hang **under their subject in the tree** (as in the mock
above), because their only job is "does this unlock the final?". A compact standalone view for
the current semester sits above the tree:

```text
Actividades académicas · 2º semestre 2026
XB1   Ev. Parcial N° 1  ✓  9.50   →  final pendiente
XB2   Ev. Parcial N° 1  ⏳ para corregir → regularidad pendiente
XB3   Ev. Parcial N° 1  ✓  6.00   →  aprobada
```

Ingreso-course activities are excluded. Exact fields depend on `acadactivities/list` (§10.1).

### 11.4 Implementation notes

- Components: `DegreeProgress` (header + strip), `DegreeTree` (tree + evaluations). CSS via
  postcss-import into `education.$slug/style.css` (Pattern A, §6 of AGENTS.md).
- Loader reads the JSON once per worker boot (like `EDUCATION`); only the `degree` slug renders
  it. Add `syncedAt` to the page so staleness is visible.
- Tests: Zod schema test, component tests per status, Storybook stories (all-approved,
  mid-degree, empty), E2E for expand/collapse + keyboard, visual baseline for `/education/degree`.

## 12. Adversarial review — look & feel (2026-11-28)

Key goal: **owner sees status instantly; visitors understand it without UBP jargon.**

1. **Tree alone fails the two-second test.** 19 leaves + evaluations is a scroll. → The header
   (stacked bar + cell strip + "Next up") carries the answer; the tree is detail. ✅ in §11.2.
2. **Jargon.** "Regular", "Regularidad pend.", "No puede cursar" mean nothing outside Argentine
   universities, and "No puede cursar" reads as a failure on a public CV. → Plain-language
   labels with the official term as secondary text (EN: "Final pending", "Coursework in review",
   "Not started · prerequisites"). ✅ in the mapping table.
3. **Color-only status** fails colorblind users and dark mode. → Every status has a distinct
   icon shape + text; colors from existing tokens, checked in both themes.
4. **Partial grades look like final grades.** Showing a partial score next to a subject code invites the wrong
   reading. → Grades appear only on the evaluation row, prefixed by its name; the subject row
   shows `finalGrade` only once it exists.
5. **Box-drawing trees break** on proportional fonts, zoom and RTL wrapping. → CSS-border
   connectors; glyphs only in this doc.
6. **Mobile (360 px):** three columns + indentation overflow. → Indent capped at 2 levels on
   small screens, duration hidden (all "Semestral" today — low information), status as icon +
   short label.
7. **Low-information column.** Duration is "Semestral" for all 19 subjects. → Show it once at
   the semester level ("6 meses") instead of per row; keep per-row only if a non-semestral
   subject ever appears.
8. **Year 2 is all-blocked noise.** → Collapsed by default with a one-line reason; we don't
   have prerequisite data (`career/prerequisites` not captured), so don't claim specific
   correlativas.
9. **Duplication with the existing card.** The current card repeats dates/description; the
   new section must not restate them. → Card stays as the "about", section is the "status".
10. **Staleness is invisible** in a snapshot model. → Show "synced <date>"; if older than ~60
    days, a subtle "may be out of date" note.
11. **Consistency.** Cell strip must match `TenureHeatmap` tokens (cell size, gap, radius, focus
    ring) so the site reads as one system.

Open questions for the owner:

- Show partial grades to visitors, or status only? Default: shown, since grades were approved
  for display.
- Keep subject names in Spanish in the EN locale? Default: yes.

## 13. Run 6 — live sync solved (2026-11-28) ✅

Supersedes §3.1 (native login), §5 (HAR-import recommendation), §7 (tooling) and the §10.1
blockers.

### 13.1 What was actually wrong

1. **Wrong login path.** `/api/login/auth-login` is the native (non-federated) login. Our
   account is federated, so it always answered "rejected". The portal's real path is ADFS.
   The OAuth `password` grant is closed for the miUBP client (`MSIS9602`
   invalid_resource with `resource`, `MSIS9622` invalid_client without). Both are rejected
   before the credentials are checked, so they don't count toward lockout.
2. **The ADFS forms page is scriptable.** `GET /adfs/oauth2/authorize?response_type=id_token…`
   returns `#loginForm`. `POST { UserName, Password, AuthMethod: FormsAuthentication }` then
   302s with cookies to `redirect_uri#id_token=…`. No MFA on this account.
3. **The missing layer was a cookie.** API responses set **`miUBP`** (HttpOnly, 24 chars: an
   IIS/ASP.NET session id). The server keys its session state on it, and the X-Integrity
   HMAC only authenticates on top. The portal sends it via `withCredentials: true`. **Chrome
   strips cookies from HAR exports**, which is why runs 4–5 showed "no cookies" and every
   replay hit "No se encontró una sesión activa". This also explains the dead browser
   session in run 4: it wasn't UA-killed, it simply never carried the cookie.

Working sequence (all verified live, from Node and from `wrangler dev`'s workerd runtime):

```text
ADFS forms login                           → id_token
PUT  /api/auth/complete?no-loader=1         { tokenId, UPN, browser } (Bearer id_token)
                                            → authUser.sessionKey + Set-Cookie miUBP
POST /api/career/careers?no-loader=1  {}    → [ { id, careerName, careerCode, … } ]
POST /api/career/info | subjects | curriculum   { id }      (signed + cookie)
POST /api/career/exams                          { id: subject.encryptedId }
POST /api/acadactivities/list                   (no body)
DELETE /api/auth/signout?no-loader=1
```

Ids are encrypted **per session**, so a HAR's ids are useless in a new session. Always
resolve them through `careers` in the same session.

### 13.2 Verified response shapes

- `curriculum`: `averageWithoutDeferrals`, `averageWithDeferrals`, `progress` (the portal's own
  %), `approvedSubjectsQty` (which excludes the seminars that `subjects` marks `A`; we count
  from `subjects`, so the two figures differ), `condition`, `entryPeriod`,
  `enrollmentsActivities[]`.
- `exams`: `[{ date, grade: "<n.nn>", gradeText: "Aprobado", gradeStyle, approved, book,
record, program, resolution }]`. `book`/`record` are **not** copied to the output.
- `acadactivities/list`: `[{ code: "EVAL", subgroups: [{ title: "AA - (02/2026 A) - …",
resources: [{ name: "Ev. Parcial N° 1", startDate, endDate, detail: [{ description,
style }] }] }] }]`. The result is the `detail` entry that carries a `style`, e.g.
  "Aprobado (<score>)" or "Para corregir". Subgroups outside the plan (`COMP-INI`, `ESTR-VU`,
  `TALL-DISC`) are dropped.

### 13.3 Architecture (replaces §5)

```text
Cron Trigger "17 */6 * * *" ─► runDegreeSync(env)          app/utils/ubp/sync.ts
                                 ├─ adfsLogin               app/utils/ubp/adfs.ts
                                 ├─ createUbpClient         app/utils/ubp/client.ts (WebCrypto HMAC, cookie jar)
                                 ├─ transform (whitelist)   app/utils/ubp/transform.ts
                                 └─ KV put ubp:degree-progress:v1   (RATELIMIT_KV namespace)
Visitor GET /education/degree ─► readDegreeProgress(kv)    (never logs in on a request)
```

- **Secrets:** `UBP_USER` (full UPN) and `UBP_PASSWORD` as Worker secrets. The cron is a no-op
  until both are set.
- **Lockout guard:** if ADFS rejects the credentials (`AdfsError.kind === 'credentials'`), it
  writes `ubp:auth-blocked` (24 h TTL) and the cron stops trying. Four logins a day max.
- **Failure mode:** any other error keeps the previous KV snapshot and logs to Workers
  observability.
- **Unverified until deploy:** Cloudflare's egress IP may differ between requests in one
  run. The session stores an `ip`; if UBP enforces it, calls after `complete` would 401.
  The first prod cron log line will tell (`ubp: synced` vs `ubp: sync failed`).

### 13.4 Tooling (replaces §7)

| Command                               | What                                                         |
| ------------------------------------- | ------------------------------------------------------------ |
| `npm run ubp:sync [-- --raw] [--out]` | Same code as the cron, from `.env.ubp` → `.ubp-cache/`       |
| `npm run ubp:import -- <har> [--out]` | Fallback: snapshot from a HAR (no credentials)               |
| `npx wrangler dev --test-scheduled`   | + `curl localhost:8787/__scheduled` (secrets in `.dev.vars`) |

Removed: `probe.mjs`, `client.mjs`, browser-session mode (it can't work without the HttpOnly
cookie). `.ubp-cache/browser-user.txt` and `00-auth-user.json` are obsolete and safe to
delete.

## 14. Final decisions + adversarial review of the build plan (2026-11-28)

**Read this section first when implementing.** It overrides earlier sections where they
conflict. Delivery: **one branch, one PR** with the whole section (sync + schema + loader +
UI + i18n + tests + stories + baselines + this doc).

### 14.1 Owner decisions (2026-11-28)

| #   | Question              | Decision                                                                           |
| --- | --------------------- | ---------------------------------------------------------------------------------- |
| 1   | Where it lives        | **New section/route** (fast access), refine later. Not inside `/education/degree`. |
| 2   | Partial grades public | **Yes**, shown to visitors.                                                        |
| 3   | Subject names in EN   | **Spanish in both locales** for now; swap to equivalents later if it reads wrong.  |
| 4   | Exam history          | **Final approval grade only**; failed attempts are not shown.                      |
| 5   | Real data in git      | **Never.** KV only. Tests/stories/baselines use a synthetic fixture.               |
| 6   | Delivery              | One branch + one PR; unrelated `docs/finance-tracker-followup-*.md` stays out.     |

### 14.2 Security

**S1 — Blast radius of the password (HIGH).** `UBP_PASSWORD` is the institutional ADFS
password. It most likely also opens university email/Microsoft 365. As a secret on the
**main** Worker it sits in the same isolate as every npm dependency in the SSR bundle, and
Dependabot **auto-merges** patch/minor bumps into that bundle. A compromised dependency could
read `env.UBP_PASSWORD`. **Fix:** run the sync as a **separate Worker**: `workers/ubp-sync.ts`
with its own `wrangler.ubp-sync.jsonc`, **zero npm dependencies** (only `app/utils/ubp/*`,
Web APIs) and the cron trigger. It writes the snapshot to the same KV namespace (binding
shared by id). The main Worker gets **read access to KV only, no UBP secrets.** The deploy
workflow needs a second `wrangler deploy -c wrangler.ubp-sync.jsonc` step. This replaces
§13.3's "cron on the main Worker".

**S2 — Real grades already in this doc (MEDIUM, conflicts with 14.1 #5).** Sections 9, 11, 12
and 13 quote real statuses, partial scores, the average and exam dates (11+ spots). The
values will be public on the site anyway, so the harm is low, but git history is forever and
the site can later hide things the repo can't. **Fix before commit:** replace the real values
with placeholders (`<score>`, `<avg>`) or move the doc's data examples onto the synthetic
fixture. Also scrub the run-2/3 notes that describe the UPN's length/shape. No tokens, ids or
keys were found in the doc (checked: JWT/hex-id/API-key patterns).

**S3 — Expired-password loop (MEDIUM).** The portal has an `isExpiredPwd` flow. When the AD
password expires, the ADFS form likely returns a change-password page rather than
`#errorText`. `adfsLogin` would classify that as `flow` and **retry 4×/day with the stale
password**, and each retry may count toward lockout. **Fix:** after the credential POST,
anything other than the id_token redirect is a `credentials`-class stop (block flag), except
pure network errors.

**S4 — Snapshot integrity (MEDIUM).** If UBP changes a response shape, `transform` may produce
a well-formed but wrong snapshot (e.g. all `unknown`) and overwrite the good one. **Fix:** the
sync Worker validates its output with the **same Zod schema** the route uses, and refuses to
`put` when `summary.total` drops to 0 or the number of `unknown` statuses rises. The previous
snapshot stays.

**S5 — Logs (LOW).** Errors log UBP `Message.text` and ADFS `errorText`, both generic and
server-authored. Rule: never log response bodies, cookies, `sessionKey`, `id_token` or the
UPN. Today's code complies; keep it in review.

**S6 — Institutional ToS (owner risk, not a code fix).** Automated access with a student
account may break UBP's acceptable-use policy, and the worst case is account suspension. The
6 h cadence, sign-out after every run and lockout guard keep the footprint to about 4
browser-like logins a day. Raising the cadence to every 12 h halves that at no product cost
(grades change weekly at most). **Recommend `17 */12 * * *`.**

**S7 — Public surface (LOW).** The route only ever reads KV. No query parameter, action or
`.data` call can trigger a sync. Don't add a "refresh now" button without auth. `/degree.data`
falls under the existing `.data` rate limit automatically.

**S8 — Egress IP (UNKNOWN until deploy).** See §13.3. **Plan B:** a GitHub Actions schedule
runs the same zero-dependency script (`node scripts/ubp/sync.mjs`, no `npm ci` needed since
`app/utils/ubp` has no deps) and writes KV through `wrangler kv key put` or the KV REST API.
Secrets move to GH Actions. Don't build B unless the first prod cron fails with a session
error.

### 14.3 Data correctness

- **D1 — Our "<passed>/19" ≠ the portal's "<n> aprobadas / <p>%".** `curriculum.approvedSubjectsQty`
  excludes the seminars. Show **our count from `subjects`** (it matches the tree the visitor
  sees). Optionally add the portal figure as a secondary line ("UBP progress: <p>%"), labelled
  so the two don't look contradictory.
- **D2 — "Current semester" isn't defined.** The Actividades view (§11.3) needs it. Derive it
  from the subgroup title period `(02/2026 A)` (latest period present), not the wall clock.
  Each evaluation also carries `window.from/to`, so show "closes 20 Dec" for open ones.
- **D3 — Grade scale.** Visitors abroad won't know the scale. Show **`10/10`** and an average
  of **`<avg>/10`**, not a bare `9.00`. Don't hard-code "4 to pass": the passing mark comes from
  `acadactivities/gradingScale`, which we haven't captured. Leave it out until it's fetched.
- **D4 — Empty KV** (before the first cron, or with no secrets set): render a small
  "Progress syncing — check back soon" state with HTTP 200 (not 404/500), and keep the route
  in the sitemap. The empty state is honest and it's temporary.
- **D5 — Staleness.** With a 12 h cron, data older than **3 days** means the sync is broken.
  Show "synced <relative date>", and add the "may be out of date" hint at >3 days (not the 60
  days in §12.10).
- **D6 — `_schema.source`** (`api|har`) is internal. Drop it from the public payload.

### 14.4 Route + plumbing (new section)

- **Route name:** `/degree` sits too close to the existing `/education/degree` (the degree
  card). Options: `/degree` + cross-links both ways (recommended: matches "section called
  degree"), or `/studies`. NavBar prefix-match is safe either way, since `/degree` doesn't
  start with `/education`.
- **NavBar capacity:** the mobile bottom bar already holds 5 routes + 2 social icons. A 6th
  item at 360 px needs a check. If it's tight, move the socials out of the bottom bar on
  mobile (they're also on Home/Contact). Needs a new SVG icon via the SVGR pipeline
  (AGENTS.md §7), e.g. a graduation-cap/progress glyph distinct from `Education`.
- **Loader:** `readDegreeProgress(env.RATELIMIT_KV)` → Zod parse → localize → return. Use
  `Cache-Control: public, max-age=300, s-maxage=3600` + `Vary: Accept-Language, Cookie` and
  the `headers` export (AGENTS.md §5). HTML is privatized by the Worker anyway.
- **Dev/E2E/Storybook data:** `npm run dev` + Playwright use the stub load context (no real
  KV). Add a stub KV in `app/utils/load-context.ts` dev mode that returns the **synthetic
  fixture** (`app/data/fixtures/degree-progress.fixture.json`), so E2E and the visual
  baseline are deterministic and contain no real data. Pair the fixture with a frozen
  `syncedAt` and `page.clock`, like the visual spec does.
- **SEO/meta:** `mergeRouteMeta` title + description, an OG image via `npm run build:og`, a
  `sitemap.xml` entry, and a Lighthouse gate route (CI runs five routes; decide whether this
  becomes the sixth).
- **Size budget:** new route chunk → add an entry to `.size-limit.json`.

### 14.5 Visual / UX improvements on §11–§12

1. **Lead with one sentence, not a widget.** Above the bar: _"Year 1 of 2 · <n> of 19 subjects
   passed · <k> finals to take."_ It's readable by screen readers, by visitors, and in two
   seconds. The bar and cell strip then confirm it visually.
2. **Drop either the stacked bar or the cell strip on mobile.** Both encode the same 19 values.
   Keep the cell strip (it's the GitHub-like signature); the bar is redundant noise at 360 px.
3. **"Next up" becomes actionable:** "<k> finals to take: <codes>". Each code is a link
   that scrolls to and expands that subject in the tree.
4. **Tree default state:** expand only semesters with non-approved subjects. A fully-approved
   semester shows as one line, `Semestre 1 · 6/6 ✓ · avg <x>`, with a per-semester average
   from `finalGrade`.
5. **Blocked year copy:** "Unlocks after Year 1" rather than seven "No puede cursar" rows.
   Collapsed by default with the count.
6. **Status color set:** approved = existing success/green token; regular = accent; in review
   = warning/amber; blocked = muted outline. Shape plus text plus color (§12.3). Verify
   contrast in both themes with the existing Lighthouse/axe gates.
7. **Motion:** expand/collapse uses `grid-template-rows` 0fr→1fr with
   `prefers-reduced-motion` respected. Visual tests already disable transitions.
8. **Keyboard:** the WAI-ARIA tree pattern means roving tabindex and ↑↓←→/Home/End. That's
   a big component. **Simpler and still accessible:** nested lists with `<details>/<summary>`
   per year/semester/subject. You get native keyboard and screen-reader behaviour for free,
   and lose nothing visible. **Recommend `<details>` over `role="tree"`** (overrides §11.2).
9. **Cross-link:** the `/education/degree` card gets a "Live progress →" link, and `/degree`
   links back to "About the degree".
10. **Print/CV:** out of scope; the PDF CV stays hand-maintained.

### 14.6 Revised PR checklist

1. Separate sync Worker (S1) + output Zod validation (S4) + expired-password stop (S3) +
   12 h cron (S6).
2. Zod schema `app/data/degree-progress-schema.ts` (shared by the sync Worker and the
   route), plus the synthetic fixture.
3. Route `/degree` (loader, headers, meta, links), dev KV stub, NavBar entry + icon, sitemap,
   size budget.
4. Components: `DegreeSummary` (sentence + cell strip + next up), `DegreeTree` (`<details>`),
   `AcademicActivities`. CSS Pattern A. Stories (all-passed / mid-degree / empty / stale).
5. i18n EN/ES keys; subject names untranslated.
6. Tests: schema, transform (exists), components per status, E2E (empty + populated, expand,
   next-up link), a11y spec, visual baseline via `regen-baselines.yml`.
7. Scrub real values from this doc (S2); AGENTS.md: add the route + `app/utils/ubp` +
   secrets to §5/§10.
8. Owner, before merge: `wrangler secret put UBP_USER/UBP_PASSWORD` **for the sync Worker**
   (`-c wrangler.ubp-sync.jsonc`); after merge, confirm `ubp: synced` in the first cron log.

## 15. As built (2026-11-29)

All of §14.6 is implemented in one PR. Deviations from the plan, and why:

- **No Zod in the sync Worker.** S4's "validate with the same Zod schema" would pull an npm
  dependency into the password-holding isolate (contradicts S1). Instead the writer runs
  `implausibleReason()` (no subjects / any `unknown` status / no years), and the reader keeps Zod
  (`parseDegreeProgress`). A unit test round-trips `transform()` output through the Zod schema, so
  writer and reader can't drift apart unnoticed.
- **Semester default expansion:** only fully-passed semesters collapse. Not-started ones stay
  open inside their (collapsed) year, so expanding "Year 2" shows its subjects in one click
  (found in E2E).
- **Evaluations carry `period`** (`"02/2026"`, from the activity group title) so the Actividades
  view can pick the latest term from the data, not the wall clock.
- **`_schema.source` dropped** from the public payload (D6).
- **OG image:** `/degree` reuses `og-education.png`; a dedicated card can come later.
- **Lighthouse gate:** not extended to `/degree` (5-route budget unchanged). The a11y spec, E2E
  and visual baseline do cover it.
- **Size budgets:** total CSS 23.5 → 26 KB and total route JS 170 → 176 KB (the route adds
  ~2.1 KB CSS + ~3.6 KB JS gzipped, plus EN/ES messages).

Verified: a real cron run in `wrangler dev -c wrangler.ubp-sync.jsonc --test-scheduled`
(login → KV write → sign-out); sync Worker bundle 17.6 KiB with no `node_modules` code; `fetch` → 404. The first **production** cron log line still has to confirm S8 (Cloudflare egress IP).

## 16. Improvement investigation (2026-11-29, after first release)

Owner feedback: likes the design. **Requested:** Academic activities must show the **full subject
name**, not just the code. Asked for other visual / functional improvements. Reviewed against the
shipped page (desktop dark, synthetic fixture) and the data UBP actually returns.

### 16.1 New data found (read-only probe, 2026-11-29)

| Source                                                       | Status                            | What it gives us                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------ | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/examcalendar/calendar` (no body)                  | ✅ 200, 95 rows                   | Final-exam calendar for the career: `examDate`, `examHour`, `dateFrom`/`dateUntil` (enrollment window; `0001-01-01` = none), `subjectName`, `examDivision`, campus (`instituteName`/address/lat/long), **`examProfessor` (a person — never publish)**. The same exam is listed per campus (23 campuses, 6–12 rows per subject, ≤ 6 distinct dates per subject). All rows match plan subjects. |
| `POST /api/career/prerequisites`                             | ⚠️ 400 — needs `activityTypeCode` | Portal sends `{ careerId: career.careerId, activityTypeCode: <select value> }` (requisites to _take a course_ vs _sit a final_). Response is per-subject (`hasPrerequisites`…). One more probe to capture the codes and shape.                                                                                                                                                                |
| `career/subjects` → `coursePeriod`                           | ✅ already fetched, dropped       | `"202601"` / `"202602"` = term + year of the course → real semester dates instead of "6 months".                                                                                                                                                                                                                                                                                              |
| `career/curriculum` → `entryPeriod`, `enrollmentsActivities` | ✅ already fetched, dropped       | Entry term (`01/2026`); course + finals enrollment windows (`Exámenes finales: Noviembre/2025 → Febrero/2027`).                                                                                                                                                                                                                                                                               |
| `acadactivities/gradingScale {id}`                           | not captured                      | Passing mark → "4/10 to pass" context for visitors (§14.3 D3).                                                                                                                                                                                                                                                                                                                                |

### 16.2 Academic activities (requested)

- **A1 — Full subject name as the row title** (`lang="es"`), with the code as a small muted mono
  tag after it. The name links to the subject in the tree. Mobile: name on line 1, then
  `Partial 1 · ✓ 7/10 → Final pending` on line 2.
- **A2 — Normalize the evaluation label.** Every row says "Ev. Parcial N° 1". Derive a short
  localized label from `kind` + number (`Partial 1` / `Parcial 1`), keeping the raw UBP text as a
  tooltip. Removes the most repeated, least informative column.
- **A3 — Sort by urgency, dim history.** Awaiting grading / pending first, then evaluations whose
  subject still has the final pending, then subjects already passed (rendered dimmed: they're
  history, not action).
- **A4 — Fix the dead gap on desktop.** The 960 px row has ~400 px of empty space between the
  evaluation and its result. New grid: `name 1fr · evaluation auto · result 7rem · status 12rem`,
  so each row reads as a sentence.
- **A5 — One-line digest** above the list: "1 awaiting grading · 5 graded · avg 7.8".

### 16.3 Summary card

- **B1 — Next final dates (new data, high value).** For each `regular` subject:
  "Final pending: Aprendizaje Automático — next dates Dec 3 · Dec 10". From the exam calendar,
  deduplicated across campuses, future dates only, max 2–3. Framed as _available dates_ (the
  institution's public calendar), not as "Gonzalo will sit on…". Whitelist `examDate`/`examHour`
  only; never professor or campus (campus would reveal the student's city).
- **B2 — Relative sync time:** "Synced 3 h ago" (computed in the loader so SSR and hydration
  agree), absolute date in the tooltip.
- **B3 — Label the cell strip:** `S1 · S2 · S3` under the groups, plus a thin divider between
  years. Today the groups are unlabeled; visitors can't tell what the gaps mean.
- **B4 — Planned completion:** "Started Mar 2026 · planned completion Jul 2027", from
  `entryPeriod` + `plan.semesters`. Wording must say _planned_.
- **E1 — Next-up links show names:** "Finals to take: Aprendizaje Automático · Técnicas de
  Diseño…" (codes as tags), consistent with A1.

### 16.4 Study plan tree

- **C1 — Real term per semester:** replace "6 months" (identical on every row, zero information)
  with "Mar – Jul 2026" (from `coursePeriod`; terms: 01 = Mar–Jul, 02 = Aug–Dec). Not-started
  semesters show "planned".
- **C2 — Final grade ≠ partial grade, visually.** Both are green mono text today ("Final 8/10" vs
  "✓ 9/10"), which reintroduces §12.4. The final becomes a filled pill badge; partials stay small
  and muted.
- **C3 — Evaluations as inline chips** on the subject row (`Partial 1 ✓ 7/10`) instead of an
  indented sub-row. That roughly halves the tree height, and the Activities list already gives
  the detailed view.
- **C4 — Mini progress bar** per year / semester header next to `9/12 passed`.
- **C5 — Prerequisites for not-started subjects** (new data): "Needs: Aprendizaje Automático,
  Visión por Computadora" under each Year 2 subject, and "Unlocks: …" on the Year 1 ones. Turns
  the blocked year from noise into a plan. Depends on the §16.1 probe.
- **C6 — Expand all / collapse all** control on the Study plan heading.
- **E2 — Keyboard focus on deep links:** after a "Next up" jump, move focus to the subject
  (`tabindex="-1"`) so keyboard and screen-reader users land there too, not just the scroll.

### 16.5 Functional

- **D1 — "Recent changes" feed (high value for the owner).** On each sync, diff against the
  previous snapshot and append events to KV (cap ~20): "Dec 3 · Aprendizaje Automático — final
  passed 9/10", "Nov 30 · PLN — Partial 1 graded 8/10". Rendered as a short list under the
  summary. Answers "what changed since I last looked?" in one glance. Uses only data that is
  already public on the page.
- **D2 — Owner email on change** (optional): the sync Worker sends the D1 diff via the Resend
  API with plain `fetch` (no npm dependency). Needs `RESEND_API_KEY` as a second secret on the
  sync Worker, and the owner's opt-in.
- **D3 — Grading scale context:** fetch `gradingScale`, show "pass ≥ X/10" in the legend.
- **D4 — Progress-over-time sparkline** (passed count per sync) from the D1 history. Later.
- **D5 — Dynamic OG card** with the live progress strip. Later; the Worker can't render PNGs
  cheaply (would need an SVG→PNG step or a prerendered asset).

### 16.6 Proposed order

| Phase | Items                                                          | New data?                                   | Effort |
| ----- | -------------------------------------------------------------- | ------------------------------------------- | ------ |
| 1     | A1–A5, E1, B2, B3, C1, C2, C3, E2                              | only `coursePeriod` (already fetched)       | S–M    |
| 2     | B1 (exam dates), D1 (changes feed), C5 (prerequisites), D3, B4 | calendar, prerequisites probe, gradingScale | M      |
| 3     | D2 (email), D4, C4, C6, D5                                     | —                                           | S–L    |

Decisions for the owner: (1) show next final **dates** publicly (recommended: yes, framed as the
institution's calendar)? (2) public "Recent changes" feed vs owner-only (recommended: public — it
only repeats what the page already shows)? (3) want D2 email notifications?

## 17. Live on render (2026-11-29) — replaces the 12 h cron

**Owner requirement:** "open Degree and see the most recent data possible — no schedule, no
manual update", the way a student sees fresh data when pressing reload in the portal.

### 17.1 Why not fetch from the visitor's browser (rejected)

The owner proposed keeping the UBP token in the visitor's `localStorage` and calling UBP from the
browser. Not possible, and unsafe:

- **CORS + cookie:** `services.ubp.edu.ar` only allows `Origin: https://miubp3.ubp.edu.ar`, and the
  session depends on the HttpOnly `miUBP` cookie that only UBP's domain can set.
- **The "token" is the session.** `sessionKey` is the HMAC secret every request is signed with.
  Together with the cookie it equals being logged in as the student (DNI, address, payments,
  enrollments) until it expires. Shipping it to every visitor of a public CV would hand them the
  live student session, even though the password stays private.

Also checked (2026-11-29): **UBP has no public API.** No Swagger or help pages, and no `api.` or
`developers.` subdomains; every unknown path returns the generic 400.

### 17.2 Architecture

```text
GET /degree ─► site Worker loader
                 ├─ cached = KV ubp:degree-progress:v1 (instant first paint)
                 └─ live   = env.UBP_SYNC.fetch('/live')  ──(service binding, private)──►
                                 UBP Worker ─► Durable Object "DegreeLive" (single instance)
                                   ├─ < 10 s since last read?  → return it (floor + coalescing)
                                   ├─ resume stored session (sessionKey + miUBP cookie, DO storage only)
                                   │    → subjects + curriculum + activities (parallel, ~2 s)
                                   │    → exams only for subjects whose status changed
                                   ├─ 401/403 → log "session expired after N min (idle M)" → login once → retry
                                   ├─ password rejected → pause 24 h (lockout guard), serve last copy
                                   └─ success → private storage + KV mirror (on change / ≤ every 10 min)
UI: <Suspense> shows `cached` + "Syncing with UBP…" → <Await> swaps in live data:
    "Live from UBP · checked <time>" | "Couldn't reach UBP · showing data from <time>" | paused | saved copy
```

- **Secrets:** password and session exist only in the UBP Worker. The session lives in the
  Durable Object's private storage, never in KV (KV is shared with the site Worker) and never in
  the browser.
- **Load on UBP:** at most one fetch per 10 s regardless of traffic, and logins only when UBP
  expires the session. A cold read with login measured **6.5 s**; a resumed session **2.2 s**;
  within the floor **instant**.
- **No cron:** `triggers.crons: []` removes the old 12 h schedule; the data only refreshes when
  someone views the page.
- **Cache headers:** `/degree` is `private, no-store` (a live view must never be edge-cached).
- **Dev / E2E:** `UBP_SYNC` is a stub returning the synthetic fixture after 300 ms, so tests
  exercise the same Syncing → Live swap.

### 17.3 Verified (2026-11-29)

- Unit: `live.test.ts` (9 cases) covers session reuse, re-login on expiry with lifetime log,
  coalescing, the 10 s floor, the exam cache, the 24 h pause, the fallback, the KV quota, and that
  the session never leaves private storage.
- Real two-Worker run (`wrangler dev` sync + site, real login): cold 6.45 s (one login) → floor
  0.00 s → after 11 s 2.16 s on the **resumed session (no new login)** → site streamed "Syncing" →
  "Live from UBP".
- **Still to learn in production:** the portal's real session timeout. Watch for
  `ubp: session expired after … min` in the UBP Worker's logs. Also whether sessions survive
  Cloudflare egress IP changes; the Durable Object runs in one datacenter, which helps.

### 16.7 Status (2026-11-29, PR #381)

Shipped: A1–A5 (full names, "Partial 1", urgency order with muted-colour dimming, aligned columns
with the closing date on a second line, digest line), E1 (full names in "Finals to take"), B3
(S1 · S2 · S3 labels + year divider), B4 (planned completion), C1 (real term per semester,
"planned · …" from `entryPeriod` for not-started ones; `coursePeriod` of not-started subjects
echoes the current term, so it's ignored), C2 (final grade pill), C3 (evaluation chips), C4 (mini
progress bars), C6 (Expand all / Collapse all), E2 (focus on deep link). Mobile: summary facts
stack one per line; activity rows are two lines.

Dropped: B2 ("synced 3 h ago"), superseded by the live status line (§17).

Deferred, waiting on the owner's §16.6 decisions or a probe: B1 exam dates, D1 changes feed,
C5 prerequisites, D3 grading scale; D2 / D4 / D5 later.

Found by the a11y spec: `opacity` dimming failed WCAG AA in light mode (2.4–2.7:1). Use muted
colours instead.

## 18. Adversarial review — PR #381 live on render (2026-11-29)

### 18.1 Must fix before merge

- **F1 — No backoff after failures (high: lockout risk).** The 10 s floor only applies after a
  _successful_ read (`live.ts` `get()`). While UBP is down, every page view (coalesced only when
  concurrent) hits UBP again. With an expired session, every view re-runs the **full login**. A
  network error or timeout _after_ the password POST (`adfs.ts` `go(…loginForm…)`) throws a plain
  error, not `AdfsError('credentials')`, so the 24 h pause never triggers: repeated password
  submissions risk an AD lockout. **Fix:** failure backoff stored in the DO (30 s → 1 m → 5 m →
  15 m, reset on success), and treat _any_ failure after the password is sent as
  credentials-class.
- **F2 — The HTML response stays open for the whole UBP read; bots trigger UBP reads (high: perf
  - load).** Measured on dev with a browser UA: TTFB ≈ 40–50 ms, but the response completes only
    when the live promise resolves (prod: 2.2 s resumed, 6.5 s with login). For crawlers and link
    previews (`isbot` → `allReady`), TTFB _is_ the full UBP read, and every crawler hit costs a UBP
    read. **Fix:** the loader returns only the cached copy; the browser fetches live data after
    hydration from a small resource route (`/degree/live`, rate-limited like `.data`). The document
    completes in ~50 ms and no-JS clients (bots) never reach UBP.
- **F3 — A lost or rotated session cookie is not treated as expiry (medium).**
  `isSessionExpired` only matches 401/403. Run 6 showed UBP answers a missing or invalid `miUBP`
  cookie with **400** "No se pudo determinar el origen de la ejecución". If that happens, the DO
  keeps the broken session forever: every view errors and it never logs in again. **Fix:**
  classify that 400 as expiry.

### 18.2 Should fix

- **F4 — Cold / changed reads are slow because exams are fetched sequentially** (`examsFor`, one
  call per taken subject). Parallelize with a small concurrency (4): cold read ~6.5 s → ~3 s.
- **F5 — Misleading message:** an implausible snapshot (`unknown` status) shows "Couldn't reach
  UBP". Add a distinct "UBP returned data we don't understand yet" state so it's diagnosable.
- **F6 — CI flakes outside this PR** (admin calendar prev/next, skills autocomplete) make the
  pipeline red intermittently. Investigate separately (likely clicking before hydration on the
  CI dev server).

### 18.3 Improvement ideas

- **Refresh while the page is open** (follows from F2): re-fetch `/degree/live` when the tab
  regains focus, and every 60 s while visible. Truly live without reloading; the DO floor still
  caps UBP load.
- **"New since your last visit"**: the browser remembers the last snapshot it showed (per
  viewer, `localStorage`, nothing server-side) and highlights subjects or evaluations that changed.
  Private, and needs no public changes feed.
- **Relative time** ("checked just now / 2 min ago"): safe once rendering is client-side (F2).
- Still pending from §16: exam dates (B1), prerequisites (C5), grading scale (D3), changes feed
  (D1), email (D2), dynamic OG card (D5).

### 18.4 Status (2026-11-29) — all of F1–F5 + the three improvements shipped in PR #381

- **F1:** failure backoff in the DO (30 s → 1 m → 5 m → 15 m, reset on success). Transport errors
  after the password POST are `AdfsError('uncertain')` → 1 h pause; ADFS rejection stays 24 h.
- **F2:** `/degree` serves only the KV copy. The browser reads `/degree/live` (resource route,
  rate-limited 240/h per hashed IP, `private, no-store`, `noindex`) after hydration. Measured:
  document **62 ms total** (was the full UBP read, 2–6.5 s in prod); crawlers never reach UBP.
- **F3:** a 400 "origen de la ejecución" counts as session expiry → re-login.
- **F4:** exams fetched with a pool of 4. Cold read 6.45 s → 5.9 s; the login dominates.
- **F5:** new `unrecognized` state: "UBP returned data we don't understand yet".
- **Refresh while open:** `/degree/live` is re-read when the tab becomes visible and every 60 s
  while visible.
- **Relative time:** "Live from UBP · checked 2 minutes ago" (absolute on hover), client-only.
- **New since your last visit:** per-browser signatures in `localStorage`, with the comparison
  baseline pinned per tab session (`sessionStorage`). Highlights survive reloads within a visit
  and reset on the next. Found while testing: without the pin, the `pagehide` save during a
  reload wiped the highlights.
- **CI flakes:** the run summary shows the admin, skills and degree "expand all" failures as
  **flaky** (fail, then pass on retry: clicking before hydration on the CI dev server). The only
  hard failure was the stale `/degree` screenshot. The degree tests now wait for "Live from
  UBP" (proof of hydration) before clicking. Admin/skills hardening is a separate task.
