import { MOCK_ACCOUNTS, type ConnectOutcome, type EntryStatus, type MockAccount } from "@memoa/contracts";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { deleteCookie, getCookie } from "hono/cookie";
import { loginOptions, type Registrant } from "../challenge";
import { OWNER } from "../code";
import { enterWithKey, findOwner, keyOf } from "../connection";
import { findInvite, NAME_LIMIT, useInvite } from "../devices";
import type { Runtime } from "../env";
import { body, enter, fail, isLocal, type App } from "../http";
import { refresh } from "../refresh";
import { closeSession, connectMock, COOKIE, MOCK_PREFIX, sessionOf } from "../session";

/** 패스키를 확인할 때만 불러온다. 서버가 깨어날 때마다 준비하면 무료 플랜의 CPU 10ms를 넘는다. */
const passkey = () => import("../passkey");

/** 로그인하지 않고 쓰는 경로 */
export function authRoutes(app: App, runtime: Runtime) {
  app.get("/auth/status", async (c) => {
    const { connection, devices } = await findOwner(c.env.DB);
    return c.json<EntryStatus>({ registered: devices > 0, keyEntry: connection !== null || (devices === 0 && isLocal(c)) });
  });

  app.post("/auth/register/options", async (c) => {
    const { code } = await body(c);
    const now = runtime.now();
    let registrant: Registrant;
    if (code === undefined) {
      // 이미 들어와 있으면 링크 없이 지금 기기를 등록한다
      const session = await sessionOf(c.env.DB, getCookie(c, COOKIE), now);
      if (!session) return fail(c, "unauthorized");
      if (session.mock) return fail(c, "forbidden");
      registrant = { user: session.user, invite: null };
    } else {
      const invite = typeof code === "string" ? await findInvite(c.env.DB, code, now) : null;
      if (!invite) return fail(c, "invalid_code");
      registrant = { user: invite.user, invite: invite.hash };
    }
    return c.json(await (await passkey()).registrationOptions(c.env.DB, new URL(c.req.url), registrant, now));
  });

  app.post("/auth/register", async (c) => {
    const { response, name } = await body(c);
    if (typeof name !== "string" || !name.trim() || name.length > NAME_LIMIT) return fail(c, "bad_request");
    const added = await (await passkey()).register(c.env.DB, new URL(c.req.url), response as RegistrationResponseJSON, name.trim(), runtime.now());
    if (!added) return fail(c, "passkey");
    return enter(c, runtime, added.user, added.device);
  });

  app.post("/auth/login/options", async (c) => c.json(await loginOptions(c.env.DB, new URL(c.req.url), runtime.now())));

  app.post("/auth/login", async (c) => {
    const { response } = await body(c);
    const known = await (await passkey()).login(c.env.DB, new URL(c.req.url), response as AuthenticationResponseJSON, runtime.now());
    return known ? enter(c, runtime, known.user, known.device) : fail(c, "passkey");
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
      await enter(c, runtime, OWNER, null);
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
    return enter(c, runtime, user, null);
  });

  app.delete("/session", async (c) => {
    await closeSession(c.env.DB, getCookie(c, COOKIE));
    deleteCookie(c, COOKIE, { path: "/" });
    return c.body(null, 204);
  });
}
