import type { ConnectOutcome } from "@memoa/contracts";
import { InvalidResponseError, parseHeroes, type Hero } from "@memoa/core";
import { OWNER } from "./code";
import type { Connection, Runtime } from "./env";
import { callNexon, NexonError, PATHS } from "./nexon";
import { rosterStatements } from "./refresh";
import { seal } from "./vault";
import { expireReports } from "./report";

/** 앞뒤 공백을 뺀 키. HTTP 헤더에 넣을 수 있는 값인지만 본다. 키 형식은 넥슨이 바꿀 수 있다. */
export function keyOf({ key }: Record<string, unknown>): string | null {
  const trimmed = typeof key === "string" ? key.trim() : "";
  return /^[\x21-\x7e]{16,512}$/.test(trimmed) ? trimmed : null;
}

type Failed = Extract<ConnectOutcome, { status: "failed" }>;

/** 키로 명단을 조회한다. heroes의 id는 ocid다. */
async function verify(runtime: Runtime, key: string): Promise<{ heroes: Hero[]; at: number } | Failed> {
  const at = runtime.now();
  try {
    return { at, heroes: parseHeroes(await callNexon(runtime.transport, key, PATHS.roster, runtime.now), (ocid) => ocid) };
  } catch (error) {
    if (error instanceof NexonError) return { status: "failed", code: error.code, retryAt: error.retryAt };
    if (error instanceof InvalidResponseError) return { status: "failed", code: "invalid_response", retryAt: null };
    throw error;
  }
}

/** 저장된 명단과 같은 캐릭터가 하나라도 있으면 같은 넥슨 계정이다. 저장된 명단이 없으면 null */
async function sameAccount(db: D1Database, connection: string, heroes: readonly Hero[]): Promise<boolean | null> {
  const row = await db.prepare(
    "SELECT count(*) AS total, coalesce(sum(ocid IN (SELECT value FROM json_each(?2))), 0) AS shared FROM heroes WHERE connection_id = ?1",
  ).bind(connection, JSON.stringify(heroes.map((hero) => hero.id))).first<{ total: number; shared: number }>();
  return row && row.total > 0 ? row.shared > 0 : null;
}

async function store(db: D1Database, secret: string, user: string, id: string, key: string, heroes: readonly Hero[], at: number, discard: string | null) {
  const token = crypto.randomUUID();
  await db.batch([
    ...(discard ? [expireReports(db, discard), db.prepare("DELETE FROM connections WHERE id = ?1").bind(discard)] : []),
    db.prepare("INSERT INTO users (id) VALUES (?1) ON CONFLICT DO NOTHING").bind(user),
    db.prepare(
      `INSERT INTO connections (id, user_id, credential) VALUES (?1, ?2, ?3)
       ON CONFLICT (id) DO UPDATE SET credential = excluded.credential, blocked_until = 0`,
    ).bind(id, user, await seal(secret, id, key)),
    db.prepare("INSERT INTO calls (connection_id, at) VALUES (?1, ?2)").bind(id, at),
    db.prepare(
      `INSERT INTO cache (connection_id, resource, reservation, retry_at) VALUES (?1, 'roster', ?2, 0)
       ON CONFLICT (connection_id, resource) DO UPDATE SET reservation = excluded.reservation`,
    ).bind(id, token),
    ...rosterStatements(db, [id, "roster", token], heroes, at),
  ]);
}

/**
 * 로그인한 사용자의 연결을 바꾼다. 명단 조회에 성공한 뒤에만 키를 암호화해 저장하고, 실패하면 기존 연결을 그대로 둔다.
 * 같은 캐릭터가 하나도 없으면 다른 계정으로 보고, replace일 때만 이전 기록을 지우고 바꾼다.
 */
export async function connect(
  db: D1Database, runtime: Runtime, secret: string, user: string, current: Connection | null, key: string, replace: boolean,
): Promise<ConnectOutcome> {
  const found = await verify(runtime, key);
  if ("status" in found) return found;
  if (found.heroes.length === 0) return { status: "no_characters" };
  const other = current !== null && (await sameAccount(db, current.id, found.heroes)) === false;
  if (other && !replace) return { status: "different_account" };
  const id = current && !other ? current.id : crypto.randomUUID();
  await store(db, secret, user, id, key, found.heroes, found.at, other ? current.id : null);
  return { status: "connected" };
}

const WINDOW = 10 * 60_000;
export const ENTRY_LIMIT = 10;

/** 로그인 전에 키를 확인할 수 있는 횟수를 센다. 넘으면 다시 시도할 수 있는 시각 */
async function countAttempt(db: D1Database, now: number): Promise<number | null> {
  const [, added, oldest] = await db.batch<{ at: number }>([
    db.prepare("DELETE FROM attempts WHERE at <= ?1").bind(now - WINDOW),
    db.prepare(`INSERT INTO attempts (at) SELECT ?1 WHERE (SELECT count(*) FROM attempts) < ${ENTRY_LIMIT} RETURNING at`).bind(now),
    db.prepare("SELECT min(at) AS at FROM attempts"),
  ]);
  return added!.results.length > 0 ? null : oldest!.results[0]!.at + WINDOW;
}

export interface Owner {
  connection: string | null;
  devices: number;
}

export async function findOwner(db: D1Database): Promise<Owner> {
  const row = await db.prepare(
    `SELECT (SELECT id FROM connections WHERE user_id = ?1) AS connection, (SELECT count(*) FROM credentials WHERE user_id = ?1) AS devices`,
  ).bind(OWNER).first<Owner>();
  return row ?? { connection: null, devices: 0 };
}

/**
 * 넥슨 키로 들어온다. 아직 주인이 없고 claimable이면 이 계정이 주인이 되고, 그 뒤에는 같은 넥슨 계정의 키만 받는다.
 * 기록을 모두 지워 대조할 명단이 없으면 등록한 기기로만 들어올 수 있다.
 */
export async function enterWithKey(db: D1Database, runtime: Runtime, secret: string, key: string, claimable: boolean): Promise<ConnectOutcome> {
  const owner = await findOwner(db);
  const unclaimed = !owner.connection && owner.devices === 0;
  if (unclaimed && !claimable) return { status: "closed" };
  const retryAt = await countAttempt(db, runtime.now());
  if (retryAt !== null) return { status: "failed", code: "waiting", retryAt };
  const found = await verify(runtime, key);
  if ("status" in found) return found;
  if (found.heroes.length === 0) return { status: "no_characters" };
  const same = owner.connection ? await sameAccount(db, owner.connection, found.heroes) : null;
  if (!same && !unclaimed) return { status: "not_owner" };
  await store(db, secret, OWNER, owner.connection ?? crypto.randomUUID(), key, found.heroes, found.at, null);
  return { status: "connected" };
}

/** 저장된 키는 항상 지운다. records가 true면 캐릭터와 수익 기록까지 지운다. */
export async function disconnect(db: D1Database, connection: string, records: boolean): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM guild_alerts WHERE connection_id = ?1").bind(connection),
    ...(records ? [expireReports(db, connection)] : []),
    db.prepare(records ? "DELETE FROM connections WHERE id = ?1" : "UPDATE connections SET credential = NULL WHERE id = ?1").bind(connection),
  ]);
}
