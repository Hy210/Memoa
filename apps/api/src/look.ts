import { InvalidResponseError, kstDayStart, lookImage } from "@memoa/core";
import { credentialOf, done, fetchNexon, HELD, reserve } from "./calls";
import type { Bindings, Connection, Runtime } from "./env";
import { NexonError, PATHS } from "./nexon";

/** 실패하면 화면을 열 때마다 다시 부르지 않게 쉰다 */
const PAUSE = 60 * 60_000;
const TIMEOUT = 10_000;
/** 보통 수십 KB다. D1 한 칸에 넣으므로 크기를 막는다 */
const LIMIT = 300_000;
const PNG = [0x89, 0x50, 0x4e, 0x47];

/** 넥슨 키는 붙이지 않는다. */
export async function download(runtime: Runtime, url: string): Promise<string> {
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

/** 추적 중인 캐릭터의 실제 모습(PNG, base64). 한국 날짜로 하루에 한 번만 새로 받고, 받지 못하면 이전 그림을 쓴다. 없으면 null */
export async function heroLook(env: Bindings, runtime: Runtime, connection: Connection, id: string): Promise<string | null> {
  if (connection.mock) return null;
  const { DB: db } = env;
  const now = runtime.now();
  const resource = `look:${id}`;
  const today = kstDayStart(now);
  const saved = await db.prepare("SELECT data, fetched_at FROM cache WHERE connection_id = ? AND resource = ? AND data IS NOT NULL")
    .bind(connection.id, resource).first<{ data: string; fetched_at: number }>();
  const previous = saved?.data ?? null;
  if (saved && saved.fetched_at >= today) return previous;

  const key = await credentialOf(connection, env.KEY_SECRET);
  if (!key) return previous;
  const slot = await reserve(db, connection.id, { resource, cutoff: today - 1, hero: id }, now);
  if (slot.at === null || !slot.ocid) return previous;
  try {
    const { node, at } = await fetchNexon(db, runtime, connection, key, PATHS.basic(slot.ocid), slot.at);
    const image = await download(runtime, lookImage(node));
    await done(db, [connection.id, resource, slot.token], image, at).run();
    return image;
  } catch (error) {
    if (!(error instanceof NexonError || error instanceof InvalidResponseError)) throw error;
    await db.prepare(`UPDATE cache SET retry_at = ?4 WHERE connection_id = ?1 AND resource = ?2 AND ${HELD}`)
      .bind(connection.id, resource, slot.token, now + PAUSE).run();
    return previous;
  }
}
