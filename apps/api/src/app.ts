import {
  MOCK_ACCOUNTS, type ConnectOutcome, type ConnectResult, type Device, type DeviceCode, type EntryStatus, type ErrorBody, type ErrorCode,
  type MockAccount, type RefreshResult, type RefreshTarget,
} from "@memoa/contracts";
import { weekOf } from "@memoa/core";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { OWNER } from "./code";
import { connect, disconnect, enterWithKey, findOwner, looksLikeKey } from "./connection";
import { readDashboard, saveParty, saveTracked } from "./dashboard";
import type { Bindings, Connection, Runtime, Session } from "./env";
import { deviceCode, findInvite, listDevices, login, loginOptions, NAME_LIMIT, register, registrationOptions, removeDevice, useInvite } from "./passkey";
import { planAll, refresh } from "./refresh";
import { closeOthers, closeSession, connectMock, COOKIE, MOCK_PREFIX, openSession, SESSION_SECONDS, sessionOf } from "./session";

type Env = { Bindings: Bindings; Variables: { session: Session; connection: Connection } };

const STATUS = { bad_request: 400, invalid_code: 400, passkey: 400, unauthorized: 401, forbidden: 403, not_found: 404, too_many: 429, internal: 500, unavailable: 503 } as const;
const fail = (c: Context, code: ErrorCode) => c.json<ErrorBody>({ code }, STATUS[code]);

async function body(c: Context): Promise<Record<string, unknown>> {
  const value: unknown = await c.req.json().catch(() => null);
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** 내 PC에서만 열리는 주소. 공개 주소는 Cloudflare가 호스트로 나누므로 이 값이 될 수 없다 */
const isLocal = (c: Context) => ["localhost", "127.0.0.1"].includes(new URL(c.req.url).hostname);

function keyOf({ key }: Record<string, unknown>): string | null {
  const trimmed = typeof key === "string" ? key.trim() : key;
  return looksLikeKey(trimmed) ? trimmed : null;
}

function targetOf({ kind, id }: Record<string, unknown>): RefreshTarget | null {
  if (kind === "roster" || kind === "events") return { kind };
  return kind === "hero" && typeof id === "string" ? { kind, id } : null;
}

export function createApp(runtime: Runtime) {
  const app = new Hono<Env>().basePath("/api");

  app.use(bodyLimit({ maxSize: 64 * 1024 }));
  app.use(async (c, next) => {
    c.header("Cache-Control", "no-store");
    if (new URL(c.req.url).protocol === "http:" && !/(^|\.)localhost$|^127\.0\.0\.1$/.test(new URL(c.req.url).hostname)) return fail(c, "forbidden");
    // 다른 사이트에서 보낸 변경 요청을 막는다
    if (c.req.method !== "GET") {
      const site = c.req.header("Sec-Fetch-Site");
      const same = site ? site === "same-origin" : c.req.header("Origin") === new URL(c.req.url).origin;
      if (!same) return fail(c, "forbidden");
    }
    const from = c.req.header("CF-Connecting-IP") ?? "local";
    const limiter = new URL(c.req.url).pathname.startsWith("/api/auth/") ? c.env.ENTRY_LIMIT : c.env.API_LIMIT;
    if (limiter && !(await limiter.limit({ key: from })).success) return fail(c, "too_many");
    await next();
  });

  async function enter(c: Context<Env>, user: string, device: string | null) {
    await closeSession(c.env.DB, getCookie(c, COOKIE));
    const token = await openSession(c.env.DB, user, device, runtime.now());
    setCookie(c, COOKIE, token, {
      path: "/", httpOnly: true, sameSite: "Strict", maxAge: SESSION_SECONDS, secure: new URL(c.req.url).protocol === "https:",
    });
    return c.body(null, 204);
  }

  app.get("/auth/status", async (c) => {
    const { connection, devices } = await findOwner(c.env.DB);
    return c.json<EntryStatus>({ registered: devices > 0, keyEntry: connection !== null || (devices === 0 && isLocal(c)) });
  });

  app.post("/auth/register/options", async (c) => {
    // 이미 들어와 있으면 코드 없이 지금 기기를 등록한다
    let { code } = await body(c);
    if (code === undefined) {
      const session = await sessionOf(c.env.DB, getCookie(c, COOKIE), runtime.now());
      if (!session) return fail(c, "unauthorized");
      if (session.mock) return fail(c, "forbidden");
      ({ code } = await deviceCode(c.env.DB, session.user, runtime.now()));
    }
    if (typeof code !== "string") return fail(c, "bad_request");
    const options = await registrationOptions(c.env.DB, new URL(c.req.url), code, runtime.now());
    return options ? c.json(options) : fail(c, "invalid_code");
  });

  app.post("/auth/register", async (c) => {
    const { response, name } = await body(c);
    if (typeof name !== "string" || !name.trim() || name.length > NAME_LIMIT) return fail(c, "bad_request");
    const added = await register(c.env.DB, new URL(c.req.url), response as RegistrationResponseJSON, name.trim(), runtime.now());
    if (!added) return fail(c, "passkey");
    return enter(c, added.user, added.device);
  });

  app.post("/auth/login/options", async (c) => c.json(await loginOptions(c.env.DB, new URL(c.req.url), runtime.now())));

  app.post("/auth/login", async (c) => {
    const { response } = await body(c);
    const known = await login(c.env.DB, new URL(c.req.url), response as AuthenticationResponseJSON, runtime.now());
    return known ? enter(c, known.user, known.device) : fail(c, "passkey");
  });

  app.post("/auth/key", async (c) => {
    if (!c.env.KEY_SECRET) return fail(c, "unavailable");
    const input = await body(c);
    const key = keyOf(input);
    if (!key) return fail(c, "bad_request");
    // 공개 주소의 첫 시작은 배포한 사람이 받은 시작 링크의 코드가 있어야 한다
    const invite = typeof input["code"] === "string" ? await findInvite(c.env.DB, input["code"], runtime.now()) : null;
    const outcome = await enterWithKey(c.env.DB, runtime, c.env.KEY_SECRET, key, isLocal(c) || invite?.user === OWNER);
    if (outcome.status === "connected") {
      if (invite) await useInvite(c.env.DB, invite.hash);
      await enter(c, OWNER, null);
    }
    return c.json<ConnectOutcome>(outcome);
  });

  /** 내 PC에서 연 모의 서버에만 있는 입구 */
  app.post("/mock/session", async (c) => {
    if (!isLocal(c)) return fail(c, "not_found");
    const { account } = await body(c);
    if (!MOCK_ACCOUNTS.includes(account as MockAccount)) return fail(c, "bad_request");
    const user = MOCK_PREFIX + account;
    const connection = await connectMock(c.env.DB, user, account as MockAccount);
    await refresh(c.env.DB, connection, { kind: "roster" }, runtime, undefined);
    return enter(c, user, null);
  });

  app.delete("/session", async (c) => {
    await closeSession(c.env.DB, getCookie(c, COOKIE));
    deleteCookie(c, COOKIE, { path: "/" });
    return c.body(null, 204);
  });

  app.use(async (c, next) => {
    const session = await sessionOf(c.env.DB, getCookie(c, COOKIE), runtime.now());
    if (!session) return fail(c, "unauthorized");
    c.set("session", session);
    await next();
  });

  /** 저장된 기록 전체. 연결을 바꾼 뒤에도 쓰므로 세션을 다시 읽는다 */
  async function everything(c: Context<Env>) {
    const session = await sessionOf(c.env.DB, getCookie(c, COOKIE), runtime.now());
    return readDashboard(c.env.DB, session?.connection ?? null, runtime.now());
  }
  /** 바뀐 뒤의 기록. 지난 주 수익은 바뀌지 않으므로 다시 보내지 않는다 */
  const changed = (c: Context<Env>, week = weekOf(runtime.now())) => readDashboard(c.env.DB, c.var.connection, runtime.now(), week);

  app.get("/devices", async (c) => c.json<Device[]>(await listDevices(c.env.DB, c.var.session.user, c.var.session.device)));

  app.post("/devices/code", async (c) => {
    // 모의 계정으로 들어온 세션은 기기를 등록할 수 없다
    if (c.var.session.mock) return fail(c, "forbidden");
    return c.json<DeviceCode>(await deviceCode(c.env.DB, c.var.session.user, runtime.now()));
  });

  app.delete("/devices/:id", async (c) =>
    (await removeDevice(c.env.DB, c.var.session.user, c.req.param("id"))) ? c.body(null, 204) : fail(c, "not_found"));

  /** 지금 기기를 뺀 모든 곳에서 로그아웃한다 */
  app.delete("/sessions", async (c) => {
    await closeOthers(c.env.DB, c.var.session.user, getCookie(c, COOKIE)!);
    return c.body(null, 204);
  });

  app.get("/dashboard", async (c) => c.json(await readDashboard(c.env.DB, c.var.session.connection, runtime.now())));

  app.post("/connection", async (c) => {
    const { user, mock, connection } = c.var.session;
    // 모의 계정에는 실제 키를 넣을 수 없다
    if (mock) return fail(c, "forbidden");
    if (!c.env.KEY_SECRET) return fail(c, "unavailable");
    const input = await body(c);
    const key = keyOf(input);
    if (!key) return fail(c, "bad_request");
    const outcome = await connect(c.env.DB, runtime, c.env.KEY_SECRET, user, connection, key, input["replace"] === true);
    return c.json<ConnectResult>({ outcome, dashboard: await everything(c) });
  });

  // 여기부터는 넥슨 연결이나 남겨 둔 기록이 있어야 한다
  app.use(async (c, next) => {
    const { connection } = c.var.session;
    if (!connection) return fail(c, "not_found");
    c.set("connection", connection);
    await next();
  });

  app.delete("/connection", async (c) => {
    if (c.var.connection.mock) return fail(c, "forbidden");
    const { records } = await body(c);
    if (typeof records !== "boolean") return fail(c, "bad_request");
    await disconnect(c.env.DB, c.var.connection.id, records);
    return c.json(await everything(c));
  });

  app.put("/tracked", async (c) => {
    const { ids } = await body(c);
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string")) return fail(c, "bad_request");
    if (!(await saveTracked(c.env.DB, c.var.connection.id, ids))) return fail(c, "not_found");
    return c.json(await changed(c));
  });

  app.patch("/revenue/party", async (c) => {
    const { week, heroId, name, size } = await body(c);
    if (typeof week !== "string" || typeof heroId !== "string" || typeof name !== "string" || !Number.isInteger(size)) return fail(c, "bad_request");
    const saved = await saveParty(c.env.DB, c.var.connection.id, { week, heroId, name, size: size as number });
    return saved === "ok" ? c.json(await changed(c, week)) : fail(c, saved);
  });

  app.post("/refresh/plan", async (c) => c.json(await planAll(c.env.DB, c.var.connection, runtime.now())));

  app.post("/refresh", async (c) => {
    const target = targetOf(await body(c));
    if (!target) return fail(c, "bad_request");
    const outcome = await refresh(c.env.DB, c.var.connection, target, runtime, c.env.KEY_SECRET);
    if (!outcome) return fail(c, "not_found");
    return c.json<RefreshResult>({ outcome, dashboard: await changed(c) });
  });

  app.notFound((c) => fail(c, "not_found"));
  app.onError((error, c) => {
    console.error(error.name, error.message);
    return fail(c, "internal");
  });
  return app;
}
