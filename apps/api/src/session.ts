import type { MockAccount } from "@memoa/contracts";
import type { Connection } from "./env";

export const COOKIE = "memoa_session";
export const SESSION_SECONDS = 30 * 86_400;

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
const hash = async (token: string) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))));

/** 세션의 연결. 이후 모든 읽기와 쓰기는 이 연결 ID로만 범위를 정한다. */
export async function connectionOf(db: D1Database, token: string | undefined, now: number): Promise<Connection | null> {
  if (!token) return null;
  return db.prepare(
    "SELECT c.id, c.mock_account FROM sessions s JOIN connections c ON c.user_id = s.user_id WHERE s.token_hash = ?1 AND s.expires_at > ?2",
  ).bind(await hash(token), now).first<Connection>();
}

export async function closeSession(db: D1Database, token: string | undefined): Promise<void> {
  if (token) await db.prepare("DELETE FROM sessions WHERE token_hash = ?1").bind(await hash(token)).run();
}

/** 모의 계정으로 들어간다. 실제 입장 방식은 개인 인증 단계에서 만든다. */
export async function openMockSession(db: D1Database, account: MockAccount, now: number): Promise<string> {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const user = `mock-${account}`;
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires_at <= ?1").bind(now),
    db.prepare("INSERT INTO users (id) VALUES (?1) ON CONFLICT DO NOTHING").bind(user),
    db.prepare("INSERT INTO connections (id, user_id, mock_account) VALUES (?1, ?2, ?3) ON CONFLICT DO NOTHING")
      .bind(crypto.randomUUID(), user, account),
    db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?1, ?2, ?3)")
      .bind(await hash(token), user, now + SESSION_SECONDS * 1000),
  ]);
  return token;
}
