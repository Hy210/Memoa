// 이 파일은 무거운 패스키 라이브러리를 쓴다. 기록을 보는 요청까지 느려지지 않게 app.ts에서 필요할 때만 불러온다.
import {
  generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { fromBase64Url, toBase64Url } from "./base64";
import { remember, type Registrant, type Site } from "./challenge";

/** 안드로이드 앱 안의 브라우저가 사이트 주소 대신 보내는 앱 서명 */
const APP_ORIGIN = /^android:apk-key-hash:[\w-]{43}$/;

interface Pending {
  challenge: string;
  invite_hash: string | null;
  user_id: string | null;
  /** 앱 안의 브라우저면 그 앱의 서명 */
  app: string | null;
}

/** 거부한 이유를 남긴다. 화면에는 알리지 않고 서버 기록에서만 본다. 키나 캐릭터 정보는 담기지 않는다. */
function refuse(step: string, error?: unknown): null {
  console.warn("passkey", step, error instanceof Error ? `${error.name}: ${error.message.slice(0, 200)}` : "");
  return null;
}

/** 응답에 담긴 요청 값을 꺼내 바로 지운다. 검증에 실패해도 다시 쓸 수 없다. */
async function consume(db: D1Database, response: unknown, now: number): Promise<Pending | null> {
  try {
    const encoded = (response as { response: { clientDataJSON: string } }).response.clientDataJSON;
    const { challenge, origin } = JSON.parse(new TextDecoder().decode(fromBase64Url(encoded))) as { challenge?: unknown; origin?: unknown };
    if (typeof challenge !== "string") return null;
    const row = await db.prepare("DELETE FROM challenges WHERE challenge = ?1 AND expires_at > ?2 RETURNING challenge, invite_hash, user_id")
      .bind(challenge, now).first<Omit<Pending, "app">>();
    return row && { ...row, app: typeof origin === "string" && APP_ORIGIN.test(origin) ? origin : null };
  } catch {
    return null;
  }
}

export async function registrationOptions(db: D1Database, site: Site, registrant: Registrant, now: number) {
  const known = await db.prepare("SELECT id FROM credentials WHERE user_id = ?1").bind(registrant.user).all<{ id: string }>();
  const options = await generateRegistrationOptions({
    rpName: "메모아",
    rpID: site.hostname,
    userName: "메모아",
    userID: new TextEncoder().encode(registrant.user),
    excludeCredentials: known.results,
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
    supportedAlgorithmIDs: [-7, -257],
    // USB 보안 키 대신 이 기기의 지문이나 Windows Hello를 쓰게 한다
    preferredAuthenticatorType: "localDevice",
  });
  await remember(db, options.challenge, registrant, now);
  return options;
}

/** 등록한 사용자와 패스키 ID. 등록 코드는 성공할 때 함께 지운다. */
export async function register(db: D1Database, site: Site, response: RegistrationResponseJSON, name: string, now: number) {
  const pending = await consume(db, response, now);
  if (!pending?.user_id) return refuse("register: 요청 값이 없거나 만료됨");
  // 등록은 이미 들어왔거나 등록 링크를 가진 사람만 하므로, 지금 쓰는 앱의 서명을 믿고 이 기기에 묶어 둔다
  const result = await verifyRegistrationResponse({
    response, expectedChallenge: pending.challenge, expectedOrigin: pending.app ?? site.origin, expectedRPID: site.hostname, requireUserVerification: true,
    supportedAlgorithmIDs: [-7, -257],
  }).catch((error: unknown) => refuse("register: 검증 실패", error));
  if (!result?.verified) return null;
  const { id, publicKey, counter, transports } = result.registrationInfo.credential;
  const { user_id: user, invite_hash: invite } = pending;
  const [saved] = await db.batch([
    // 등록 링크는 한 번만 쓸 수 있으므로 아직 남아 있을 때만 저장한다
    db.prepare(
      `INSERT INTO credentials (id, user_id, public_key, counter, transports, name, created_at, used_at, app_origin)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7, ?9 WHERE ?8 IS NULL OR EXISTS (SELECT 1 FROM invites WHERE code_hash = ?8 AND expires_at > ?7)
       ON CONFLICT (id) DO NOTHING RETURNING id`,
    ).bind(id, user, toBase64Url(publicKey), counter, JSON.stringify(transports ?? []), name, now, invite, pending.app),
    db.prepare("DELETE FROM invites WHERE code_hash = ?1").bind(invite),
  ]);
  return saved?.results.length ? { user, device: id } : refuse("register: 링크를 이미 썼거나 등록된 패스키");
}

export async function login(db: D1Database, site: Site, response: AuthenticationResponseJSON, now: number) {
  const pending = await consume(db, response, now);
  if (!pending || pending.user_id || typeof response.id !== "string") return refuse("login: 요청 값이 없거나 만료됨");
  const row = await db.prepare("SELECT id, user_id, public_key, counter, transports, app_origin FROM credentials WHERE id = ?1").bind(response.id)
    .first<{ id: string; user_id: string; public_key: string; counter: number; transports: string; app_origin: string | null }>();
  if (!row) return refuse("login: 등록되지 않은 패스키");
  // 앱 서명은 그 앱으로 등록한 기기에서만 받는다. 다른 앱이 이 패스키로 들어오는 것을 막는다
  const result = await verifyAuthenticationResponse({
    response, expectedChallenge: pending.challenge, expectedOrigin: row.app_origin ? [site.origin, row.app_origin] : site.origin, expectedRPID: site.hostname, requireUserVerification: true,
    credential: {
      id: row.id, publicKey: fromBase64Url(row.public_key), counter: row.counter,
      transports: JSON.parse(row.transports) as string[],
    },
  }).catch((error: unknown) => refuse("login: 검증 실패", error));
  if (!result?.verified) return null;
  await db.prepare("UPDATE credentials SET counter = ?2, used_at = ?3 WHERE id = ?1").bind(row.id, result.authenticationInfo.newCounter, now).run();
  return { user: row.user_id, device: row.id };
}
