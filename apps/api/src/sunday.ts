import { isSunday, type Notice } from "@memoa/core";
import { readJson } from "@memoa/core/assistant/prompt";
import type { Connection } from "./env";

/** 화면이 공지 그림을 나눠 보낸 JPEG(base64). 그림 한 장은 많아야 여덟 조각이다 */
export const PARTS = 8;
export const PART_LIMIT = 200_000;
export const SUNDAY_LIMIT = 900_000;

export const sundayPrompt =
  '메이플스토리 썬데이 메이플 공지를 위에서부터 나눠 찍은 그림들이다. 실제로 적힌 혜택 제목만 순서대로 그대로 옮겨 적는다. 주의 문구와 표는 빼고, 겹친 부분은 한 번만 적는다. 그림에 없는 말은 쓰지 않는다. JSON 하나만 출력한다: {"날짜":"YYYY-MM-DD","혜택":["제목",...]}';

const resource = (id: number) => `benefits:${id}`;

/** 저장된 이벤트 목록에 있는 썬데이 공지만 다룬다. */
export async function knownSunday(db: D1Database, { id }: Connection, notice: number): Promise<Notice | null> {
  const events = await db.prepare("SELECT data FROM cache WHERE connection_id = ? AND resource = 'events' AND data IS NOT NULL").bind(id).first<string>("data");
  return (events && (JSON.parse(events) as Notice[]).find((item) => item.id === notice && isSunday(item))) || null;
}

export async function savedBenefits(db: D1Database, { id }: Connection, notice: number): Promise<string[] | null> {
  const data = await db.prepare("SELECT data FROM cache WHERE connection_id = ? AND resource = ? AND data IS NOT NULL").bind(id, resource(notice)).first<string>("data");
  return data ? (JSON.parse(data) as string[]) : null;
}

export async function saveBenefits(db: D1Database, { id }: Connection, notice: number, benefits: string[], now: number): Promise<void> {
  await db
    .prepare(
      `INSERT INTO cache (connection_id, resource, data, fetched_at, reservation, retry_at) VALUES (?1, ?2, ?3, ?4, 'ai', 0)
       ON CONFLICT (connection_id, resource) DO UPDATE SET data = excluded.data, fetched_at = excluded.fetched_at`,
    )
    .bind(id, resource(notice), JSON.stringify(benefits), now)
    .run();
}

/** 그 공지의 날짜가 적힌 답만 받는다. 다른 그림이나 지어낸 답을 저장하지 않으려는 것이다. */
export function readBenefits(text: string, notice: Notice): string[] | null {
  const answer = readJson(text) as { 날짜?: unknown; 혜택?: unknown } | null;
  const date = new Date(notice.start + 9 * 3_600_000).toISOString().slice(0, 10);
  if (!answer || answer.날짜 !== date || !Array.isArray(answer.혜택)) return null;
  const benefits = answer.혜택.filter((line): line is string => typeof line === "string" && line.trim() !== "").map((line) => line.trim().slice(0, 80));
  return benefits.length > 0 && benefits.length <= 30 ? benefits : null;
}
