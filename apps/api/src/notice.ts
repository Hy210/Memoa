import type { NoticeImage } from "@memoa/contracts";
import { InvalidResponseError, isSunday, noticeImage, type Notice } from "@memoa/core";
import { credentialOf, done, fetchNexon, reserve } from "./calls";
import type { Bindings, Connection, Runtime } from "./env";
import { NexonError, PATHS } from "./nexon";

/** 공지가 올라온 뒤 그림이 고쳐지기도 해서 하루에 몇 번은 다시 확인한다 */
const TTL = 6 * 60 * 60_000;

/** 저장된 이벤트 목록에 있는 썬데이 공지만 조회한다. 확인하지 못하면 null */
export async function sundayImage(env: Bindings, runtime: Runtime, connection: Connection, id: number): Promise<NoticeImage | null> {
  const { DB: db } = env;
  const now = runtime.now();
  const resource = `notice:${id}`;
  const read = (name: string) => db.prepare("SELECT data, fetched_at FROM cache WHERE connection_id = ? AND resource = ? AND data IS NOT NULL")
    .bind(connection.id, name).first<{ data: string; fetched_at: number }>();

  const events = await read("events");
  if (!events || !(JSON.parse(events.data) as Notice[]).some((notice) => notice.id === id && isSunday(notice))) return null;
  const saved = await read(resource);
  // 새로 조회하지 못하면 이전에 찾은 주소라도 쓴다
  const previous = saved && (JSON.parse(saved.data) as NoticeImage);
  if (saved && saved.fetched_at > now - TTL) return previous;

  const key = await credentialOf(connection, env.KEY_SECRET);
  if (!key) return previous;
  const slot = await reserve(db, connection.id, { resource, cutoff: now - TTL, hero: null }, now);
  if (slot.at === null) return previous;
  try {
    const { node, at } = await fetchNexon(db, runtime, connection, key, PATHS.notice(id), slot.at);
    const image = noticeImage(node);
    await done(db, [connection.id, resource, slot.token], JSON.stringify({ image }), at).run();
    return { image };
  } catch (error) {
    if (!(error instanceof NexonError || error instanceof InvalidResponseError)) throw error;
    return previous;
  }
}
