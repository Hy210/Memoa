import type { ErrorBody, ErrorCode, NexonFailure } from "@memoa/contracts";
import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { Hono } from "hono/quick";
import { guessDevice } from "./devices";
import type { Bindings, Connection, Runtime, Session } from "./env";
import { closeSession, COOKIE, openSession, SESSION_SECONDS } from "./session";

export type Env = { Bindings: Bindings; Variables: { session: Session; connection: Connection } };
/** hono/quick은 서버가 깨어난 직후의 첫 요청이 빠르다 */
export const newApp = () => new Hono<Env>().basePath("/api");
export type App = ReturnType<typeof newApp>;

const STATUS = {
  bad_request: 400, invalid_code: 400, unauthorized: 401, forbidden: 403, not_found: 404, too_many: 429, internal: 500, unavailable: 503,
} as const satisfies Record<ErrorCode, number>;

export const fail = (c: Context, code: ErrorCode, nexon?: NexonFailure) => c.json<ErrorBody>({ code, ...(nexon && { nexon }) }, STATUS[code]);

/** 본문은 커도 몇 KB다. 썬데이 그림만 따로 정한다. */
export const BODY_LIMIT = 64 * 1024;

/** 객체가 아니거나 너무 긴 본문은 빈 객체로 본다. 값은 쓰는 곳에서 하나씩 확인한다. */
export async function body(c: Context, limit = BODY_LIMIT): Promise<Record<string, unknown>> {
  const text = await c.req.text();
  if (text.length > limit) return {};
  let value: unknown = null;
  try {
    value = JSON.parse(text);
  } catch {
    // 빈 객체로 본다
  }
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** 내 PC에서만 열리는 주소. 공개 주소는 Cloudflare가 호스트로 나누므로 이 값이 될 수 없다 */
export const isLocal = (c: Context) => ["localhost", "127.0.0.1"].includes(new URL(c.req.url).hostname);

/** 브라우저도 서버의 세션과 같은 기간만 쿠키를 둔다. */
export const keepCookie = (c: Context<Env>, token: string) => setCookie(c, COOKIE, token, {
  path: "/", httpOnly: true, sameSite: "Strict", maxAge: SESSION_SECONDS, secure: new URL(c.req.url).protocol === "https:",
});

/** 이전 세션을 끊고 새 세션을 연다. */
export async function enter(c: Context<Env>, runtime: Runtime, user: string) {
  await closeSession(c.env.DB, getCookie(c, COOKIE));
  keepCookie(c, await openSession(c.env.DB, user, guessDevice(c.req.header("User-Agent")) ?? "내 기기", runtime.now()));
  return c.body(null, 204);
}
