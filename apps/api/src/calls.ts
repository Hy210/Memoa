import type { NexonFailure } from "@memoa/contracts";
import { RECORD_TTL } from "@memoa/core";
import type { Bindings, Connection, Runtime } from "./env";
import { callNexon, NexonError } from "./nexon";
import { unseal } from "./vault";

const DAY = 86_400_000;
export const DAILY_LIMIT = 800;
const SPACING = 350;
export const RETRY = 60_000;

/** 넥슨 호출 한 건 */
export interface Call {
  /** cache의 항목 이름 */
  resource: string;
  /** 이 시각 이하에 조회한 기록이면 다시 조회한다 */
  cutoff: number;
  /** 캐릭터에 딸린 호출이면 그 캐릭터. 추적 중인 내 캐릭터가 아니면 예약하지 않는다 */
  hero: string | null;
}

export type Held = readonly [connection: string, resource: string, token: string];

/** 이 예약이 아직 유효할 때만 저장한다. 늦게 온 응답이나 해제된 연결의 응답은 버린다. */
export const HELD = "EXISTS (SELECT 1 FROM cache WHERE connection_id = ?1 AND resource = ?2 AND reservation = ?3)";

export const done = (db: D1Database, held: Held, data: string | null, at: number) =>
  db.prepare("UPDATE cache SET data = ?4, fetched_at = ?5, retry_at = 0 WHERE connection_id = ?1 AND resource = ?2 AND reservation = ?3")
    .bind(...held, data, at);

/**
 * 캐시 만료, 429 대기, 24시간 한도, 같은 항목의 중복을 한 트랜잭션에서 확인하고 호출 한 건을 예약한다.
 * 호출 시각은 연결 전체에서 350ms 이상 떨어지게 잡는다. 예약하지 못하면 at이 null이다.
 */
export async function reserve(db: D1Database, connection: string, { resource, cutoff, hero }: Call, now: number) {
  const token = crypto.randomUUID();
  const mine = "SELECT ocid FROM heroes WHERE connection_id = ?1 AND id = ?2 AND tracked = 1 AND listed = 1";
  const [heroes, , , calls] = await db.batch<{ ocid: string; at: number }>([
    db.prepare(mine).bind(connection, hero),
    db.prepare("DELETE FROM calls WHERE connection_id = ?1 AND at <= ?2").bind(connection, now - DAY),
    db.prepare(
      `INSERT INTO cache (connection_id, resource, reservation, retry_at)
       SELECT id, ?2, ?3, ?4 + ${RETRY} FROM connections
       WHERE id = ?1 AND blocked_until <= ?4
         AND (SELECT count(*) FROM calls WHERE connection_id = ?1) < ${DAILY_LIMIT}
         AND (?6 IS NULL OR EXISTS (${mine.replace("?2", "?6")}))
       ON CONFLICT (connection_id, resource) DO UPDATE SET reservation = excluded.reservation, retry_at = excluded.retry_at,
         data = CASE WHEN cache.fetched_at <= ?7 THEN NULL ELSE cache.data END,
         fetched_at = CASE WHEN cache.fetched_at <= ?7 THEN NULL ELSE cache.fetched_at END
       WHERE cache.retry_at <= ?4 AND (cache.fetched_at IS NULL OR cache.fetched_at <= ?5)`,
    ).bind(connection, resource, token, now, cutoff, hero, now - RECORD_TTL),
    db.prepare(
      `INSERT INTO calls (connection_id, at)
       SELECT ?1, max(?4, coalesce((SELECT max(at) FROM calls WHERE connection_id = ?1), 0) + ${SPACING})
       WHERE ${HELD} RETURNING at`,
    ).bind(connection, resource, token, now),
    // 다른 요청이 사용 중인 예약은 남겨 두고 만료된 기록과 실패 후 방치된 예약을 정리한다.
    db.prepare(
      `DELETE FROM cache WHERE connection_id = ?1 AND resource NOT IN ('roster', ?2)
       AND retry_at <= ?4 AND coalesce(fetched_at, retry_at) <= ?3`,
    ).bind(connection, resource, now - RECORD_TTL, now),
  ]);
  return { token, at: calls?.results[0]?.at ?? null, ocid: heroes?.results[0]?.ocid ?? null };
}

/** 예약하지 못한 이유. 이미 최신 기록이 있어서면 null */
export async function refusal(db: D1Database, connection: string, { resource, cutoff }: Call, now: number): Promise<NexonFailure | null> {
  const row = await db.prepare(
    `SELECT c.blocked_until, r.fetched_at, r.retry_at, (SELECT min(at) FROM calls WHERE connection_id = ?1) AS oldest
     FROM connections c LEFT JOIN cache r ON r.connection_id = c.id AND r.resource = ?2 WHERE c.id = ?1`,
  ).bind(connection, resource).first<{ blocked_until: number; fetched_at: number | null; retry_at: number | null; oldest: number | null }>();
  if (!row) return { code: "unavailable", retryAt: null };
  if (row.fetched_at !== null && row.fetched_at > cutoff) return null;
  if (row.blocked_until > now) return { code: "rate_limited", retryAt: row.blocked_until };
  if ((row.retry_at ?? 0) > now) return { code: "waiting", retryAt: row.retry_at };
  return { code: "quota", retryAt: (row.oldest ?? now) + DAY };
}

/** 연결의 넥슨 키. 없거나 풀 수 없으면 null */
export const credentialOf = async ({ id, mock, credential }: Connection, secret: string | undefined): Promise<string | null> =>
  mock ?? (credential && (await unseal(secret, id, credential)));

/** 예약한 시각까지 기다렸다가 호출한다. 429를 받으면 연결 전체의 호출을 멈춘 뒤 오류를 그대로 던진다. */
export async function fetchNexon(db: D1Database, runtime: Runtime, { id, mock }: Connection, key: string, path: string, start: number): Promise<{ node: unknown; at: number }> {
  const wait = start - runtime.now();
  if (wait > 0) await runtime.sleep(wait);
  const at = runtime.now();
  try {
    return { at, node: await callNexon(mock ? runtime.mock : runtime.transport, key, path, runtime.now) };
  } catch (error) {
    if (error instanceof NexonError && error.code === "rate_limited")
      await db.prepare("UPDATE connections SET blocked_until = max(blocked_until, ?2) WHERE id = ?1").bind(id, error.retryAt).run();
    throw error;
  }
}

export interface Lookup<T> {
  resource: string;
  /** 추적 중인 내 캐릭터에 딸린 조회면 그 캐릭터 */
  hero: string | null;
  path(ocid: string): string;
  parse(node: unknown): T;
  ttl: number;
}

/** 저장된 값이 없거나 만료됐을 때만 조회하는 함수를 만든다. 조회하지 못한 이유는 NexonError로 알린다. */
export function lookups(env: Bindings, runtime: Runtime, connection: Connection) {
  const { DB: db } = env;
  let key: string | null = null;
  return async function load<T>({ resource, hero, path, parse, ttl }: Lookup<T>): Promise<T> {
    const now = runtime.now();
    const call: Call = { resource, cutoff: now - ttl, hero };
    const cached = () =>
      db.prepare("SELECT data FROM cache WHERE connection_id = ? AND resource = ? AND fetched_at > ?").bind(connection.id, resource, call.cutoff).first<string>("data");
    const fresh = await cached();
    if (fresh !== null) return JSON.parse(fresh) as T;
    key ??= await credentialOf(connection, env.KEY_SECRET);
    if (!key) throw new NexonError("credential");
    const slot = await reserve(db, connection.id, call, now);
    if (hero && !slot.ocid) throw new NexonError("not_found");
    if (slot.at === null) {
      const refused = await refusal(db, connection.id, call, now);
      if (refused) throw new NexonError(refused.code, refused.retryAt);
      return JSON.parse((await cached())!) as T;
    }
    const { node, at } = await fetchNexon(db, runtime, connection, key, path(slot.ocid ?? ""), slot.at);
    const data = parse(node);
    await done(db, [connection.id, resource, slot.token], JSON.stringify(data), at).run();
    return data;
  };
}
