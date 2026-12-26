import type { Person } from "@memoa/contracts";
import { isNickname, kstDayStart, lookImage, parseGear, parsePower, parseProfile, InvalidResponseError, type Profile } from "@memoa/core";
import { lookups } from "./calls";
import type { Bindings, Connection, Runtime } from "./env";
import { download } from "./look";
import { NexonError, PATHS } from "./nexon";

const MINUTE = 60_000;
/** 게임에서 장비를 바꾸고 다시 물어볼 수 있게 짧게 둔다 */
const TTL = 10 * MINUTE;
const DAY = 24 * 60 * MINUTE;

export type Need = "power" | "gear" | "profile";

function parseId(node: unknown): string {
  const ocid = (node as { ocid?: unknown } | null)?.ocid;
  if (typeof ocid !== "string" || !ocid) throw new InvalidResponseError("ocid가 없습니다");
  return ocid;
}

/** 기본 정보와 모습의 주소. 주소는 서버 안에서만 쓴다 */
interface Basic {
  profile: Profile;
  image: string | null;
}
function parseBasic(node: unknown): Basic {
  const profile = parseProfile(node);
  try {
    return { profile, image: lookImage(node) };
  } catch {
    return { profile, image: null };
  }
}

/** 닉네임으로 찾은 캐릭터의 식별자와 기본 정보 */
async function byName(load: ReturnType<typeof lookups>, name: string) {
  const key = `person:${name.toLowerCase()}`;
  const ocid = await load({ resource: `${key}:id`, hero: null, path: () => PATHS.person(name), parse: parseId, ttl: DAY });
  const basic = await load({ resource: `${key}:profile`, hero: null, path: () => PATHS.basic(ocid), parse: parseBasic, ttl: TTL });
  return { key, ocid, ...basic };
}

/** 닉네임으로 찾은 캐릭터의 실제 모습(PNG, base64). 내 캐릭터처럼 한국 날짜로 하루 한 번만 새로 받는다. 없으면 null */
export async function personLook(env: Bindings, runtime: Runtime, connection: Connection, name: string): Promise<string | null> {
  const { DB: db } = env;
  const now = runtime.now();
  const resource = `person:${name.toLowerCase()}:look`;
  const saved = await db.prepare("SELECT data, fetched_at FROM cache WHERE connection_id = ? AND resource = ? AND data IS NOT NULL")
    .bind(connection.id, resource).first<{ data: string; fetched_at: number }>();
  if (saved && saved.fetched_at >= kstDayStart(now)) return saved.data;
  try {
    const { image } = await byName(lookups(env, runtime, connection), name);
    if (!image) return saved?.data ?? null;
    const data = await download(runtime, image);
    await db.prepare(
      `INSERT INTO cache (connection_id, resource, data, fetched_at, reservation, retry_at) VALUES (?1, ?2, ?3, ?4, 'look', 0)
       ON CONFLICT (connection_id, resource) DO UPDATE SET data = excluded.data, fetched_at = excluded.fetched_at`,
    ).bind(connection.id, resource, data, now).run();
    return data;
  } catch (error) {
    if (error instanceof NexonError || error instanceof InvalidResponseError) return saved?.data ?? null;
    throw error;
  }
}

/** 내 캐릭터나 닉네임으로 찾은 캐릭터의 공개 정보. 필요한 것만 조회한다. ocid는 돌려주지 않는다. */
export async function findPerson(env: Bindings, runtime: Runtime, connection: Connection, who: { id: string } | { name: string }, need: Need): Promise<Person> {
  const load = lookups(env, runtime, connection);
  if ("name" in who && !isNickname(who.name)) throw new InvalidResponseError("닉네임이 올바르지 않습니다");
  const hero = "id" in who ? who.id : null;
  const found = "name" in who ? await byName(load, who.name) : null;
  const key = found?.key ?? `mine:${hero}`;
  const read = <T>(part: string, path: (ocid: string) => string, parse: (node: unknown) => T) =>
    load({ resource: `${key}:${part}`, hero, path: (mine) => path(found?.ocid ?? mine), parse, ttl: TTL });
  const profile = found?.profile ?? (await read("basic", PATHS.basic, parseProfile));
  if (need === "power") return { profile, power: await read("stat", PATHS.stat, parsePower) };
  if (need === "gear") return { profile, gear: await read("equipment", PATHS.gear, parseGear) };
  return { profile };
}
