import type { MockAccount } from "@memoa/contracts";
import { sha256 } from "./code";
import type { Connection, Session } from "./env";

export const COOKIE = "memoa_session";
export const MOCK_PREFIX = "mock-";
export const SESSION_SECONDS = 30 * 86_400;

/** 이후 모든 읽기와 쓰기는 여기서 얻은 사용자와 연결 ID로만 범위를 정한다. */
export async function sessionOf(db: D1Database, token: string | undefined, now: number): Promise<Session | null> {
  if (!token) return null;
  const row = await db.prepare(
    `SELECT s.user_id, s.credential_id, c.id, c.mock, c.credential
     FROM sessions s LEFT JOIN connections c ON c.user_id = s.user_id WHERE s.token_hash = ?1 AND s.expires_at > ?2`,
  ).bind(await sha256(token), now).first<Omit<Connection, "id"> & { user_id: string; credential_id: string | null; id: string | null }>();
  if (!row) return null;
  const { user_id: user, credential_id: device, id, mock, credential } = row;
  return { user, mock: user.startsWith(MOCK_PREFIX), device, connection: id === null ? null : { id, mock, credential } };
}

export async function openSession(db: D1Database, user: string, device: string | null, now: number): Promise<string> {
  const token = crypto.randomUUID() + crypto.randomUUID();
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires_at <= ?1").bind(now),
    db.prepare("INSERT INTO sessions (token_hash, user_id, credential_id, expires_at) VALUES (?1, ?2, ?3, ?4)")
      .bind(await sha256(token), user, device, now + SESSION_SECONDS * 1000),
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
