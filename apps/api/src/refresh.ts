import type { FailureCode, RefreshOutcome, RefreshPlan, RefreshResult, RefreshTarget } from "@memoa/contracts";
import { InvalidResponseError, isAway, isFresh, keepPast, parseEvents, parseHeroes, parseSchedule, recordSales, splitName, staleBefore, weekOf, type Hero, type PastBosses, type Sale, type Weekly } from "@memoa/core";
import { credentialOf, done, fetchNexon, HELD, refusal, reserve, RETRY, type Call, type Held } from "./calls";
import { targetPatch, targetStatements } from "./dashboard";
import type { Connection, Runtime } from "./env";
import { NexonError, PATHS } from "./nexon";

const REFRESH_ALL = 2 * 60_000;

/** 한 항목의 문제라 다른 항목은 계속 조회해도 되는 실패 */
const LOCAL: readonly FailureCode[] = ["waiting", "not_found", "invalid_response", "preparing"];

const failed = (code: FailureCode, retryAt: number | null = null): RefreshOutcome =>
  ({ status: "failed", code, retryAt, stop: !LOCAL.includes(code) });

const resourceOf = (target: RefreshTarget) => (target.kind === "hero" ? `hero:${target.id}` : target.kind);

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

/** 조회하지 않았거나 실패했을 때 이전 기록을 읽는다. */
async function stored(db: D1Database, connection: string, target: RefreshTarget, outcome: RefreshOutcome, now: number): Promise<RefreshResult> {
  return { outcome, patch: targetPatch(target, await db.batch(targetStatements(db, connection, target, weekOf(now))), now) };
}

/** 외부 호출은 요청 하나에 최대 한 번이다. 고르지 않은 캐릭터나 남의 ID면 null */
export async function refresh(db: D1Database, connection: Connection, target: RefreshTarget, runtime: Runtime, secret: string | undefined): Promise<RefreshResult | null> {
  const { id } = connection;
  const asked = runtime.now();
  const giveUp = (outcome: RefreshOutcome) => stored(db, id, target, outcome, runtime.now());
  const key = await credentialOf(connection, secret);
  if (!key) return giveUp(failed("credential"));

  const call: Call = { resource: resourceOf(target), cutoff: staleBefore(target.kind, asked), hero: target.kind === "hero" ? target.id : null };
  const slot = await reserve(db, id, call, asked);
  if (call.hero !== null && slot.ocid === null) return null;
  if (slot.at === null) {
    const refused = await refusal(db, id, call, asked);
    return giveUp(refused ? failed(refused.code, refused.retryAt) : { status: "cached" });
  }

  let at: number;
  const held: Held = [id, call.resource, slot.token];
  const path = target.kind === "hero" ? PATHS.schedule(slot.ocid!) : PATHS[target.kind];
  let writes: D1PreparedStatement[];
  try {
    const answer = await fetchNexon(db, runtime, connection, key, path, slot.at);
    const { node } = answer;
    at = answer.at;
    if (target.kind === "roster") writes = rosterStatements(db, held, parseHeroes(node, (ocid) => ocid), at);
    else if (target.kind === "events") writes = [done(db, held, JSON.stringify(parseEvents(node)), at)];
    // 초기화 시각에 걸친 응답은 어느 주의 기록인지 알 수 없어 버린다
    else if (weekOf(at) !== weekOf(runtime.now())) return giveUp(failed("waiting", asked + RETRY));
    else writes = heroStatements(db, held, target.id, await withPast(db, held, target.id, { ...parseSchedule(node), fetchedAt: at }));
  } catch (error) {
    if (error instanceof InvalidResponseError) return giveUp(failed("invalid_response", asked + RETRY));
    if (!(error instanceof NexonError)) throw error;
    return giveUp(failed(error.code, error.retryAt ?? asked + RETRY));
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
