import type { Device, DeviceCode } from "@memoa/contracts";
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import { cleanCode, newCode, sha256 } from "./code";

const CHALLENGE = 5 * 60_000;
const DEVICE_CODE = 10 * 60_000;
export const NAME_LIMIT = 40;

interface Site {
  origin: string;
  hostname: string;
}

async function remember(db: D1Database, challenge: string, invite: string | null, now: number) {
  await db.batch([
    db.prepare("DELETE FROM challenges WHERE expires_at <= ?1").bind(now),
    db.prepare("INSERT INTO challenges (challenge, invite_hash, expires_at) VALUES (?1, ?2, ?3)").bind(challenge, invite, now + CHALLENGE),
  ]);
}

/** 응답에 담긴 요청 값을 꺼내 바로 지운다. 검증에 실패해도 다시 쓸 수 없다. */
async function consume(db: D1Database, response: unknown, now: number): Promise<{ challenge: string; invite_hash: string | null } | null> {
  try {
    const encoded = (response as { response: { clientDataJSON: string } }).response.clientDataJSON;
    const { challenge } = JSON.parse(isoBase64URL.toUTF8String(encoded)) as { challenge?: unknown };
    if (typeof challenge !== "string") return null;
    return await db.prepare("DELETE FROM challenges WHERE challenge = ?1 AND expires_at > ?2 RETURNING challenge, invite_hash")
      .bind(challenge, now).first();
  } catch {
    return null;
  }
}

/** 코드가 유효하면 그 해시 */
export async function findInvite(db: D1Database, code: string, now: number): Promise<{ hash: string; user: string } | null> {
  const hash = await sha256(cleanCode(code));
  const row = await db.prepare("SELECT user_id FROM invites WHERE code_hash = ?1 AND expires_at > ?2").bind(hash, now).first<{ user_id: string }>();
  return row && { hash, user: row.user_id };
}

export const useInvite = (db: D1Database, hash: string) => db.prepare("DELETE FROM invites WHERE code_hash = ?1").bind(hash).run();

/** 코드가 틀렸거나 만료됐으면 null */
export async function registrationOptions(db: D1Database, site: Site, code: string, now: number) {
  const invite = await findInvite(db, code, now);
  if (!invite) return null;
  const known = await db.prepare("SELECT id FROM credentials WHERE user_id = ?1").bind(invite.user).all<{ id: string }>();
  const options = await generateRegistrationOptions({
    rpName: "메모아",
    rpID: site.hostname,
    userName: "메모아",
    userID: new TextEncoder().encode(invite.user),
    excludeCredentials: known.results,
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
    supportedAlgorithmIDs: [-7, -257],
    // USB 보안 키 대신 이 기기의 지문이나 Windows Hello를 쓰게 한다
    preferredAuthenticatorType: "localDevice",
  });
  await remember(db, options.challenge, invite.hash, now);
  return options;
}

/** 등록한 사용자와 패스키 ID. 등록 코드는 성공할 때 함께 지운다. */
export async function register(db: D1Database, site: Site, response: RegistrationResponseJSON, name: string, now: number) {
  const pending = await consume(db, response, now);
  if (!pending?.invite_hash) return null;
  const result = await verifyRegistrationResponse({
    response, expectedChallenge: pending.challenge, expectedOrigin: site.origin, expectedRPID: site.hostname, requireUserVerification: true,
    supportedAlgorithmIDs: [-7, -257],
  }).catch(() => null);
  if (!result?.verified) return null;
  const { id, publicKey, counter, transports } = result.registrationInfo.credential;
  const [saved] = await db.batch<{ user_id: string }>([
    db.prepare(
      `INSERT INTO credentials (id, user_id, public_key, counter, transports, name, created_at, used_at)
       SELECT ?3, user_id, ?4, ?5, ?6, ?7, ?2, ?2 FROM invites WHERE code_hash = ?1 AND expires_at > ?2
       ON CONFLICT (id) DO NOTHING RETURNING user_id`,
    ).bind(pending.invite_hash, now, id, isoBase64URL.fromBuffer(publicKey), counter, JSON.stringify(transports ?? []), name),
    db.prepare("DELETE FROM invites WHERE code_hash = ?1").bind(pending.invite_hash),
  ]);
  const user = saved?.results[0]?.user_id;
  return user ? { user, device: id } : null;
}

export async function loginOptions(db: D1Database, site: Site, now: number) {
  const options = await generateAuthenticationOptions({ rpID: site.hostname, userVerification: "required" });
  await remember(db, options.challenge, null, now);
  return { ...options, hints: ["client-device" as const] };
}

export async function login(db: D1Database, site: Site, response: AuthenticationResponseJSON, now: number) {
  const pending = await consume(db, response, now);
  if (!pending || pending.invite_hash || typeof response.id !== "string") return null;
  const row = await db.prepare("SELECT id, user_id, public_key, counter, transports FROM credentials WHERE id = ?1").bind(response.id)
    .first<{ id: string; user_id: string; public_key: string; counter: number; transports: string }>();
  if (!row) return null;
  const result = await verifyAuthenticationResponse({
    response, expectedChallenge: pending.challenge, expectedOrigin: site.origin, expectedRPID: site.hostname, requireUserVerification: true,
    credential: {
      id: row.id, publicKey: isoBase64URL.toBuffer(row.public_key), counter: row.counter,
      transports: JSON.parse(row.transports) as string[],
    },
  }).catch(() => null);
  if (!result?.verified) return null;
  await db.prepare("UPDATE credentials SET counter = ?2, used_at = ?3 WHERE id = ?1").bind(row.id, result.authenticationInfo.newCounter, now).run();
  return { user: row.user_id, device: row.id };
}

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
