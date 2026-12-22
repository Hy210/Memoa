import type { MockAccount } from "@memoa/contracts";
import { sha256 } from "./code";
import type { Session } from "./env";

export const COOKIE = "memoa_session";
export const SESSION_SECONDS = 30 * 86_400;

/** 이후 모든 읽기와 쓰기는 여기서 얻은 사용자와 연결 ID로만 범위를 정한다. */
export async function sessionOf(db: D1Database, token: string | undefined, now: number): Promise<Session | null> {
  if (!token) return null;
  const row = await db.prepare(
    `SELECT s.user_id, s.credential_id, c.id, c.mock_account
     FROM sessions s JOIN connections c ON c.user_id = s.user_id WHERE s.token_hash = ?1 AND s.expires_at > ?2`,
  ).bind(await sha256(token), now).first<{ user_id: string; credential_id: string | null; id: string; mock_account: string }>();
  return row && { user: row.user_id, credential: row.credential_id, connection: { id: row.id, mock_account: row.mock_account } };
}

export async function openSession(db: D1Database, user: string, credential: string | null, now: number): Promise<string> {
  const token = crypto.randomUUID() + crypto.randomUUID();
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires_at <= ?1").bind(now),
    db.prepare("INSERT INTO sessions (token_hash, user_id, credential_id, expires_at) VALUES (?1, ?2, ?3, ?4)")
      .bind(await sha256(token), user, credential, now + SESSION_SECONDS * 1000),
  ]);
  return token;
}

export async function closeSession(db: D1Database, token: string | undefined): Promise<void> {
  if (token) await db.prepare("DELETE FROM sessions WHERE token_hash = ?1").bind(await sha256(token)).run();
}

/** 사용자에게 가짜 넥슨 연결을 붙인다. 실연동 단계에서 키 연결로 바꾼다. */
export async function connectMock(db: D1Database, user: string, account: MockAccount): Promise<void> {
  await db.batch([
    db.prepare("INSERT INTO users (id) VALUES (?1) ON CONFLICT DO NOTHING").bind(user),
    db.prepare("INSERT INTO connections (id, user_id, mock_account) VALUES (?1, ?2, ?3) ON CONFLICT DO NOTHING")
      .bind(crypto.randomUUID(), user, account),
  ]);
}
