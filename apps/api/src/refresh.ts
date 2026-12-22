import type { FailureCode, RefreshOutcome, RefreshPlan, RefreshTarget } from "@memoa/contracts";
import { InvalidResponseError, isFresh, parseEvents, parseHeroes, parseSchedule, recordSales, staleBefore, weekOf, type Hero } from "@memoa/core";
import type { Connection, Runtime } from "./env";
import { callNexon, NexonError, PATHS } from "./nexon";
import { unseal } from "./vault";

const DAY = 86_400_000;
export const DAILY_LIMIT = 800;
const SPACING = 350;
const RETRY = 60_000;
const REFRESH_ALL = 2 * 60_000;
/** 넥슨에서 받은 기록은 30일 안에 갱신하거나 지워야 한다 */
export const KEEP = 30 * DAY;

/** 한 항목의 문제라 다른 항목은 계속 조회해도 되는 실패 */
const LOCAL: readonly FailureCode[] = ["waiting", "not_found", "invalid_response", "preparing"];

const failed = (code: FailureCode, retryAt: number | null = null): RefreshOutcome =>
  ({ status: "failed", code, retryAt, stop: !LOCAL.includes(code) });

const resourceOf = (target: RefreshTarget) => (target.kind === "hero" ? `hero:${target.id}` : target.kind);

/** 이 예약이 아직 유효할 때만 저장한다. 늦게 온 응답이나 해제된 연결의 응답은 버린다. */
const HELD = "EXISTS (SELECT 1 FROM cache WHERE connection_id = ?1 AND resource = ?2 AND reservation = ?3)";

type Held = readonly [connection: string, resource: string, token: string];

const done = (db: D1Database, held: Held, data: string | null, at: number) =>
  db.prepare("UPDATE cache SET data = ?4, fetched_at = ?5, retry_at = 0 WHERE connection_id = ?1 AND resource = ?2 AND reservation = ?3")
    .bind(...held, data, at);

/** heroes의 id는 넥슨 ocid다. 처음 보는 캐릭터에는 내부 ID를 만들고, 달라진 행만 쓴다. */
export function rosterStatements(db: D1Database, held: Held, heroes: readonly Hero[], at: number) {
  const list = JSON.stringify(heroes);
  return [
    db.prepare(
      `INSERT INTO heroes (connection_id, id, ocid, name, world, job, level, listed_at)
       SELECT ?1, lower(hex(randomblob(16))), value ->> 'id', value ->> 'name', value ->> 'world', value ->> 'job', value ->> 'level', ?5
       FROM json_each(?4) WHERE ${HELD}
       ON CONFLICT (connection_id, ocid) DO UPDATE SET
         name = excluded.name, world = excluded.world, job = excluded.job, level = excluded.level, listed_at = excluded.listed_at, listed = 1
       WHERE listed = 0 OR (name, world, job, level) IS NOT (excluded.name, excluded.world, excluded.job, excluded.level)`,
    ).bind(...held, list, at),
    db.prepare(
      `UPDATE heroes SET listed = 0
       WHERE connection_id = ?1 AND listed = 1 AND ocid NOT IN (SELECT value ->> 'id' FROM json_each(?4)) AND ${HELD}`,
    ).bind(...held, list),
    done(db, held, null, at),
  ];
}

/**
 * 캐시 만료, 429 대기, 24시간 한도, 같은 항목의 중복을 한 트랜잭션에서 확인하고 호출 한 건을 예약한다.
 * 호출 시각은 연결 전체에서 350ms 이상 떨어지게 잡는다.
 */
async function reserve(db: D1Database, connection: string, target: RefreshTarget, now: number) {
  const resource = resourceOf(target);
  const token = crypto.randomUUID();
  const results = await db.batch<{ at: number }>([
    db.prepare("DELETE FROM calls WHERE connection_id = ?1 AND at <= ?2").bind(connection, now - DAY),
    db.prepare(
      `INSERT INTO cache (connection_id, resource, reservation, retry_at)
       SELECT id, ?2, ?3, ?4 + ${RETRY} FROM connections
       WHERE id = ?1 AND blocked_until <= ?4
         AND (SELECT count(*) FROM calls WHERE connection_id = ?1) < ${DAILY_LIMIT}
       ON CONFLICT (connection_id, resource) DO UPDATE SET reservation = excluded.reservation, retry_at = excluded.retry_at
       WHERE cache.retry_at <= ?4 AND (cache.fetched_at IS NULL OR cache.fetched_at <= ?5)`,
    ).bind(connection, resource, token, now, staleBefore(target.kind, now)),
    db.prepare(
      `INSERT INTO calls (connection_id, at)
       SELECT ?1, max(?4, coalesce((SELECT max(at) FROM calls WHERE connection_id = ?1), 0) + ${SPACING})
       WHERE ${HELD} RETURNING at`,
    ).bind(connection, resource, token, now),
    db.prepare("DELETE FROM cache WHERE connection_id = ?1 AND resource NOT IN ('roster', ?2) AND fetched_at <= ?3").bind(connection, resource, now - KEEP),
  ]);
  const slot = results[2]?.results[0];
  return slot ? { resource, token, at: slot.at } : null;
}

/** 예약하지 못한 이유 */
async function refusal(db: D1Database, connection: string, target: RefreshTarget, now: number): Promise<RefreshOutcome> {
  const row = await db.prepare(
    `SELECT c.blocked_until, r.fetched_at, r.retry_at, (SELECT min(at) FROM calls WHERE connection_id = ?1) AS oldest
     FROM connections c LEFT JOIN cache r ON r.connection_id = c.id AND r.resource = ?2 WHERE c.id = ?1`,
  ).bind(connection, resourceOf(target)).first<{ blocked_until: number; fetched_at: number | null; retry_at: number | null; oldest: number | null }>();
  if (!row) return failed("unavailable");
  if (isFresh(target.kind, row.fetched_at, now)) return { status: "cached" };
  if (row.blocked_until > now) return failed("rate_limited", row.blocked_until);
  if ((row.retry_at ?? 0) > now) return failed("waiting", row.retry_at);
  return failed("quota", (row.oldest ?? now) + DAY);
}

/** 외부 호출은 요청 하나에 최대 한 번이다. 추적하지 않는 캐릭터나 남의 ID면 null */
export async function refresh(db: D1Database, connection: Connection, target: RefreshTarget, runtime: Runtime, secret: string | undefined): Promise<RefreshOutcome | null> {
  let path: string = target.kind === "roster" ? PATHS.roster : PATHS.events;
  if (target.kind === "hero") {
    const hero = await db.prepare("SELECT ocid FROM heroes WHERE connection_id = ?1 AND id = ?2 AND tracked = 1")
      .bind(connection.id, target.id).first<{ ocid: string }>();
    if (!hero) return null;
    path = PATHS.schedule(hero.ocid);
  }

  const { mock } = connection;
  const key = mock ?? (connection.credential && (await unseal(secret, connection.id, connection.credential)));
  if (!key) return failed("credential");

  const asked = runtime.now();
  const slot = await reserve(db, connection.id, target, asked);
  if (!slot) return refusal(db, connection.id, target, asked);
  if (slot.at > asked) await runtime.sleep(slot.at - asked);

  const at = runtime.now();
  const held = [connection.id, slot.resource, slot.token] as const;
  try {
    const node = await callNexon(mock ? runtime.mock : runtime.transport, key, path, runtime.now);
    if (target.kind === "roster") {
      await db.batch(rosterStatements(db, held, parseHeroes(node, (ocid) => ocid), at));
    } else if (target.kind === "events") {
      await done(db, held, JSON.stringify(parseEvents(node)), at).run();
    } else {
      // 초기화 시각에 걸친 응답은 어느 주의 기록인지 알 수 없어 버린다
      if (weekOf(at) !== weekOf(runtime.now())) return failed("waiting", asked + RETRY);
      const weekly = { ...parseSchedule(node), fetchedAt: at };
      const week = weekOf(at);
      const sales = recordSales({}, target.id, weekly, at)[week]?.[target.id]?.sales ?? [];
      await db.batch([
        db.prepare(
          `INSERT INTO income (connection_id, week, hero_id, fetched_at, sales)
           SELECT ?1, ?4, ?5, ?6, ?7 WHERE ${HELD}
           ON CONFLICT (connection_id, week, hero_id) DO UPDATE SET fetched_at = excluded.fetched_at, sales = excluded.sales
           WHERE excluded.fetched_at >= income.fetched_at`,
        ).bind(...held, week, target.id, at, JSON.stringify(sales)),
        done(db, held, JSON.stringify(weekly), at),
      ]);
    }
    return { status: "updated" };
  } catch (error) {
    if (error instanceof InvalidResponseError) return failed("invalid_response", asked + RETRY);
    if (!(error instanceof NexonError)) throw error;
    if (error.code !== "rate_limited") return failed(error.code, asked + RETRY);
    await db.prepare("UPDATE connections SET blocked_until = max(blocked_until, ?2) WHERE id = ?1").bind(connection.id, error.retryAt).run();
    return failed("rate_limited", error.retryAt);
  }
}

/** 만료된 항목만 고르고 2분 대기를 시작한다. 여기서는 넥슨을 호출하지 않는다. */
export async function planAll(db: D1Database, connection: Connection, now: number): Promise<RefreshPlan> {
  const [cache, heroes] = await db.batch<unknown>([
    db.prepare("SELECT resource, fetched_at FROM cache WHERE connection_id = ?1").bind(connection.id),
    db.prepare("SELECT id FROM heroes WHERE connection_id = ?1 AND tracked = 1 AND listed = 1 ORDER BY level DESC, id").bind(connection.id),
  ]);
  const at = new Map((cache!.results as { resource: string; fetched_at: number | null }[]).map((row) => [row.resource, row.fetched_at]));
  const all: RefreshTarget[] = [{ kind: "roster" }, { kind: "events" }, ...(heroes!.results as { id: string }[]).map(({ id }) => ({ kind: "hero" as const, id }))];
  const targets = all.filter((target) => !isFresh(target.kind, at.get(resourceOf(target)), now));
  if (targets.length === 0) return { targets, retryAt: null };
  const started = await db.prepare(
    `UPDATE connections SET refresh_at = ?2 + ${REFRESH_ALL} WHERE id = ?1 AND refresh_at <= ?2 AND blocked_until <= ?2 RETURNING id`,
  ).bind(connection.id, now).first();
  if (started) return { targets, retryAt: null };
  const wait = await db.prepare("SELECT max(refresh_at, blocked_until) AS at FROM connections WHERE id = ?1").bind(connection.id).first<{ at: number }>();
  return { targets: [], retryAt: wait?.at ?? null };
}
