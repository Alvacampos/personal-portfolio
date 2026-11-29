// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AdfsError } from './adfs.ts';
import { type RawSubject, UbpError, type UbpSession } from './client.ts';
import {
  AUTH_BLOCK_MS,
  FAILURE_BACKOFF_MS,
  LiveDegreeSource,
  MIN_REFRESH_INTERVAL_MS,
  UNCERTAIN_BLOCK_MS,
} from './live.ts';
import { DEGREE_KV_KEY } from './store.ts';

// Synthetic plan (no real data): two subjects, one passed, one regular.
const SUBJECTS: RawSubject[] = [
  {
    subjectCode: 'AED',
    subjectName: 'ALGORITMOS',
    semester: '1',
    status: 'A',
    statusText: 'Aprobada',
    duration: 'Semestral',
    encryptedId: 'enc-aed',
  },
  {
    subjectCode: 'AA',
    subjectName: 'APRENDIZAJE',
    semester: '2',
    status: 'R',
    statusText: 'Regular',
    duration: 'Semestral',
    encryptedId: 'enc-aa',
  },
];

const memoryStorage = () => {
  const m = new Map<string, unknown>();
  return {
    map: m,
    get: async <T>(k: string) => m.get(k) as T | undefined,
    put: async (k: string, v: unknown) => {
      m.set(k, structuredClone(v));
    },
    delete: async (k: string) => m.delete(k),
  };
};

/** A fake UBP: tracks logins / calls and can expire sessions or reject passwords. */
function fakeUbp() {
  const state = {
    logins: 0,
    calls: [] as string[],
    validKeys: new Set<string>(),
    rejectPassword: false,
    loginNetworkError: false,
    /** 'forbidden' → 403; 'cookie' → 400 "origen de la ejecución" (lost miUBP cookie). */
    expiry: 'forbidden' as 'forbidden' | 'cookie',
    subjects: structuredClone(SUBJECTS),
  };
  const createClient = vi.fn((resume?: UbpSession) => {
    let key = resume?.sessionKey ?? null;
    const guard = (name: string) => {
      state.calls.push(name);
      if (!key || !state.validKeys.has(key)) {
        throw state.expiry === 'cookie'
          ? new UbpError(
              name,
              400,
              'No se pudo determinar el origen de la ejecución de la aplicación'
            )
          : new UbpError(name, 403, 'No se encontró una sesión activa');
      }
    };
    return {
      async login() {
        if (state.rejectPassword) throw new AdfsError('credentials', 'bad password');
        if (state.loginNetworkError) throw new AdfsError('uncertain', 'network error after login');
        state.logins += 1;
        key = `k${state.logins}`;
        state.validKeys.add(key);
      },
      async signOut() {},
      exportSession: () =>
        key ? { sessionKey: key, cookies: { miUBP: key }, createdAt: 0 } : null,
      careers: async () => (
        guard('careers'),
        [{ id: 'c1', careerName: 'LIC EN IA - 2025 (A distancia)', careerCode: 'X' }]
      ),
      careerInfo: async () => (
        guard('info'),
        { id: 'c1', careerName: 'LIC EN IA - 2025 (A distancia)', careerCode: 'X' }
      ),
      subjects: async () => (guard('subjects'), state.subjects),
      curriculum: async () => (
        guard('curriculum'),
        { averageWithoutDeferrals: 8, averageWithDeferrals: 8 }
      ),
      exams: async (id: string) => (
        guard(`exams:${id}`),
        [{ date: '2026-07-01', grade: '8.00', gradeText: 'Aprobado', approved: id === 'enc-aed' }]
      ),
      activities: async () => (guard('activities'), []),
    };
  });
  return { state, createClient };
}

describe('LiveDegreeSource', () => {
  let storage: ReturnType<typeof memoryStorage>;
  let kv: { put: ReturnType<typeof vi.fn> };
  let ubp: ReturnType<typeof fakeUbp>;
  let now: number;
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const source = () =>
    new LiveDegreeSource({
      storage,
      kv: kv as never,
      credentials: { user: 'u@ubp.edu.ar', password: 'p' },
      now: () => now,
      createClient: ubp.createClient as never,
      log,
    });

  beforeEach(() => {
    storage = memoryStorage();
    kv = { put: vi.fn(async () => undefined) };
    ubp = fakeUbp();
    now = 1_800_000_000_000;
    vi.clearAllMocks();
  });

  it('logs in once, then reuses the session on later renders (like a browser reload)', async () => {
    const live = source();
    const first = await live.get();
    expect(first.status).toBe('live');
    expect(first.progress?.summary).toMatchObject({ total: 2, approved: 1, regular: 1 });
    expect(first.progress?.years[0].semesters[0].subjects[0].finalGrade?.grade).toBe(8);

    now += MIN_REFRESH_INTERVAL_MS + 1;
    ubp.state.calls = [];
    await live.get();
    expect(ubp.state.logins).toBe(1);
    // Resumed session: no careers lookup, no exam refetch — just the portal's page calls.
    expect(ubp.state.calls.sort()).toEqual(['activities', 'curriculum', 'subjects']);
  });

  it('serves the same result within the refresh floor and coalesces concurrent views', async () => {
    const live = source();
    const [a, b, c] = await Promise.all([live.get(), live.get(), live.get()]);
    expect(a).toBe(b);
    expect(b).toBe(c);
    expect(ubp.state.calls.filter((x) => x === 'subjects')).toHaveLength(1);

    now += 1_000; // still inside the floor
    await live.get();
    expect(ubp.state.calls.filter((x) => x === 'subjects')).toHaveLength(1);
  });

  it('re-logs in transparently when UBP expires the session, and logs its lifetime', async () => {
    const live = source();
    await live.get();
    ubp.state.validKeys.clear(); // UBP killed the session
    now += 45 * 60_000;
    const result = await live.get();
    expect(result.status).toBe('live');
    expect(ubp.state.logins).toBe(2);
    expect(log.info).toHaveBeenCalledWith(expect.stringMatching(/session expired after \d+ min/));
  });

  it('refetches a subject’s exams only when its status changes', async () => {
    const live = source();
    await live.get();
    ubp.state.subjects[1].status = 'A'; // AA final passed
    now += MIN_REFRESH_INTERVAL_MS + 1;
    ubp.state.calls = [];
    await live.get();
    expect(ubp.state.calls.filter((x) => x.startsWith('exams'))).toEqual(['exams:enc-aa']);
  });

  it('pauses logins for a day after the password is rejected, serving the last copy', async () => {
    const live = source();
    await live.get();
    ubp.state.validKeys.clear();
    ubp.state.rejectPassword = true;
    now += MIN_REFRESH_INTERVAL_MS + 1;
    const blocked = await live.get();
    expect(blocked.status).toBe('blocked');
    expect(blocked.progress?.summary.total).toBe(2);

    ubp.state.rejectPassword = false;
    now += AUTH_BLOCK_MS - 60_000;
    expect((await live.get()).status).toBe('blocked');
    expect(ubp.state.logins).toBe(1); // no further attempts while paused
  });

  it('falls back to the last copy when UBP fails, without throwing', async () => {
    const live = source();
    await live.get();
    ubp.createClient.mockImplementationOnce(() => {
      throw new Error('network down');
    });
    now += MIN_REFRESH_INTERVAL_MS + 1;
    const result = await live.get();
    expect(result).toMatchObject({ status: 'error', reason: 'portal unreachable' });
    expect(result.progress?.summary.total).toBe(2);
  });

  it('mirrors to KV on change only (KV write quota)', async () => {
    const live = source();
    await live.get();
    expect(kv.put).toHaveBeenCalledWith(DEGREE_KV_KEY, expect.any(String));
    now += MIN_REFRESH_INTERVAL_MS + 1;
    await live.get();
    expect(kv.put).toHaveBeenCalledTimes(1);
    ubp.state.subjects[1].status = 'A';
    now += MIN_REFRESH_INTERVAL_MS + 1;
    await live.get();
    expect(kv.put).toHaveBeenCalledTimes(2);
  });

  it('is disabled (no UBP calls) without credentials', async () => {
    const live = new LiveDegreeSource({
      storage,
      kv: kv as never,
      credentials: {},
      createClient: ubp.createClient as never,
    });
    expect((await live.get()).status).toBe('disabled');
    expect(ubp.createClient).not.toHaveBeenCalled();
  });

  it('never stores the session anywhere but private storage', async () => {
    await source().get();
    expect(storage.map.get('session')).toMatchObject({ sessionKey: 'k1' });
    const mirrored = String(kv.put.mock.calls[0][1]);
    expect(mirrored).not.toContain('k1');
    expect(mirrored).not.toContain('enc-');
  });

  it('backs off after a failed read instead of hitting UBP on every view', async () => {
    const live = source();
    await live.get();
    ubp.createClient.mockImplementation(() => {
      throw new Error('network down');
    });
    now += MIN_REFRESH_INTERVAL_MS + 1;
    expect((await live.get()).status).toBe('error');
    const attempts = ubp.createClient.mock.calls.length;
    now += FAILURE_BACKOFF_MS[0] - 1_000; // still backing off
    const held = await live.get();
    expect(held).toMatchObject({ status: 'error', reason: 'backing off' });
    expect(held.progress?.summary.total).toBe(2);
    expect(ubp.createClient.mock.calls.length).toBe(attempts);
  });

  it('pauses an hour when login fails in transit after the password was sent', async () => {
    ubp.state.loginNetworkError = true;
    const live = source();
    expect((await live.get()).status).toBe('blocked');
    ubp.state.loginNetworkError = false;
    now += UNCERTAIN_BLOCK_MS - 60_000;
    expect((await live.get()).status).toBe('blocked');
    now += 120_000;
    expect((await live.get()).status).toBe('live');
  });

  it('treats a lost session cookie (400 "origen de la ejecución") as an expired session', async () => {
    const live = source();
    await live.get();
    ubp.state.expiry = 'cookie';
    ubp.state.validKeys.clear();
    now += MIN_REFRESH_INTERVAL_MS + 1;
    expect((await live.get()).status).toBe('live');
    expect(ubp.state.logins).toBe(2);
  });

  it('reports data it does not understand as "unrecognized", keeping the last copy', async () => {
    const live = source();
    await live.get();
    ubp.state.subjects[0].status = 'ZZ';
    now += MIN_REFRESH_INTERVAL_MS + 1;
    const result = await live.get();
    expect(result.status).toBe('unrecognized');
    expect(result.progress?.summary.unknown).toBe(0);
  });
});
