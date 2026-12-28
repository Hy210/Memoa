import type { ConnectResult, Device, DeviceCode, NoticeImage, Person, RefreshResult, RefreshTarget } from "@memoa/contracts";
import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import { connect, disconnect, keyOf } from "../connection";
import { purgeReports } from "../report";
import { readDashboard, readRevenueWeek, saveParty, saveTracked } from "../dashboard";
import { deviceCode, guessDevice, listDevices, removeDevice } from "../devices";
import type { Runtime } from "../env";
import { body, fail, keepCookie, type App, type Env } from "../http";
import { failureOf, guildRoutes } from "./guild";
import { findPerson } from "../person";
import { isNickname } from "@memoa/core";
import { lookOf } from "../look";
import { sundayImage } from "../notice";
import { assistantRoutes } from "../assistant";
import { planAll, refresh } from "../refresh";
import { closeOthers, COOKIE, renewSession, sessionOf } from "../session";

function targetOf({ kind, id }: Record<string, unknown>): RefreshTarget | null {
  if (kind === "roster" || kind === "events") return { kind };
  return kind === "hero" && typeof id === "string" ? { kind, id } : null;
}

/** 로그인한 사용자의 경로. 모든 조회와 변경은 세션에서 얻은 사용자와 연결로만 한다. */
export function recordRoutes(app: App, runtime: Runtime) {
  app.use(async (c, next) => {
    const session = await sessionOf(c.env.DB, getCookie(c, COOKIE), runtime.now());
    if (!session) return fail(c, "unauthorized");
    // 계속 쓰는 동안에는 로그인이 끝나지 않는다
    if (await renewSession(c.env.DB, session, guessDevice(c.req.header("User-Agent")), runtime.now())) keepCookie(c, getCookie(c, COOKIE)!);
    c.set("session", session);
    await next();
  });
  assistantRoutes(app,runtime);

  /** 연결을 바꾼 뒤의 기록 전체. 연결이 달라졌으므로 세션을 다시 읽는다 */
  async function everything(c: Context<Env>) {
    const session = await sessionOf(c.env.DB, getCookie(c, COOKIE), runtime.now());
    return readDashboard(c.env.DB, session ?? c.var.session, runtime.now());
  }

  app.get("/devices", async (c) => c.json<Device[]>(await listDevices(c.env.DB, c.var.session, runtime.now())));

  app.post("/devices/code", async (c) => {
    // 모의 계정은 내 PC에서만 쓰므로 다른 기기를 추가할 수 없다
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

  app.get("/dashboard", async (c) => c.json(await readDashboard(c.env.DB, c.var.session, runtime.now())));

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

  guildRoutes(app, runtime);

  app.delete("/connection", async (c) => {
    if (c.var.connection.mock) return fail(c, "forbidden");
    const { records } = await body(c);
    if (typeof records !== "boolean") return fail(c, "bad_request");
    await disconnect(c.env.DB, c.var.connection.id, records);
    // 지우지 못한 신고는 매일 도는 예약 실행이 다시 지운다
    if (records) await purgeReports(c.env, runtime);
    return c.json(await everything(c));
  });

  app.put("/tracked", async (c) => {
    const { ids } = await body(c);
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string")) return fail(c, "bad_request");
    const patch = await saveTracked(c.env.DB, c.var.connection.id, ids, runtime.now());
    return patch ? c.json(patch) : fail(c, "not_found");
  });

  app.get("/revenue/:week", async c => {
    const week = c.req.param("week");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) return fail(c, "bad_request");
    return c.json(await readRevenueWeek(c.env.DB, c.var.connection.id, week, runtime.now()));
  });

  app.patch("/revenue/party", async (c) => {
    const { week, heroId, name, size } = await body(c);
    if (typeof week !== "string" || typeof heroId !== "string" || typeof name !== "string" || !Number.isInteger(size)) return fail(c, "bad_request");
    const saved = await saveParty(c.env.DB, c.var.connection.id, { week, heroId, name, size: size as number }, runtime.now());
    return typeof saved === "string" ? fail(c, saved) : c.json(saved);
  });

  app.post("/sunday", async (c) => {
    const { id } = await body(c);
    if (!Number.isInteger(id)) return fail(c, "bad_request");
    const found = await sundayImage(c.env, runtime, c.var.connection, id as number);
    return found ? c.json<NoticeImage>(found) : fail(c, "unavailable");
  });

  /** 캐릭터의 실제 모습. 보여 줄 그림이 없으면 204 */
  const picture = (c: Context<Env>, image: string | null) =>
    image
      ? c.body(Uint8Array.from(atob(image), (char) => char.charCodeAt(0)), 200, { "Content-Type": "image/png", "X-Content-Type-Options": "nosniff" })
      : c.body(null, 204);
  app.get("/heroes/:id/look", async (c) => picture(c, await lookOf(c.env, runtime, c.var.connection, { id: c.req.param("id") })));

  app.post("/person/look", async (c) => {
    if (c.var.connection.mock) return fail(c, "forbidden");
    const { name } = await body(c);
    if (typeof name !== "string" || !isNickname(name)) return fail(c, "bad_request");
    return picture(c, await lookOf(c.env, runtime, c.var.connection, { name }));
  });

  /** 내 캐릭터는 id, 다른 사람은 닉네임으로 찾는다. */
  app.post("/person", async (c) => {
    if (c.var.connection.mock) return fail(c, "forbidden");
    const { id, name, need } = await body(c);
    if (need !== "power" && need !== "gear" && need !== "profile") return fail(c, "bad_request");
    const who = typeof id === "string" ? { id } : typeof name === "string" && isNickname(name) ? { name } : null;
    if (!who) return fail(c, "bad_request");
    try {
      return c.json<Person>(await findPerson(c.env, runtime, c.var.connection, who, need));
    } catch (error) {
      return fail(c, "unavailable", failureOf(error));
    }
  });

  app.post("/refresh/plan", async (c) => c.json(await planAll(c.env.DB, c.var.connection, runtime.now())));

  app.post("/refresh", async (c) => {
    const target = targetOf(await body(c));
    if (!target) return fail(c, "bad_request");
    const result = await refresh(c.env.DB, c.var.connection, target, runtime, c.env.KEY_SECRET);
    return result ? c.json<RefreshResult>(result) : fail(c, "not_found");
  });
}
