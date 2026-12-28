import { MOCK_ACCOUNTS, type ConnectOutcome, type EntryStatus, type MockAccount } from "@memoa/contracts";
import { deleteCookie, getCookie } from "hono/cookie";
import { OWNER } from "../code";
import { enterWithKey, findOwner, keyOf } from "../connection";
import { findInvite, useInvite } from "../devices";
import type { Runtime } from "../env";
import { body, enter, fail, isLocal, type App } from "../http";
import { refresh } from "../refresh";
import { closeSession, connectMock, COOKIE, MOCK_PREFIX } from "../session";

/** 로그인하지 않고 쓰는 경로 */
export function authRoutes(app: App, runtime: Runtime) {
  app.get("/auth/status", async (c) => {
    const started = (await findOwner(c.env.DB)) !== null;
    return c.json<EntryStatus>({ started, keyEntry: started || isLocal(c) });
  });

  /** 로그인된 기기에서 만든 QR이나 시작 링크로 들어온다 */
  app.post("/auth/code", async (c) => {
    const { code } = await body(c);
    const user = typeof code === "string" ? await useInvite(c.env.DB, code, runtime.now()) : null;
    return user ? enter(c, runtime, user) : fail(c, "invalid_code");
  });

  app.post("/auth/key", async (c) => {
    if (!c.env.KEY_SECRET) return fail(c, "unavailable");
    const input = await body(c);
    const key = keyOf(input);
    if (!key) return fail(c, "bad_request");
    // 공개 주소의 첫 시작은 배포한 사람이 받은 시작 링크의 코드가 있어야 한다
    const code = typeof input["code"] === "string" ? input["code"] : null;
    const invited = code !== null && (await findInvite(c.env.DB, code, runtime.now())) === OWNER;
    const outcome = await enterWithKey(c.env.DB, runtime, c.env.KEY_SECRET, key, isLocal(c) || invited);
    if (outcome.status === "connected") {
      if (code !== null && invited) await useInvite(c.env.DB, code, runtime.now());
      await enter(c, runtime, OWNER);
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
    return enter(c, runtime, user);
  });

  app.delete("/session", async (c) => {
    await closeSession(c.env.DB, getCookie(c, COOKIE));
    deleteCookie(c, COOKIE, { path: "/" });
    return c.body(null, 204);
  });
}
