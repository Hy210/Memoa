import type { Dashboard, DashboardPatch, PartyChange, RefreshTarget } from "@memoa/contracts";
import { maxParty, RECORD_TTL, type CharacterWeek, type Hero, type Ledger, type Notice, type Sale, type Weekly } from "@memoa/core";
import type { Session } from "./env";

const RECENT = 4;
const recentWeeks = `SELECT DISTINCT week FROM income WHERE connection_id = ?1 ORDER BY week DESC LIMIT ${RECENT}`;

type HeroRow = Hero & { tracked: number };
interface CacheRow { resource: string; data: string; fetched_at: number }
interface IncomeRow { week: string; hero_id: string; fetched_at: number; sales: string }
interface PartyRow { week: string; hero_id: string; boss: string; size: number }

const heroesOf = (db: D1Database, connection: string) =>
  db.prepare("SELECT id, name, world, job, level, account, tracked FROM heroes WHERE connection_id = ?1 AND listed = 1 ORDER BY level DESC, id").bind(connection);

function roster(rows: readonly HeroRow[]): Pick<Dashboard, "heroes" | "tracked"> {
  return {
    heroes: rows.map(({ id, name, world, job, level, account }) => ({ id, name, world, job, level, account })),
    tracked: rows.filter((row) => row.tracked).map((row) => row.id),
  };
}

function ledgerOf(income: readonly IncomeRow[], party: readonly PartyRow[]): Ledger {
  const ledger: Record<string, Record<string, CharacterWeek>> = {};
  for (const row of income) (ledger[row.week] ??= {})[row.hero_id] = { fetchedAt: row.fetched_at, sales: JSON.parse(row.sales) as Sale[], party: {} };
  for (const row of party) {
    const entry = ledger[row.week]?.[row.hero_id];
    if (entry) entry.party[row.boss] = row.size;
  }
  return ledger;
}

/** 저장된 기록 전체. 넥슨을 호출하지 않는다. */
export async function readDashboard(db: D1Database, { connection, device, mock }: Session, now: number): Promise<Dashboard> {
  const result: Dashboard = {
    now, source: null, connected: false, deviceRegistered: mock || device !== null, heroes: [], tracked: [], weeks: {}, events: [], eventsAt: null, ledger: {},
  };
  if (!connection) return result;
  const [heroes, cache, income, party, archive] = await db.batch<unknown>([
    heroesOf(db, connection.id),
    db.prepare("SELECT resource, data, fetched_at FROM cache WHERE connection_id = ?1 AND (resource = 'events' OR resource LIKE 'hero:%') AND data IS NOT NULL AND fetched_at > ?2").bind(connection.id, now - RECORD_TTL),
    db.prepare(`SELECT week, hero_id, fetched_at, sales FROM income WHERE connection_id = ?1 AND week IN (${recentWeeks})`).bind(connection.id),
    db.prepare(`SELECT week, hero_id, boss, size FROM party WHERE connection_id = ?1 AND week IN (${recentWeeks})`).bind(connection.id),
    db.prepare(`SELECT DISTINCT week FROM income WHERE connection_id = ?1 ORDER BY week DESC LIMIT -1 OFFSET ${RECENT}`).bind(connection.id),
  ]);
  for (const { resource, data, fetched_at } of cache!.results as CacheRow[]) {
    if (resource === "events") {
      result.events = JSON.parse(data) as Notice[];
      result.eventsAt = fetched_at;
    } else if (resource.startsWith("hero:")) result.weeks[resource.slice("hero:".length)] = JSON.parse(data) as Weekly;
  }
  return {
    ...result,
    archive: (archive!.results as { week: string }[]).map(row => row.week),
    ...roster(heroes!.results as HeroRow[]),
    source: connection.mock ? "mock" : "nexon",
    connected: connection.mock !== null || connection.credential !== null,
    ledger: ledgerOf(income!.results as IncomeRow[], party!.results as PartyRow[]),
  };
}

export async function readRevenueWeek(db: D1Database, connection: string, week: string, now: number): Promise<DashboardPatch> {
  const [income, party] = await db.batch<unknown>([
    db.prepare("SELECT week, hero_id, fetched_at, sales FROM income WHERE connection_id = ?1 AND week = ?2").bind(connection, week),
    db.prepare("SELECT week, hero_id, boss, size FROM party WHERE connection_id = ?1 AND week = ?2").bind(connection, week),
  ]);
  return { now, ledger: ledgerOf(income!.results as IncomeRow[], party!.results as PartyRow[]) };
}

const ledgerEntry = (db: D1Database, connection: string, week: string, hero: string) => [
  db.prepare("SELECT week, hero_id, fetched_at, sales FROM income WHERE connection_id = ?1 AND week = ?2 AND hero_id = ?3").bind(connection, week, hero),
  db.prepare("SELECT week, hero_id, boss, size FROM party WHERE connection_id = ?1 AND week = ?2 AND hero_id = ?3").bind(connection, week, hero),
];

/** 한 항목의 저장된 기록을 읽는 문장. 저장하는 batch 뒤에 붙이면 DB를 한 번만 오간다. */
export function targetStatements(db: D1Database, connection: string, target: RefreshTarget, week: string): D1PreparedStatement[] {
  if (target.kind === "roster") return [heroesOf(db, connection)];
  const cached = db.prepare("SELECT data, fetched_at FROM cache WHERE connection_id = ?1 AND resource = ?2 AND data IS NOT NULL")
    .bind(connection, target.kind === "hero" ? `hero:${target.id}` : "events");
  return target.kind === "hero" ? [cached, ...ledgerEntry(db, connection, week, target.id)] : [cached];
}

/** targetStatements의 결과를 화면이 합칠 수 있는 모양으로 바꾼다. */
export function targetPatch(target: RefreshTarget, results: readonly D1Result<unknown>[], now: number): DashboardPatch {
  if (target.kind === "roster") return { now, ...roster(results[0]!.results as HeroRow[]) };
  const [cached] = results[0]!.results as CacheRow[];
  const row = cached && cached.fetched_at > now - RECORD_TTL ? cached : undefined;
  if (target.kind === "events") return row ? { now, events: JSON.parse(row.data) as Notice[], eventsAt: row.fetched_at } : { now };
  return {
    now,
    ...(row && { weeks: { [target.id]: JSON.parse(row.data) as Weekly } }),
    ledger: ledgerOf(results[1]!.results as IncomeRow[], results[2]!.results as PartyRow[]),
  };
}

/** 하나라도 보유 명단에 없으면 아무것도 바꾸지 않고 null */
export async function saveTracked(db: D1Database, connection: string, ids: readonly string[], now: number): Promise<DashboardPatch | null> {
  const tracked = [...new Set(ids)];
  const list = JSON.stringify(tracked);
  const known = await db.prepare(
    "SELECT count(*) AS n FROM heroes WHERE connection_id = ?1 AND listed = 1 AND id IN (SELECT value FROM json_each(?2))",
  ).bind(connection, list).first<{ n: number }>();
  if (known?.n !== tracked.length) return null;
  // 바뀐 캐릭터만 쓴다
  await db.batch([
    db.prepare(
      "UPDATE heroes SET tracked = 1 - tracked WHERE connection_id = ?1 AND listed = 1 AND tracked <> (id IN (SELECT value FROM json_each(?2)))",
    ).bind(connection, list),
    db.prepare("DELETE FROM guild_alerts WHERE connection_id = ?1 AND hero_id NOT IN (SELECT value FROM json_each(?2))")
      .bind(connection, list),
  ]);
  return { now, tracked };
}

export async function saveParty(db: D1Database, connection: string, change: PartyChange, now: number): Promise<DashboardPatch | "not_found" | "bad_request"> {
  const { week, heroId, name, size } = change;
  const row = await db.prepare("SELECT sales FROM income WHERE connection_id = ?1 AND week = ?2 AND hero_id = ?3")
    .bind(connection, week, heroId).first<{ sales: string }>();
  const sales = row ? (JSON.parse(row.sales) as Sale[]) : [];
  if (!sales.some((sale) => sale.name === name)) return "not_found";
  if (size < 1 || size > maxParty(name)) return "bad_request";
  const [, income, party] = await db.batch<unknown>([
    db.prepare(
      `INSERT INTO party (connection_id, week, hero_id, boss, size) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (connection_id, week, hero_id, boss) DO UPDATE SET size = excluded.size`,
    ).bind(connection, week, heroId, name, size),
    ...ledgerEntry(db, connection, week, heroId),
  ]);
  return { now, ledger: ledgerOf(income!.results as IncomeRow[], party!.results as PartyRow[]) };
}
