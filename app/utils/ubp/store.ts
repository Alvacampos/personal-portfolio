// KV contract between the sync Worker (writer) and the public site (reader). Both bind the
// same KV namespace: the sync Worker as `DEGREE_KV`, the site Worker as `RATELIMIT_KV`.
// Reader side holds no UBP credentials and never triggers a sync.

/** Bump the suffix together with DEGREE_SCHEMA_VERSION on breaking payload changes. */
export const DEGREE_KV_KEY = 'ubp:degree-progress:v1';

/** Raw snapshot, unvalidated — callers parse it with app/data/degree-progress-schema.ts. */
export async function readDegreeSnapshot(kv: KVNamespace): Promise<unknown> {
  return kv.get(DEGREE_KV_KEY, 'json');
}
