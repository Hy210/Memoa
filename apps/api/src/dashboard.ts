import type { Dashboard, DashboardPatch, PartyChange, RefreshTarget } from "@memoa/contracts";
import { maxParty, weekOf, type CharacterWeek, type Hero, type Ledger, type Notice, type Sale, type Weekly } from "@memoa/core";
import type { Session } from "./env";
import { KEEP } from "./refresh";

type HeroRow = Hero & { tracked: number };
interface CacheRow { resource: string; data: string; fetched_at: number }
interface IncomeRow { week: string; hero_id: string; fetched_at: number; sales: string }
interface PartyRow { week: string; hero_id: string; boss: string; size: number }

const heroesOf = (db: D1Database, connection: string) =>
  db.prepare("SELECT id, name, world, job, level, tracked FROM heroes WHERE connection_id = ?1 AND listed = 1 ORDER BY level DESC, id").bind(connection);

function roster(rows: readonly HeroRow[]): Pick<Dashboard, "heroes" | "tracked"> {
  return {
    heroes: rows.map(({ tracked: _, ...hero }) => hero),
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
  const [heroes, cache, income, party] = await db.batch<unknown>([
    heroesOf(db, connection.id),
    db.prepare("SELECT resource, data, fetched_at FROM cache WHERE connection_id = ?1 AND data IS NOT NULL AND fetched_at > ?2").bind(connection.id, now - KEEP),
    db.prepare("SELECT week, hero_id, fetched_at, sales FROM income WHERE connection_id = ?1").bind(connection.id),
    db.prepare("SELECT week, hero_id, boss, size FROM party WHERE connection_id = ?1").bind(connection.id),
  ]);
  for (const { resource, data, fetched_at } of cache!.results as CacheRow[]) {
    if (resource === "events") {
      result.events = JSON.parse(data) as Notice[];
      result.eventsAt = fetched_at;
    } else result.weeks[resource.slice("hero:".length)] = JSON.parse(data) as Weekly;
  }
  return {
    ...result,
    ...roster(heroes!.results as HeroRow[]),
    source: connection.mock ? "mock" : "nexon",
    connected: connection.mock !== null || connection.credential !== null,
    ledger: ledgerOf(income!.results as IncomeRow[], party!.results as PartyRow[]),
  };
}

const ledgerEntry = (db: D1Database, connection: string, week: string, hero: string) => [
  db.prepare("SELECT week, hero_id, fetched_at, sales FROM income WHERE connection_id = ?1 AND week = ?2 AND hero_id = ?3").bind(connection, week, hero),
  db.prepare("SELECT week, hero_id, boss, size FROM party WHERE connection_id = ?1 AND week = ?2 AND hero_id = ?3").bind(connection, week, hero),
];

/** 방금 조회한 항목만 읽는다. */
export async function readTarget(db: D1Database, connection: string, target: RefreshTarget, now: number): Promise<DashboardPatch> {
  if (target.kind === "roster") return { now, ...roster((await heroesOf(db, connection).all<HeroRow>()).results) };
  const cached = (resource: string) =>
    db.prepare("SELECT data, fetched_at FROM cache WHERE connection_id = ?1 AND resource = ?2 AND data IS NOT NULL").bind(connection, resource);
  if (target.kind === "events") {
    const row = await cached("events").first<CacheRow>();
    return row ? { now, events: JSON.parse(row.data) as Notice[], eventsAt: row.fetched_at } : { now };
  }
  const [cache, income, party] = await db.batch<unknown>([cached(`hero:${target.id}`), ...ledgerEntry(db, connection, weekOf(now), target.id)]);
  const [row] = cache!.results as CacheRow[];
  return {
    now,
    ...(row && { weeks: { [target.id]: JSON.parse(row.data) as Weekly } }),
    ledger: ledgerOf(income!.results as IncomeRow[], party!.results as PartyRow[]),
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
  await db.prepare(
    "UPDATE heroes SET tracked = 1 - tracked WHERE connection_id = ?1 AND listed = 1 AND tracked <> (id IN (SELECT value FROM json_each(?2)))",
  ).bind(connection, list).run();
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
