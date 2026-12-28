import type { MockAccount } from "@memoa/contracts";
import { sha256 } from "./code";
import type { Connection, Session } from "./env";

export const COOKIE = "memoa_session";
export const MOCK_PREFIX = "mock-";
/** 마지막으로 쓴 때부터 로그인을 유지하는 기간 */
export const SESSION_SECONDS = 30 * 86_400;
/** 요청마다 DB에 쓰지 않도록 이 간격으로만 기한을 늘린다 */
const RENEW_EVERY = 3_600_000;

/** 이후 모든 읽기와 쓰기는 여기서 얻은 사용자와 연결 ID로만 범위를 정한다. */
export async function sessionOf(db: D1Database, token: string | undefined, now: number): Promise<Session | null> {
  if (!token) return null;
  const hash = await sha256(token);
  const row = await db.prepare(
    `SELECT s.user_id, s.name, s.used_at, c.id, c.mock, c.credential
     FROM sessions s LEFT JOIN connections c ON c.user_id = s.user_id WHERE s.token_hash = ?1 AND s.expires_at > ?2`,
  ).bind(hash, now).first<Omit<Connection, "id"> & { user_id: string; name: string; used_at: number; id: string | null }>();
  if (!row) return null;
  const { user_id: user, name, used_at: usedAt, id, mock, credential } = row;
  return { id: hash, user, name, usedAt, mock: user.startsWith(MOCK_PREFIX), connection: id === null ? null : { id, mock, credential } };
}

/** 기한을 지금부터 다시 세고 기기 이름을 맞춘다. 방금 늘렸고 이름도 같으면 false. device는 모르면 null */
export async function renewSession(db: D1Database, { id, name, usedAt }: Session, device: string | null, now: number): Promise<boolean> {
  const next = device ?? name;
  if (now - usedAt < RENEW_EVERY && next === name) return false;
  await db.prepare("UPDATE sessions SET used_at = ?2, expires_at = ?3, name = ?4 WHERE token_hash = ?1").bind(id, now, now + SESSION_SECONDS * 1000, next).run();
  return true;
}

export async function openSession(db: D1Database, user: string, name: string, now: number): Promise<string> {
  const token = crypto.randomUUID() + crypto.randomUUID();
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires_at <= ?1").bind(now),
    db.prepare("INSERT INTO sessions (token_hash, user_id, name, used_at, expires_at) VALUES (?1, ?2, ?3, ?4, ?5)")
      .bind(await sha256(token), user, name, now, now + SESSION_SECONDS * 1000),
  ]);
  return token;
}

export async function closeSession(db: D1Database, token: string | undefined): Promise<void> {
  if (token) await db.prepare("DELETE FROM sessions WHERE token_hash = ?1").bind(await sha256(token)).run();
}

/** 지금 세션을 뺀 같은 사용자의 모든 세션을 끊는다. */
export async function closeOthers(db: D1Database, user: string, token: string): Promise<void> {
  await db.prepare("DELETE FROM sessions WHERE user_id = ?1 AND token_hash <> ?2").bind(user, await sha256(token)).run();
}

/** 모의 계정에 가짜 넥슨 연결을 붙인다. */
export async function connectMock(db: D1Database, user: string, account: MockAccount): Promise<Connection> {
  const [, row] = await db.batch<{ id: string }>([
    db.prepare("INSERT INTO users (id) VALUES (?1) ON CONFLICT DO NOTHING").bind(user),
    db.prepare("INSERT INTO connections (id, user_id, mock) VALUES (?1, ?2, ?3) ON CONFLICT (user_id) DO UPDATE SET mock = excluded.mock RETURNING id")
      .bind(crypto.randomUUID(), user, account),
  ]);
  return { id: row!.results[0]!.id, mock: account, credential: null };
}
