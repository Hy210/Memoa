import type { Device, DeviceCode } from "@memoa/contracts";
import { cleanCode, newCode, sha256 } from "./code";
import type { Session } from "./env";

const DEVICE_CODE = 10 * 60_000;

/** 앞에 있는 것부터 확인한다. 다른 브라우저도 크롬이나 사파리라고 함께 적어 보낸다 */
const SYSTEMS: [RegExp, string][] = [[/iPhone/, "아이폰"], [/iPad/, "아이패드"], [/Android/, "안드로이드"], [/Windows/, "Windows"], [/Mac OS/, "Mac"], [/Linux/, "리눅스"]];
const BROWSERS: [RegExp, string][] = [
  [/KAKAOTALK/, "카카오톡"], [/NAVER\(/, "네이버"], [/SamsungBrowser/, "삼성 인터넷"], [/Whale/, "웨일"], [/Edg(e|A|iOS)?\//, "엣지"], [/OPR\//, "오페라"],
  [/Firefox|FxiOS/, "파이어폭스"], [/Chrome|CriOS/, "크롬"], [/Safari/, "사파리"],
];

/** 설정의 기기 목록에 보일 이름. 어떤 기기인지 모르면 null */
export function guessDevice(agent = ""): string | null {
  const find = (list: [RegExp, string][]) => list.find(([pattern]) => pattern.test(agent))?.[1];
  const system = find(SYSTEMS);
  return system ? [system, find(BROWSERS)].filter(Boolean).join(" · ") : null;
}

/** 코드가 유효하면 그 주인. 코드는 그대로 둔다 */
export async function findInvite(db: D1Database, code: string, now: number): Promise<string | null> {
  const row = await db.prepare("SELECT user_id FROM invites WHERE code_hash = ?1 AND expires_at > ?2").bind(await sha256(cleanCode(code)), now).first<{ user_id: string }>();
  return row && row.user_id;
}

/** 코드를 지우고 그 주인을 돌려준다. 동시에 써도 한 번만 성공한다. */
export async function useInvite(db: D1Database, code: string, now: number): Promise<string | null> {
  const row = await db.prepare("DELETE FROM invites WHERE code_hash = ?1 AND expires_at > ?2 RETURNING user_id")
    .bind(await sha256(cleanCode(code)), now).first<{ user_id: string }>();
  return row && row.user_id;
}

/** 로그인되어 있는 기기. 최근에 쓴 것부터 */
export async function listDevices(db: D1Database, { id: current, user }: Session, now: number): Promise<Device[]> {
  const { results } = await db.prepare("SELECT token_hash AS id, name, used_at FROM sessions WHERE user_id = ?1 AND expires_at > ?2 ORDER BY used_at DESC, token_hash")
    .bind(user, now).all<{ id: string; name: string; used_at: number }>();
  return results.map((row) => ({ id: row.id, name: row.name, usedAt: row.used_at, current: row.id === current }));
}

/** 이전에 만든 코드는 무효가 된다. */
export async function deviceCode(db: D1Database, user: string, now: number): Promise<DeviceCode> {
  const code = newCode();
  const expiresAt = now + DEVICE_CODE;
  await db.batch([
    db.prepare("DELETE FROM invites WHERE user_id = ?1 OR expires_at <= ?2").bind(user, now),
    db.prepare("INSERT INTO invites (code_hash, user_id, expires_at) VALUES (?1, ?2, ?3)").bind(await sha256(cleanCode(code)), user, expiresAt),
  ]);
  return { code, expiresAt };
}

/** 그 기기를 로그아웃한다. */
export async function removeDevice(db: D1Database, user: string, id: string): Promise<boolean> {
  return (await db.prepare("DELETE FROM sessions WHERE token_hash = ?1 AND user_id = ?2 RETURNING token_hash").bind(id, user).first()) !== null;
}
