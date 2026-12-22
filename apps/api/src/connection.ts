import type { ConnectOutcome } from "@memoa/contracts";
import { InvalidResponseError, parseHeroes, type Hero } from "@memoa/core";
import type { Connection, Runtime } from "./env";
import { callNexon, NexonError, PATHS } from "./nexon";
import { rosterStatements } from "./refresh";
import { seal } from "./vault";

/** HTTP 헤더에 넣을 수 있는 값인지만 본다. 키 형식은 넥슨이 바꿀 수 있다. */
export const looksLikeKey = (key: unknown): key is string => typeof key === "string" && /^[\x21-\x7e]{16,512}$/.test(key);

/**
 * 명단을 조회해 본 뒤에만 키를 암호화해 저장한다. 실패하면 기존 연결을 그대로 둔다.
 * 같은 캐릭터가 하나도 없으면 다른 계정으로 보고, replace일 때만 이전 기록을 지우고 바꾼다.
 */
export async function connect(
  db: D1Database, runtime: Runtime, secret: string, user: string, current: Connection | null, key: string, replace: boolean,
): Promise<ConnectOutcome> {
  const at = runtime.now();
  let heroes: Hero[];
  try {
    heroes = parseHeroes(await callNexon(runtime.transport, key, PATHS.roster, runtime.now), (ocid) => ocid);
  } catch (error) {
    if (error instanceof NexonError) return { status: "failed", code: error.code, retryAt: error.retryAt };
    if (error instanceof InvalidResponseError) return { status: "failed", code: "invalid_response", retryAt: null };
    throw error;
  }

  let id = current?.id ?? crypto.randomUUID();
  let clear = false;
  if (current) {
    const known = await db.prepare(
      "SELECT count(*) AS total, coalesce(sum(ocid IN (SELECT value FROM json_each(?2))), 0) AS shared FROM heroes WHERE connection_id = ?1",
    ).bind(current.id, JSON.stringify(heroes.map((hero) => hero.id))).first<{ total: number; shared: number }>();
    if (known && known.total > 0 && known.shared === 0) {
      if (!replace) return { status: "different_account" };
      clear = true;
      id = crypto.randomUUID();
    }
  }

  const token = crypto.randomUUID();
  await db.batch([
    ...(clear ? [db.prepare("DELETE FROM connections WHERE id = ?1").bind(current!.id)] : []),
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
  return { status: "connected" };
}

/** 저장된 키는 항상 지운다. records가 true면 캐릭터와 수익 기록까지 지운다. */
export async function disconnect(db: D1Database, connection: string, records: boolean): Promise<void> {
  await db.prepare(records ? "DELETE FROM connections WHERE id = ?1" : "UPDATE connections SET credential = NULL WHERE id = ?1").bind(connection).run();
}
