import type { Device, DeviceCode } from "@memoa/contracts";
import { cleanCode, newCode, sha256 } from "./code";

const DEVICE_CODE = 10 * 60_000;
export const NAME_LIMIT = 40;

/** 코드가 유효하면 그 해시 */
export async function findInvite(db: D1Database, code: string, now: number): Promise<{ hash: string; user: string } | null> {
  const hash = await sha256(cleanCode(code));
  const row = await db.prepare("SELECT user_id FROM invites WHERE code_hash = ?1 AND expires_at > ?2").bind(hash, now).first<{ user_id: string }>();
  return row && { hash, user: row.user_id };
}

export const useInvite = (db: D1Database, hash: string) => db.prepare("DELETE FROM invites WHERE code_hash = ?1").bind(hash).run();

export async function listDevices(db: D1Database, user: string, current: string | null): Promise<Device[]> {
  const { results } = await db.prepare("SELECT id, name, created_at, used_at FROM credentials WHERE user_id = ?1 ORDER BY created_at, id")
    .bind(user).all<{ id: string; name: string; created_at: number; used_at: number }>();
  return results.map((row) => ({ id: row.id, name: row.name, createdAt: row.created_at, usedAt: row.used_at, current: row.id === current }));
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

/** 마지막 기기는 지우지 않는다. 그 기기의 세션은 외래 키로 함께 지워진다. */
export async function removeDevice(db: D1Database, user: string, id: string): Promise<boolean> {
  const row = await db.prepare(
    "DELETE FROM credentials WHERE id = ?1 AND user_id = ?2 AND (SELECT count(*) FROM credentials WHERE user_id = ?2) > 1 RETURNING id",
  ).bind(id, user).first();
  return row !== null;
}
