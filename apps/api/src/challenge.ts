import type { PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/server";
import { toBase64Url } from "./base64";

const LIFETIME = 5 * 60_000;

export interface Site {
  origin: string;
  hostname: string;
}

/** 누구의 기기를 등록하는지. 등록 링크로 왔으면 invite가 있고, 등록을 마칠 때 그 링크를 쓴 것으로 처리한다 */
export interface Registrant {
  user: string;
  invite: string | null;
}

/** 검증할 때 한 번만 쓸 요청 값을 저장한다. 로그인 요청이면 registrant는 null */
export async function remember(db: D1Database, challenge: string, registrant: Registrant | null, now: number): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM challenges WHERE expires_at <= ?1").bind(now),
    db.prepare("INSERT INTO challenges (challenge, invite_hash, user_id, expires_at) VALUES (?1, ?2, ?3, ?4)")
      .bind(challenge, registrant?.invite ?? null, registrant?.user ?? null, now + LIFETIME),
  ]);
}

/** 로그인 요청은 무작위 값뿐이라 무거운 패스키 라이브러리 없이 만든다. 응답 검증은 passkey.ts가 한다. */
export async function loginOptions(db: D1Database, site: Site, now: number): Promise<PublicKeyCredentialRequestOptionsJSON> {
  const challenge = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  await remember(db, challenge, null, now);
  return { challenge, rpId: site.hostname, timeout: 60_000, userVerification: "required", hints: ["client-device"] };
}
