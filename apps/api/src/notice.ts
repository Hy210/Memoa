import type { NoticeImage } from "@memoa/contracts";
import { InvalidResponseError, isSunday, noticeImage, type Notice } from "@memoa/core";
import type { Bindings, Connection, Runtime } from "./env";
import { callNexon, NexonError, PATHS } from "./nexon";
import { done, reserve } from "./refresh";
import { unseal } from "./vault";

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

  const key = connection.mock ?? (connection.credential && (await unseal(env.KEY_SECRET, connection.id, connection.credential)));
  if (!key) return previous;
  const slot = await reserve(db, connection.id, { kind: "events" }, now, resource, now - TTL);
  if (slot.at === null) return previous;
  if (slot.at > now) await runtime.sleep(slot.at - now);
  try {
    const image = noticeImage(await callNexon(connection.mock ? runtime.mock : runtime.transport, key, PATHS.notice(id), runtime.now));
    await done(db, [connection.id, resource, slot.token], JSON.stringify({ image }), runtime.now()).run();
    return { image };
  } catch (error) {
    if (!(error instanceof NexonError || error instanceof InvalidResponseError)) throw error;
    if (error instanceof NexonError && error.code === "rate_limited")
      await db.prepare("UPDATE connections SET blocked_until = max(blocked_until, ?) WHERE id = ?").bind(error.retryAt, connection.id).run();
    return previous;
  }
}
