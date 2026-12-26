import { InvalidResponseError, isNickname, kstDayStart, lookImage, parseProfile, type Profile } from "@memoa/core";
import { lookups } from "./calls";
import type { Bindings, Connection, Runtime } from "./env";
import { NexonError, PATHS } from "./nexon";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** 실패하면 화면을 열 때마다 다시 부르지 않게 쉰다 */
const PAUSE = 60 * MINUTE;
const TIMEOUT = 10_000;
/** 보통 수십 KB다. D1 한 칸에 넣으므로 크기를 막는다 */
const LIMIT = 300_000;
const PNG = [0x89, 0x50, 0x4e, 0x47];

export type Load = ReturnType<typeof lookups>;
/** 내 캐릭터는 id, 다른 사람은 닉네임으로 가리킨다 */
export type Who = { id: string } | { name: string };

interface Basic {
  profile: Profile;
  /** 모습의 주소. 서버 안에서만 쓴다 */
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

function parseId(node: unknown): string {
  const ocid = (node as { ocid?: unknown } | null)?.ocid;
  if (typeof ocid !== "string" || !ocid) throw new InvalidResponseError("ocid가 없습니다");
  return ocid;
}

const keyOf = (who: Who) => ("id" in who ? `mine:${who.id}` : `person:${who.name.toLowerCase()}`);

/** 캐릭터 기본 정보. 길드 소속, 모습, 캐릭터 정보가 같은 기록을 함께 쓴다. 내 캐릭터의 식별자는 조회할 때 서버가 채운다. */
export async function basicOf(load: Load, who: Who): Promise<Basic & { key: string; ocid: string | null }> {
  const key = keyOf(who);
  if ("name" in who && !isNickname(who.name)) throw new InvalidResponseError("닉네임이 올바르지 않습니다");
  const ocid = "name" in who ? await load({ resource: `${key}:id`, hero: null, path: () => PATHS.person(who.name), parse: parseId, ttl: DAY }) : null;
  const hero = "id" in who ? who.id : null;
  return { key, ocid, ...(await load({ resource: `${key}:profile`, hero, path: (mine) => PATHS.basic(ocid ?? mine), parse: parseBasic, ttl: 15 * MINUTE })) };
}

/** 넥슨 키는 붙이지 않는다. */
async function download(runtime: Runtime, url: string): Promise<string> {
  let response: Response;
  let bytes: Uint8Array;
  try {
    response = await runtime.transport(new Request(url, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT) }));
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch {
    throw new NexonError("unavailable");
  }
  if (!response.ok) throw new NexonError("unavailable");
  if (bytes.length > LIMIT || PNG.some((byte, index) => bytes[index] !== byte)) throw new InvalidResponseError("캐릭터 그림이 아닙니다");
  let text = "";
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192));
  return btoa(text);
}

/** 캐릭터의 실제 모습(PNG, base64). 한국 날짜로 하루에 한 번만 새로 받고, 받지 못하면 이전 그림을 쓴다. 없으면 null */
export async function lookOf(env: Bindings, runtime: Runtime, connection: Connection, who: Who): Promise<string | null> {
  if (connection.mock) return null;
  const { DB: db } = env;
  const now = runtime.now();
  const resource = `${keyOf(who)}:look`;
  const saved = await db.prepare("SELECT data, fetched_at, retry_at FROM cache WHERE connection_id = ? AND resource = ?")
    .bind(connection.id, resource).first<{ data: string | null; fetched_at: number | null; retry_at: number }>();
  const previous = saved?.data ?? null;
  if (saved && (saved.retry_at > now || (saved.fetched_at ?? 0) >= kstDayStart(now))) return previous;
  const save = (data: string | null, retry: number) =>
    db.prepare(
      `INSERT INTO cache (connection_id, resource, data, fetched_at, reservation, retry_at) VALUES (?1, ?2, ?3, CASE WHEN ?3 IS NULL THEN NULL ELSE ?4 END, 'look', ?5)
       ON CONFLICT (connection_id, resource) DO UPDATE SET data = coalesce(excluded.data, cache.data), fetched_at = coalesce(excluded.fetched_at, cache.fetched_at), retry_at = excluded.retry_at`,
    ).bind(connection.id, resource, data, now, retry).run();
  try {
    const { image } = await basicOf(lookups(env, runtime, connection), who);
    if (!image) throw new InvalidResponseError("캐릭터 그림 주소가 없습니다");
    const data = await download(runtime, image);
    await save(data, 0);
    return data;
  } catch (error) {
    if (!(error instanceof NexonError || error instanceof InvalidResponseError)) throw error;
    // 없는 캐릭터는 기록을 남기지 않는다
    if (!(error instanceof NexonError && error.code === "not_found")) await save(null, now + PAUSE);
    return previous;
  }
}
