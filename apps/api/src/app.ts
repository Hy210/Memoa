import { MOCK_ACCOUNTS, type ErrorBody, type Device, type DeviceCode, type ErrorCode, type MockAccount, type RefreshResult, type RefreshTarget } from "@memoa/contracts";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { readDashboard, saveParty, saveTracked } from "./dashboard";
import type { Bindings, Runtime, Session } from "./env";
import { deviceCode, listDevices, login, loginOptions, NAME_LIMIT, register, registrationOptions, removeDevice } from "./passkey";
import { planAll, refresh } from "./refresh";
import { closeSession, connectMock, COOKIE, openSession, SESSION_SECONDS, sessionOf } from "./session";

type Env = { Bindings: Bindings; Variables: { session: Session } };

const STATUS = { bad_request: 400, invalid_code: 400, passkey: 400, unauthorized: 401, forbidden: 403, not_found: 404, internal: 500, unavailable: 503 } as const;
const fail = (c: Context, code: ErrorCode) => c.json<ErrorBody>({ code }, STATUS[code]);

async function body(c: Context): Promise<Record<string, unknown>> {
  const value: unknown = await c.req.json().catch(() => null);
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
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
    if (c.env.NEXON !== "mock") return fail(c, "unavailable");
    // 다른 사이트에서 보낸 변경 요청을 막는다
    if (c.req.method !== "GET") {
      const site = c.req.header("Sec-Fetch-Site");
      const same = site ? site === "same-origin" : c.req.header("Origin") === new URL(c.req.url).origin;
      if (!same) return fail(c, "forbidden");
    }
    await next();
  });

  async function enter(c: Context<Env>, user: string, credential: string | null) {
    await closeSession(c.env.DB, getCookie(c, COOKIE));
    const token = await openSession(c.env.DB, user, credential, runtime.now());
    setCookie(c, COOKIE, token, {
      path: "/", httpOnly: true, sameSite: "Strict", maxAge: SESSION_SECONDS, secure: new URL(c.req.url).protocol === "https:",
    });
    const session = await sessionOf(c.env.DB, token, runtime.now());
    if (session) await refresh(c.env.DB, session.connection, { kind: "roster" }, runtime);
    return c.body(null, 204);
  }

  app.post("/auth/register/options", async (c) => {
    const { code } = await body(c);
    if (typeof code !== "string") return fail(c, "bad_request");
    const options = await registrationOptions(c.env.DB, new URL(c.req.url), code, runtime.now());
    return options ? c.json(options) : fail(c, "invalid_code");
  });

  app.post("/auth/register", async (c) => {
    const { response, name } = await body(c);
    if (typeof name !== "string" || !name.trim() || name.length > NAME_LIMIT) return fail(c, "bad_request");
    const added = await register(c.env.DB, new URL(c.req.url), response as RegistrationResponseJSON, name.trim(), runtime.now());
    if (!added) return fail(c, "passkey");
    await connectMock(c.env.DB, added.user, "a");
    return enter(c, added.user, added.credential);
  });

  app.post("/auth/login/options", async (c) => c.json(await loginOptions(c.env.DB, new URL(c.req.url), runtime.now())));

  app.post("/auth/login", async (c) => {
    const { response } = await body(c);
    const known = await login(c.env.DB, new URL(c.req.url), response as AuthenticationResponseJSON, runtime.now());
    return known ? enter(c, known.user, known.credential) : fail(c, "passkey");
  });

  /** 내 PC에서 연 모의 서버에만 있는 입구 */
  app.post("/mock/session", async (c) => {
    if (!["localhost", "127.0.0.1"].includes(new URL(c.req.url).hostname)) return fail(c, "not_found");
    const { account } = await body(c);
    if (!MOCK_ACCOUNTS.includes(account as MockAccount)) return fail(c, "bad_request");
    const user = `mock-${account}`;
    await connectMock(c.env.DB, user, account as MockAccount);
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

  const dashboard = (c: Context<Env>) => readDashboard(c.env.DB, c.var.session.connection.id, runtime.now());

  app.get("/devices", async (c) => c.json<Device[]>(await listDevices(c.env.DB, c.var.session.user, c.var.session.credential)));

  app.post("/devices/code", async (c) => {
    // 모의 계정으로 들어온 세션은 기기를 등록할 수 없다
    if (!c.var.session.credential) return fail(c, "forbidden");
    return c.json<DeviceCode>(await deviceCode(c.env.DB, c.var.session.user, runtime.now()));
  });

  app.delete("/devices/:id", async (c) =>
    (await removeDevice(c.env.DB, c.var.session.user, c.req.param("id"))) ? c.body(null, 204) : fail(c, "not_found"));

  app.get("/dashboard", async (c) => c.json(await dashboard(c)));

  app.put("/tracked", async (c) => {
    const { ids } = await body(c);
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string")) return fail(c, "bad_request");
    if (!(await saveTracked(c.env.DB, c.var.session.connection.id, ids))) return fail(c, "not_found");
    return c.json(await dashboard(c));
  });

  app.patch("/revenue/party", async (c) => {
    const { week, heroId, name, size } = await body(c);
    if (typeof week !== "string" || typeof heroId !== "string" || typeof name !== "string" || !Number.isInteger(size)) return fail(c, "bad_request");
    const saved = await saveParty(c.env.DB, c.var.session.connection.id, { week, heroId, name, size: size as number });
    return saved === "ok" ? c.json(await dashboard(c)) : fail(c, saved);
  });

  app.post("/refresh/plan", async (c) => c.json(await planAll(c.env.DB, c.var.session.connection, runtime.now())));

  app.post("/refresh", async (c) => {
    const target = targetOf(await body(c));
    if (!target) return fail(c, "bad_request");
    const outcome = await refresh(c.env.DB, c.var.session.connection, target, runtime);
    if (!outcome) return fail(c, "not_found");
    return c.json<RefreshResult>({ outcome, dashboard: await dashboard(c) });
  });

  app.notFound((c) => fail(c, "not_found"));
  app.onError((error, c) => {
    console.error(error.name, error.message);
    return fail(c, "internal");
  });
  return app;
}
