import type { Dashboard, PartyChange } from "@memoa/contracts";
import { maxParty, type CharacterWeek, type Hero, type Notice, type Sale, type Weekly } from "@memoa/core";
import type { Session } from "./env";
import { KEEP, LISTED } from "./refresh";

/** 저장된 기록만 읽는다. week를 주면 수익은 그 주만 담는다. */
export async function readDashboard(db: D1Database, { connection, device, mock }: Session, now: number, week: string | null = null): Promise<Dashboard> {
  const result: Dashboard = { now, source: null, connected: false, deviceRegistered: mock || device !== null, heroes: [], tracked: [], weeks: {}, events: [], eventsAt: null, ledger: {}, ledgerWeek: connection && week };
  if (!connection) return result;
  result.source = connection.mock ? "mock" : "nexon";
  result.connected = connection.mock !== null || connection.credential !== null;
  const query = (sql: string) => db.prepare(sql).bind(connection.id);
  const weekly = (sql: string) => (week === null ? query(sql) : db.prepare(`${sql} AND week = ?2`).bind(connection.id, week));
  const [heroes, cache, income, party] = await db.batch<Record<string, unknown>>([
    query(`SELECT id, name, world, job, level, tracked FROM heroes WHERE connection_id = ?1 AND ${LISTED} ORDER BY level DESC, id`),
    db.prepare("SELECT resource, data, fetched_at FROM cache WHERE connection_id = ?1 AND data IS NOT NULL AND fetched_at > ?2").bind(connection.id, now - KEEP),
    weekly("SELECT week, hero_id, fetched_at, sales FROM income WHERE connection_id = ?1"),
    weekly("SELECT week, hero_id, boss, size FROM party WHERE connection_id = ?1"),
  ]);
  for (const { tracked, ...hero } of heroes!.results as unknown as (Hero & { tracked: number })[]) {
    result.heroes.push(hero);
    if (tracked) result.tracked.push(hero.id);
  }
  for (const { resource, data, fetched_at } of cache!.results as { resource: string; data: string; fetched_at: number }[]) {
    if (resource === "events") {
      result.events = JSON.parse(data) as Notice[];
      result.eventsAt = fetched_at;
    } else result.weeks[resource.slice("hero:".length)] = JSON.parse(data) as Weekly;
  }
  const ledger: Record<string, Record<string, CharacterWeek>> = {};
  for (const row of income!.results as { week: string; hero_id: string; fetched_at: number; sales: string }[])
    (ledger[row.week] ??= {})[row.hero_id] = { fetchedAt: row.fetched_at, sales: JSON.parse(row.sales) as Sale[], party: {} };
  for (const row of party!.results as { week: string; hero_id: string; boss: string; size: number }[]) {
    const entry = ledger[row.week]?.[row.hero_id];
    if (entry) entry.party[row.boss] = row.size;
  }
  return { ...result, ledger };
}

/** 하나라도 보유 명단에 없으면 아무것도 바꾸지 않고 false */
export async function saveTracked(db: D1Database, connection: string, ids: readonly string[]): Promise<boolean> {
  const list = JSON.stringify([...new Set(ids)]);
  const known = await db.prepare(
    `SELECT count(*) AS n FROM heroes WHERE connection_id = ?1 AND id IN (SELECT value FROM json_each(?2)) AND ${LISTED}`,
  ).bind(connection, list).first<{ n: number }>();
  if (known?.n !== new Set(ids).size) return false;
  await db.prepare(`UPDATE heroes SET tracked = id IN (SELECT value FROM json_each(?2)) WHERE connection_id = ?1 AND ${LISTED}`)
    .bind(connection, list).run();
  return true;
}

export async function saveParty(db: D1Database, connection: string, change: PartyChange): Promise<"ok" | "not_found" | "bad_request"> {
  const row = await db.prepare("SELECT sales FROM income WHERE connection_id = ?1 AND week = ?2 AND hero_id = ?3")
    .bind(connection, change.week, change.heroId).first<{ sales: string }>();
  const sales = row ? (JSON.parse(row.sales) as Sale[]) : [];
  if (!sales.some((sale) => sale.name === change.name)) return "not_found";
  if (change.size < 1 || change.size > maxParty(change.name)) return "bad_request";
  await db.prepare(
    `INSERT INTO party (connection_id, week, hero_id, boss, size) VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT (connection_id, week, hero_id, boss) DO UPDATE SET size = excluded.size`,
  ).bind(connection, change.week, change.heroId, change.name, change.size).run();
  return "ok";
}
