// Live degree data, fetched on page render (docs/degree-section-investigation.md §17).
//
// Behaves like the student pressing reload in the portal: reuse the logged-in session while
// UBP accepts it, log in again only when it expires. Runs inside the sync Worker's Durable
// Object (workers/ubp-sync.ts) — one instance, so concurrent page views share one fetch and
// the session never leaves its private storage. Pure logic with injected deps → unit-tested.

import { AdfsError } from './adfs.ts';
import {
  createUbpClient,
  isSessionExpired,
  type RawExam,
  type RawSubject,
  type UbpClient,
  type UbpSession,
} from './client.ts';
import { DEGREE_KV_KEY } from './store.ts';
import { implausibleReason } from './sync.ts';
import { type DegreeProgress, transform } from './transform.ts';

/** Two views within this window share one UBP fetch (bots / reload spam can't hammer UBP). */
export const MIN_REFRESH_INTERVAL_MS = 10_000;
/** After ADFS rejects the password, stop trying for a day (AD lockout guard). */
export const AUTH_BLOCK_MS = 24 * 60 * 60 * 1000;
/** After a transport failure post-password (ADFS may have counted it), pause an hour. */
export const UNCERTAIN_BLOCK_MS = 60 * 60 * 1000;
/** Back off after failed reads so a down/slow UBP isn't hit on every view (§18 F1). */
export const FAILURE_BACKOFF_MS = [30_000, 60_000, 5 * 60_000, 15 * 60_000];
/** Parallel exam fetches on a cold / changed read (§18 F4). */
const EXAM_CONCURRENCY = 4;
/** Rewrite the KV fallback copy at most this often unless the data changed (KV write quota). */
const KV_REFRESH_MS = 10 * 60 * 1000;

export type LiveStatus = 'live' | 'error' | 'unrecognized' | 'blocked' | 'disabled';

export type LiveResult = {
  status: LiveStatus;
  /** Latest data: fresh when `live`, otherwise the last good snapshot (or null). */
  progress: DegreeProgress | null;
  /** ISO time of the data in `progress`. */
  fetchedAt: string | null;
  /** Short, non-sensitive reason when status !== 'live'. */
  reason?: string;
};

export type LiveStorage = {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<boolean | void>;
};

export type LiveDeps = {
  storage: LiveStorage;
  kv: Pick<KVNamespace, 'put'>;
  credentials: { user?: string; password?: string };
  now?: () => number;
  createClient?: (resume?: UbpSession) => UbpClient;
  log?: Pick<Console, 'info' | 'warn' | 'error'>;
};

type ExamCache = Record<string, { status: string; rows: RawExam[] }>;
type SessionContext = {
  careerId: string;
  careerInfo: Parameters<typeof transform>[0]['careerInfo'];
};

const K = {
  session: 'session',
  sessionCtx: 'sessionCtx',
  sessionLastUsedAt: 'sessionLastUsedAt',
  snapshot: 'snapshot',
  fetchedAt: 'fetchedAt',
  kvWrittenAt: 'kvWrittenAt',
  kvFingerprint: 'kvFingerprint',
  exams: 'exams',
  blockedUntil: 'authBlockedUntil',
  failures: 'failures',
  retryAt: 'retryAt',
} as const;

/** Rethrow session expiry (handled by re-login); swallow anything else for optional calls. */
async function soft<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (err) {
    if (isSessionExpired(err)) throw err;
    return undefined;
  }
}

/** Snapshot identity without the timestamp, to detect real changes. */
const fingerprint = (p: DegreeProgress) => JSON.stringify({ ...p, syncedAt: '' });

export class LiveDegreeSource {
  private inflight: Promise<LiveResult> | null = null;
  private readonly now: () => number;
  private readonly createClient: (resume?: UbpSession) => UbpClient;
  private readonly log: Pick<Console, 'info' | 'warn' | 'error'>;

  constructor(private readonly deps: LiveDeps) {
    this.now = deps.now ?? Date.now;
    this.createClient = deps.createClient ?? createUbpClient;
    this.log = deps.log ?? console;
  }

  /** Freshest data possible, bounded by MIN_REFRESH_INTERVAL_MS. Never throws. */
  async get(): Promise<LiveResult> {
    const { storage, credentials } = this.deps;
    const last = (await storage.get<DegreeProgress>(K.snapshot)) ?? null;
    const lastAt = (await storage.get<number>(K.fetchedAt)) ?? 0;
    const lastIso = lastAt ? new Date(lastAt).toISOString() : null;

    if (!credentials.user || !credentials.password) {
      return { status: 'disabled', progress: last, fetchedAt: lastIso, reason: 'not configured' };
    }
    if (last && this.now() - lastAt < MIN_REFRESH_INTERVAL_MS) {
      return { status: 'live', progress: last, fetchedAt: lastIso };
    }
    const retryAt = (await storage.get<number>(K.retryAt)) ?? 0;
    if (retryAt > this.now()) {
      return { status: 'error', progress: last, fetchedAt: lastIso, reason: 'backing off' };
    }
    this.inflight ??= this.refresh(last, lastIso).finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async refresh(last: DegreeProgress | null, lastIso: string | null): Promise<LiveResult> {
    const { storage } = this.deps;
    const fallback = (status: LiveStatus, reason: string): LiveResult => ({
      status,
      progress: last,
      fetchedAt: lastIso,
      reason,
    });

    const blockedUntil = (await storage.get<number>(K.blockedUntil)) ?? 0;
    if (blockedUntil > this.now()) return fallback('blocked', 'login paused after a failure');

    let data: DegreeProgress;
    try {
      const session = await storage.get<UbpSession>(K.session);
      try {
        data = await this.fetchAll(session);
      } catch (err) {
        if (!session || !isSessionExpired(err)) throw err;
        await this.logExpiry(session);
        await storage.delete(K.session);
        data = await this.fetchAll(undefined); // one re-login, then give up
      }
    } catch (err) {
      if (err instanceof AdfsError && (err.kind === 'credentials' || err.kind === 'uncertain')) {
        const pause = err.kind === 'credentials' ? AUTH_BLOCK_MS : UNCERTAIN_BLOCK_MS;
        await storage.put(K.blockedUntil, this.now() + pause);
        this.log.error(
          `ubp: login failed after sending the password — paused ${pause / 3_600_000} h (${err.message})`
        );
        return fallback('blocked', 'login failed');
      }
      await this.recordFailure();
      this.log.error(`ubp: live fetch failed — ${(err as Error).message}`);
      return fallback('error', 'portal unreachable');
    }

    const implausible = implausibleReason(data);
    if (implausible) {
      await this.recordFailure();
      this.log.error(`ubp: snapshot rejected (${implausible}) — keeping the previous one`);
      return fallback('unrecognized', 'unexpected portal data');
    }

    const at = this.now();
    await storage.delete(K.failures);
    await storage.delete(K.retryAt);
    await storage.put(K.snapshot, data);
    await storage.put(K.fetchedAt, at);
    await this.mirrorToKv(data, at);
    return { status: 'live', progress: data, fetchedAt: new Date(at).toISOString() };
  }

  /** Fetch everything with a resumed session, or log in when `session` is undefined. */
  private async fetchAll(session: UbpSession | undefined): Promise<DegreeProgress> {
    const { storage, credentials } = this.deps;
    const ubp = this.createClient(session);
    let ctx = session ? await storage.get<SessionContext>(K.sessionCtx) : undefined;

    if (!session) {
      await ubp.login(credentials.user!, credentials.password!);
      this.log.info('ubp: logged in (new session)');
    }
    if (!ctx) {
      // Ids are encrypted per session — resolve them once per session, then reuse.
      const careers = await ubp.careers();
      const career = careers?.[0];
      if (!career?.id) throw new Error('careers list is empty');
      ctx = {
        careerId: career.id,
        careerInfo: (await soft(() => ubp.careerInfo(career.id))) ?? career,
      };
      await storage.put(K.sessionCtx, ctx);
    }

    // What the portal loads on "Plan de estudios" + "Actividades": 3 parallel calls.
    const [subjects, curriculum, activities] = await Promise.all([
      ubp.subjects(ctx.careerId),
      soft(() => ubp.curriculum(ctx.careerId)),
      soft(() => ubp.activities()),
    ]);
    const examsByCode = await this.examsFor(ubp, subjects);

    const exported = ubp.exportSession();
    if (exported) await storage.put(K.session, exported);
    await storage.put(K.sessionLastUsedAt, this.now());

    return transform(
      { careerInfo: ctx.careerInfo, subjects, curriculum, examsByCode, activities },
      { syncedAt: new Date(this.now()).toISOString() }
    );
  }

  /**
   * Exam history only changes when a subject's status changes (a final passed), so re-fetch a
   * subject's exams only then — keeps a live render at ~3 calls instead of ~15.
   */
  private async examsFor(
    ubp: UbpClient,
    subjects: RawSubject[]
  ): Promise<Record<string, RawExam[]>> {
    const { storage } = this.deps;
    const cache = (await storage.get<ExamCache>(K.exams)) ?? {};
    const queue = subjects.filter(
      (s) => ['A', 'R', 'RP'].includes(s.status) && cache[s.subjectCode]?.status !== s.status
    );
    let changed = false;
    // Small worker pool: a cold read fetches ~12 subjects' exams (§18 F4).
    const worker = async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const subject = next;
        const rows = await soft(() => ubp.exams(subject.encryptedId));
        if (rows) {
          cache[subject.subjectCode] = { status: subject.status, rows };
          changed = true;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(EXAM_CONCURRENCY, queue.length) }, worker));
    if (changed) await storage.put(K.exams, cache);
    return Object.fromEntries(Object.entries(cache).map(([code, v]) => [code, v.rows]));
  }

  /** Public fallback copy for the site's instant first paint — only on change or every 10 min. */
  private async mirrorToKv(data: DegreeProgress, at: number) {
    const { storage, kv } = this.deps;
    const fp = fingerprint(data);
    const writtenAt = (await storage.get<number>(K.kvWrittenAt)) ?? 0;
    if (fp === (await storage.get<string>(K.kvFingerprint)) && at - writtenAt < KV_REFRESH_MS)
      return;
    try {
      await kv.put(DEGREE_KV_KEY, JSON.stringify(data));
      await storage.put(K.kvWrittenAt, at);
      await storage.put(K.kvFingerprint, fp);
    } catch (err) {
      this.log.warn(`ubp: KV mirror failed — ${(err as Error).message}`);
    }
  }

  /** Backoff after failed reads; reset on the next success (§18 F1). */
  private async recordFailure() {
    const { storage } = this.deps;
    const failures = ((await storage.get<number>(K.failures)) ?? 0) + 1;
    const wait = FAILURE_BACKOFF_MS[Math.min(failures, FAILURE_BACKOFF_MS.length) - 1];
    await storage.put(K.failures, failures);
    await storage.put(K.retryAt, this.now() + wait);
  }

  /** Learn the portal's real session timeout from production (§17). */
  private async logExpiry(session: UbpSession) {
    const lastUsed =
      (await this.deps.storage.get<number>(K.sessionLastUsedAt)) ?? session.createdAt;
    const min = (ms: number) => Math.round(ms / 60_000);
    this.log.info(
      `ubp: session expired after ${min(this.now() - session.createdAt)} min ` +
        `(idle ${min(this.now() - lastUsed)} min) — logging in again`
    );
  }
}
