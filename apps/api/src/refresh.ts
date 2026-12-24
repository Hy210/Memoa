import type { FailureCode, RefreshOutcome, RefreshPlan, RefreshResult, RefreshTarget } from "@memoa/contracts";
import { RECORD_TTL, InvalidResponseError, isAway, isFresh, keepPast, parseEvents, parseHeroes, parseSchedule, recordSales, splitName, staleBefore, weekOf, type Hero, type PastBosses, type Sale, type Weekly } from "@memoa/core";
import { targetPatch, targetStatements } from "./dashboard";
import type { Connection, Runtime } from "./env";
import { callNexon, NexonError, PATHS } from "./nexon";
import { unseal } from "./vault";

const DAY = 86_400_000;
export const DAILY_LIMIT = 800;
const SPACING = 350;
const RETRY = 60_000;
const REFRESH_ALL = 2 * 60_000;

/** 한 항목의 문제라 다른 항목은 계속 조회해도 되는 실패 */
const LOCAL: readonly FailureCode[] = ["waiting", "not_found", "invalid_response", "preparing"];

const failed = (code: FailureCode, retryAt: number | null = null): RefreshOutcome =>
  ({ status: "failed", code, retryAt, stop: !LOCAL.includes(code) });

const resourceOf = (target: RefreshTarget) => (target.kind === "hero" ? `hero:${target.id}` : target.kind);

/** 이 예약이 아직 유효할 때만 저장한다. 늦게 온 응답이나 해제된 연결의 응답은 버린다. */
const HELD = "EXISTS (SELECT 1 FROM cache WHERE connection_id = ?1 AND resource = ?2 AND reservation = ?3)";

type Held = readonly [connection: string, resource: string, token: string];

export const done = (db: D1Database, held: Held, data: string | null, at: number) =>
  db.prepare("UPDATE cache SET data = ?4, fetched_at = ?5, retry_at = 0 WHERE connection_id = ?1 AND resource = ?2 AND reservation = ?3")
    .bind(...held, data, at);

/** heroes의 id는 넥슨 ocid다. 처음 보는 캐릭터에는 내부 ID를 만들고, 달라진 행만 쓴다. */
export function rosterStatements(db: D1Database, held: Held, heroes: readonly Hero[], at: number) {
  const list = JSON.stringify(heroes);
  return [
    db.prepare(
      `INSERT INTO heroes (connection_id, id, ocid, name, world, job, level, account, listed_at)
       SELECT ?1, lower(hex(randomblob(16))), value ->> 'id', value ->> 'name', value ->> 'world', value ->> 'job', value ->> 'level', value ->> 'account', ?5
       FROM json_each(?4) WHERE ${HELD}
       ON CONFLICT (connection_id, ocid) DO UPDATE SET
         name = excluded.name, world = excluded.world, job = excluded.job, level = excluded.level, account = excluded.account, listed_at = excluded.listed_at, listed = 1
       WHERE listed = 0 OR (name, world, job, level, account) IS NOT (excluded.name, excluded.world, excluded.job, excluded.level, excluded.account)`,
    ).bind(...held, list, at),
    db.prepare(
      `UPDATE heroes SET listed = 0
       WHERE connection_id = ?1 AND listed = 1 AND ocid NOT IN (SELECT value ->> 'id' FROM json_each(?4)) AND ${HELD}`,
    ).bind(...held, list),
    done(db, held, null, at),
  ];
}

function heroStatements(db: D1Database, held: Held, hero: string, weekly: Weekly) {
  const week = weekOf(weekly.fetchedAt);
  const sales = recordSales({}, hero, weekly, weekly.fetchedAt)[week]?.[hero]?.sales ?? [];
  return [
    // 새 주의 첫 기록이면 가장 최근 지난 기록의 파티 인원을 복사한다. core의 inheritedParty와 같은 규칙이다
    db.prepare(
      `INSERT INTO party (connection_id, week, hero_id, boss, size)
       SELECT connection_id, ?4, hero_id, boss, size FROM party
       WHERE connection_id = ?1 AND hero_id = ?5
         AND week = (SELECT max(week) FROM income WHERE connection_id = ?1 AND hero_id = ?5 AND week < ?4)
         AND NOT EXISTS (SELECT 1 FROM income WHERE connection_id = ?1 AND week = ?4 AND hero_id = ?5)
         AND ${HELD}
       ON CONFLICT DO NOTHING`,
    ).bind(...held, week, hero),
    db.prepare(
      `INSERT INTO income (connection_id, week, hero_id, fetched_at, sales)
       SELECT ?1, ?4, ?5, ?6, ?7 WHERE ${HELD}
       ON CONFLICT (connection_id, week, hero_id) DO UPDATE SET fetched_at = excluded.fetched_at, sales = excluded.sales
       WHERE excluded.fetched_at >= income.fetched_at`,
    ).bind(...held, week, hero, weekly.fetchedAt, JSON.stringify(sales)),
    done(db, held, JSON.stringify(weekly), weekly.fetchedAt),
  ];
}

/** 접속 전에 온 빈 목록에 보탤 이전 기록. 이전 조회가 없으면 마지막 수익 기록의 보스 이름을 쓴다. */
async function withPast(db: D1Database, [connection, resource]: Held, hero: string, weekly: Weekly): Promise<Weekly> {
  if (!isAway(weekly)) return weekly;
  const [cached, income] = await db.batch<unknown>([
    db.prepare("SELECT data FROM cache WHERE connection_id = ?1 AND resource = ?2 AND data IS NOT NULL").bind(connection, resource),
    db.prepare("SELECT week, sales FROM income WHERE connection_id = ?1 AND hero_id = ?2 AND week < ?3 AND sales <> '[]' ORDER BY week DESC LIMIT 1")
      .bind(connection, hero, weekOf(weekly.fetchedAt)),
  ]);
  const [prior] = cached!.results as { data: string }[];
  const [last] = income!.results as { week: string; sales: string }[];
  const fallback: PastBosses | undefined = last && { week: last.week, bosses: (JSON.parse(last.sales) as Sale[]).map(({ name }) => ({ name, ...splitName(name) })) };
  return keepPast(weekly, prior && (JSON.parse(prior.data) as Weekly), fallback);
}

/**
 * 캐시 만료, 429 대기, 24시간 한도, 같은 항목의 중복을 한 트랜잭션에서 확인하고 호출 한 건을 예약한다.
 * 호출 시각은 연결 전체에서 350ms 이상 떨어지게 잡는다.
 */
export async function reserve(db: D1Database, connection: string, target: RefreshTarget, now: number, resource = resourceOf(target), cutoff = staleBefore(target.kind, now)) {
  const token = crypto.randomUUID();
  const hero = target.kind === "hero" ? target.id : null;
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
  const at = calls?.results[0]?.at;
  return { resource, token, at: at ?? null, ocid: heroes?.results[0]?.ocid ?? null };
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

/** 조회하지 않았거나 실패했을 때 이전 기록을 읽는다. */
async function stored(db: D1Database, connection: string, target: RefreshTarget, outcome: RefreshOutcome, now: number): Promise<RefreshResult> {
  return { outcome, patch: targetPatch(target, await db.batch(targetStatements(db, connection, target, weekOf(now))), now) };
}

/** 외부 호출은 요청 하나에 최대 한 번이다. 고르지 않은 캐릭터나 남의 ID면 null */
export async function refresh(db: D1Database, connection: Connection, target: RefreshTarget, runtime: Runtime, secret: string | undefined): Promise<RefreshResult | null> {
  const { id, mock } = connection;
  const asked = runtime.now();
  const giveUp = (outcome: RefreshOutcome) => stored(db, id, target, outcome, runtime.now());
  const key = mock ?? (connection.credential && (await unseal(secret, id, connection.credential)));
  if (!key) return giveUp(failed("credential"));

  const slot = await reserve(db, id, target, asked);
  if (target.kind === "hero" && slot.ocid === null) return null;
  if (slot.at === null) return giveUp(await refusal(db, id, target, asked));
  if (slot.at > asked) await runtime.sleep(slot.at - asked);

  const at = runtime.now();
  const held: Held = [id, slot.resource, slot.token];
  const path = target.kind === "hero" ? PATHS.schedule(slot.ocid!) : PATHS[target.kind];
  let writes: D1PreparedStatement[];
  try {
    const node = await callNexon(mock ? runtime.mock : runtime.transport, key, path, runtime.now);
    if (target.kind === "roster") writes = rosterStatements(db, held, parseHeroes(node, (ocid) => ocid), at);
    else if (target.kind === "events") writes = [done(db, held, JSON.stringify(parseEvents(node)), at)];
    // 초기화 시각에 걸친 응답은 어느 주의 기록인지 알 수 없어 버린다
    else if (weekOf(at) !== weekOf(runtime.now())) return giveUp(failed("waiting", asked + RETRY));
    else writes = heroStatements(db, held, target.id, await withPast(db, held, target.id, { ...parseSchedule(node), fetchedAt: at }));
  } catch (error) {
    if (error instanceof InvalidResponseError) return giveUp(failed("invalid_response", asked + RETRY));
    if (!(error instanceof NexonError)) throw error;
    if (error.code !== "rate_limited") return giveUp(failed(error.code, asked + RETRY));
    await db.prepare("UPDATE connections SET blocked_until = max(blocked_until, ?2) WHERE id = ?1").bind(id, error.retryAt).run();
    return giveUp(failed("rate_limited", error.retryAt));
  }
  const results = await db.batch([...writes, ...targetStatements(db, id, target, weekOf(at))]);
  return { outcome: { status: "updated" }, patch: targetPatch(target, results.slice(writes.length), runtime.now()) };
}

/** 만료된 항목만 고르고 2분 대기를 시작한다. 여기서는 넥슨을 호출하지 않는다. */
export async function planAll(db: D1Database, connection: Connection, now: number): Promise<RefreshPlan> {
  const [cache, heroes] = await db.batch<unknown>([
    db.prepare("SELECT resource, fetched_at FROM cache WHERE connection_id = ?1 AND (resource IN ('roster','events') OR resource LIKE 'hero:%')").bind(connection.id),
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
