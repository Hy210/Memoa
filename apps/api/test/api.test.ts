import type { Dashboard, DashboardPatch, RefreshPlan, RefreshResult, RefreshTarget } from "@memoa/contracts";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { createApp } from "../src/app";
import { mockTransport } from "../src/mock";
import { DAILY_LIMIT } from "../src/refresh";
import { openDatabase } from "./setup";

const MINUTE = 60_000;
const START = Date.parse("2026-12-22T13:00:00+09:00");

let store: Awaited<ReturnType<typeof openDatabase>>;
let db: D1Database;
let now = START;
/** 가짜 넥슨이 받은 경로. ocid가 있으면 ocid만 남긴다 */
let calls: string[] = [];
let slept: number[] = [];
/** ocid나 경로별로 바꿔 끼운 응답 */
let replies: Record<string, () => Response | Promise<Response>> = {};

const mock = mockTransport(() => now);
const app = createApp({
  now: () => now,
  sleep: async (ms) => { slept.push(ms); now += ms; },
  transport: async () => { throw new Error("모의 계정이 실제 넥슨을 호출했다"); },
  mock: async (request) => {
    const url = new URL(request.url);
    const key = url.searchParams.get("ocid") ?? url.pathname.split("/").at(-1)!;
    calls.push(key);
    return replies[key]?.() ?? mock(request);
  },
});

beforeAll(async () => {
  store = await openDatabase();
  db = store.db;
});
afterAll(() => store.close());
beforeEach(async () => {
  await store.clear();
  [now, calls, slept, replies] = [START, [], [], {}];
});

const send = (cookie: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  app.request(`http://localhost/api${path}`, {
    method,
    headers: { Cookie: cookie, "Sec-Fetch-Site": "same-origin", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }, { DB: db });

async function enter(account = "a"): Promise<string> {
  const response = await send("", "POST", "/mock/session", { account });
  expect(response.status).toBe(204);
  return response.headers.get("set-cookie")!.split(";")[0]!;
}
const board = async (cookie: string) => (await send(cookie, "GET", "/dashboard")).json() as Promise<Dashboard>;
const refresh = async (cookie: string, target: RefreshTarget) =>
  (await send(cookie, "POST", "/refresh", target)).json() as Promise<RefreshResult>;

/** 이름으로 추적을 저장하고 내부 ID를 같은 순서로 돌려준다 */
async function track(cookie: string, ...names: string[]): Promise<string[]> {
  const { heroes } = await board(cookie);
  const ids = names.map((name) => heroes.find((hero) => hero.name === name)!.id);
  expect((await send(cookie, "PUT", "/tracked", { ids })).status).toBe(200);
  calls = [];
  return ids;
}
const nexonError = (status: number, code: number) =>
  Response.json({ error: { name: `OPENAPI${String(code).padStart(5, "0")}`, message: "" } }, { status });
const hero = (id: string): RefreshTarget => ({ kind: "hero", id });

test("초기화 후 접속 전이면 지난주 보스 이름만 남기고 수익은 0으로 둔다", async () => {
  const cookie = await enter();
  const [id = ""] = await track(cookie, "별빛산책");
  const last = (await refresh(cookie, hero(id))).patch;
  const names = last.weeks![id]!.bosses.map(({ name }) => name);
  const cleared = last.ledger!["2026-12-17"]![id]!.sales.map(({ name }) => name);
  expect(cleared.length).toBeGreaterThan(0);
  replies["demo-1"] = () => Response.json({ boss_contents: [], weekly_contents: [] });

  now = Date.parse("2026-12-24T12:00:00+09:00");
  const { patch } = await refresh(cookie, hero(id));
  expect(patch.weeks![id]).toMatchObject({ bosses: [], past: { week: "2026-12-17" } });
  expect(patch.weeks![id]!.past!.bosses.map(({ name }) => name)).toEqual(names);
  expect(patch.ledger!["2026-12-24"]![id]!.sales).toEqual([]);

  // 목록이 이미 덮어써졌으면 지난주 수익 기록의 이름을 쓴다
  await db.prepare("UPDATE cache SET data = json_remove(data, '$.past') WHERE resource = ?").bind(`hero:${id}`).run();
  now += 6 * MINUTE;
  expect((await refresh(cookie, hero(id))).patch.weeks![id]!.past!.bosses.map(({ name }) => name)).toEqual(cleared);

  delete replies["demo-1"];
  now += 6 * MINUTE;
  const back = (await refresh(cookie, hero(id))).patch.weeks![id]!;
  expect(back.past).toBeUndefined();
  expect(back.bosses.map(({ name }) => name)).toEqual(names);
});

test("재방문은 저장본만 읽고 기한이 지난 뒤 명시적으로 요청할 때만 한 번 호출한다", async () => {
  const cookie = await enter();
  const [id = ""] = await track(cookie, "별빛산책");
  expect((await refresh(cookie, hero(id))).outcome).toEqual({ status: "updated" });
  for (let i = 0; i < 3; i++) await board(cookie);
  now += 5 * MINUTE - 1;
  expect((await refresh(cookie, hero(id))).outcome).toEqual({ status: "cached" });
  expect(calls).toEqual(["demo-1"]);
  now += 1;
  const { outcome, patch } = await refresh(cookie, hero(id));
  expect(outcome).toEqual({ status: "updated" });
  expect(patch.weeks![id]).toMatchObject({ fetchedAt: now });
  expect(calls).toEqual(["demo-1", "demo-1"]);
});

test("같은 캐릭터를 동시에 여러 번 요청해도 외부 호출은 한 번이다", async () => {
  const cookie = await enter();
  const [id = ""] = await track(cookie, "별빛산책");
  const results = await Promise.all(Array.from({ length: 6 }, () => refresh(cookie, hero(id))));
  expect(calls).toEqual(["demo-1"]);
  expect(results.filter((r) => r.outcome.status === "updated")).toHaveLength(1);
  for (const { outcome } of results)
    if (outcome.status === "failed") expect(outcome).toMatchObject({ code: "waiting", stop: false });
});

test("서로 다른 항목을 동시에 요청하면 호출 시각을 350ms 이상 벌린다", async () => {
  const cookie = await enter();
  const ids = await track(cookie, "별빛산책", "새벽나무", "달빛호수");
  now += MINUTE;
  await Promise.all(ids.map((id) => refresh(cookie, hero(id))));
  const { results } = await db.prepare("SELECT at FROM calls ORDER BY at DESC LIMIT 3").all<{ at: number }>();
  expect(results.slice(1).every((row, i) => results[i]!.at - row.at >= 350)).toBe(true);
  expect(slept.length).toBeGreaterThan(0);
});

test("5분이 지나지 않아도 한국 날짜가 바뀌면 다시 조회한다", async () => {
  now = Date.parse("2026-12-22T23:59:00+09:00");
  const cookie = await enter();
  const [id = ""] = await track(cookie, "별빛산책");
  await refresh(cookie, hero(id));
  now = Date.parse("2026-12-23T00:00:00+09:00");
  expect((await refresh(cookie, hero(id))).outcome).toEqual({ status: "updated" });
});

test("A 성공, B 404, C 성공, D 429 뒤에는 E를 요청해도 넥슨을 호출하지 않는다", async () => {
  const cookie = await enter();
  const ids = await track(cookie, "별빛산책", "여름여우", "달빛호수", "구름고래", "안개솔");
  replies["demo-4"] = () => new Response("비밀 원문", { status: 429, headers: { "Retry-After": "120" } });
  const outcomes = [];
  for (const id of ids) outcomes.push((await refresh(cookie, hero(id))).outcome);
  expect(outcomes).toMatchObject([
    { status: "updated" }, { code: "not_found", stop: false }, { status: "updated" },
    { code: "rate_limited", stop: true }, { code: "rate_limited", stop: true },
  ]);
  expect(calls).toEqual(["demo-1", "demo-5", "demo-3", "demo-4"]);
  const { weeks } = await board(cookie);
  expect(Object.keys(weeks).sort()).toEqual([ids[0], ids[2]].sort());

  const blocked = outcomes[4] as { retryAt: number };
  now = blocked.retryAt - 1;
  expect((await refresh(cookie, hero(ids[4]!))).outcome).toMatchObject({ code: "rate_limited" });
  now += 1;
  expect((await refresh(cookie, hero(ids[4]!))).outcome).toEqual({ status: "updated" });
});

test("Retry-After가 없거나 이상하면 15분을 기다린다", async () => {
  const cookie = await enter();
  const [id = ""] = await track(cookie, "별빛산책");
  for (const headers of [{}, { "Retry-After": "0" }, { "Retry-After": "이상한 값" }] as Record<string, string>[]) {
    const safe = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, /^[\x20-\x7e]*$/.test(v) ? v : "soon"]));
    replies["demo-1"] = () => new Response(null, { status: 429, headers: safe });
    const { outcome } = await refresh(cookie, hero(id));
    expect(outcome).toMatchObject({ code: "rate_limited", retryAt: now + 15 * MINUTE });
    now += 15 * MINUTE;
  }
});

test("실패 직후에는 1분을 기다리고 잘못된 응답이 정상 기록을 덮지 않는다", async () => {
  const cookie = await enter();
  const [id = ""] = await track(cookie, "별빛산책");
  const good = (await refresh(cookie, hero(id))).patch;
  now += 6 * MINUTE;
  for (const [reply, code, stop] of [
    [() => Response.json({ boss_contents: [] }), "invalid_response", false],
    [() => new Response("<html>"), "invalid_response", false],
    [() => new Response(null, { status: 500 }), "unavailable", true],
    [() => Promise.reject(new DOMException("", "TimeoutError")), "unavailable", true],
    [() => new Response(null, { status: 403 }), "credential", true],
    [() => nexonError(400, 3), "not_found", false],
    [() => nexonError(400, 5), "credential", true],
    [() => nexonError(400, 9), "preparing", false],
    [() => nexonError(400, 10), "maintenance", true],
    [() => nexonError(503, 11), "maintenance", true],
  ] as const) {
    replies["demo-1"] = reply;
    expect((await refresh(cookie, hero(id))).outcome).toMatchObject({ code, stop });
    const count = calls.length;
    now += MINUTE - 1000;
    expect((await refresh(cookie, hero(id))).outcome).toMatchObject({ code: "waiting" });
    expect(calls).toHaveLength(count);
    now += 1000;
  }
  const after = await board(cookie);
  expect([after.weeks, after.ledger]).toEqual([good.weeks, good.ledger]);
});

test("24시간 800회를 넘기지 않고 가장 오래된 호출이 빠지면 다시 허용한다", async () => {
  const cookie = await enter();
  const [first = "", second = ""] = await track(cookie, "별빛산책", "새벽나무");
  const oldest = (await db.prepare("SELECT min(at) AS at FROM calls").first<{ at: number }>())!.at;
  now += 10 * MINUTE;
  await db.prepare(
    `INSERT INTO calls SELECT connections.id, ?1 FROM connections, json_each(?2)`,
  ).bind(now - 1000, JSON.stringify(Array(DAILY_LIMIT - 2).fill(0))).run();
  expect((await refresh(cookie, hero(first))).outcome).toEqual({ status: "updated" });
  expect((await refresh(cookie, hero(second))).outcome).toEqual({
    status: "failed", code: "quota", retryAt: oldest + 86_400_000, stop: true,
  });
  expect(calls).toEqual(["demo-1"]);
  now = oldest + 86_400_000;
  expect((await refresh(cookie, hero(second))).outcome).toEqual({ status: "updated" });
});

test("늦게 온 응답은 다시 예약된 기록을 덮지 않는다", async () => {
  const cookie = await enter();
  const [id = ""] = await track(cookie, "별빛산책");
  let release!: (response: Response) => void;
  replies["demo-1"] = () => new Promise<Response>((resolve) => { release = resolve; });
  const slow = refresh(cookie, hero(id));
  await expect.poll(() => calls.length).toBe(1);
  now += 2 * MINUTE;
  delete replies["demo-1"];
  const { patch } = await refresh(cookie, hero(id));
  release(Response.json({ boss_contents: [], weekly_contents: [] }));
  await slow;
  const after = await board(cookie);
  expect([after.weeks, after.ledger]).toEqual([patch.weeks, patch.ledger]);
});

test("목요일 0시에 걸친 응답은 어느 주에도 저장하지 않는다", async () => {
  now = Date.parse("2026-12-23T23:59:59+09:00");
  const cookie = await enter();
  const [id = ""] = await track(cookie, "별빛산책");
  replies["demo-1"] = () => { now += 5000; return Response.json({ boss_contents: [], weekly_contents: [] }); };
  expect((await refresh(cookie, hero(id))).outcome).toMatchObject({ status: "failed", stop: false });
  const { weeks, ledger } = await board(cookie);
  expect([weeks, ledger]).toEqual([{}, {}]);
});

test("전체 새로고침은 만료된 항목만 고르고 2분을 기다린다", async () => {
  const cookie = await enter();
  const ids = await track(cookie, "별빛산책", "새벽나무");
  const plan = async () => (await send(cookie, "POST", "/refresh/plan")).json() as Promise<RefreshPlan>;
  // 명단은 들어올 때 조회했으므로 빠진다
  expect(await plan()).toEqual({ targets: [{ kind: "events" }, ...ids.map(hero)], retryAt: null });
  expect(calls).toEqual([]);
  expect(await plan()).toEqual({ targets: [], retryAt: START + 2 * MINUTE });
  now += 2 * MINUTE;
  for (const target of [{ kind: "events" } as const, ...ids.map(hero)]) await refresh(cookie, target);
  expect(await plan()).toEqual({ targets: [], retryAt: null });
});

test("추적 선택과 파티 인원은 다른 기기에서도 같고 재조회 뒤에도 남는다", async () => {
  const phone = await enter();
  const pc = await enter();
  const [id = ""] = await track(phone, "별빛산책");
  await refresh(phone, hero(id));
  const change = { week: "2026-12-17", heroId: id, name: "하드 스우", size: 2 };
  expect((await send(phone, "PATCH", "/revenue/party", change)).status).toBe(200);
  now += 6 * MINUTE;
  await refresh(pc, hero(id));
  const seen = await board(pc);
  expect(seen.tracked).toEqual([id]);
  expect(seen.ledger["2026-12-17"]?.[id]?.party).toEqual({ "하드 스우": 2 });
  expect((await send(pc, "PATCH", "/revenue/party", { ...change, size: 3 })).status).toBe(400);
  expect((await send(pc, "PATCH", "/revenue/party", { ...change, name: "하드 없는보스" })).status).toBe(404);
});

test("새 주의 첫 조회는 지난 파티 인원을 이어받고 이후 수정과 지난 주를 지킨다", async () => {
  const cookie = await enter();
  const [id = ""] = await track(cookie, "별빛산책");
  await refresh(cookie, hero(id));
  const change = { week: "2026-12-17", heroId: id, name: "하드 스우", size: 2 };
  await send(cookie, "PATCH", "/revenue/party", change);
  now += 7 * 24 * 60 * MINUTE;
  const next = { "하드 스우": 2 };
  expect((await refresh(cookie, hero(id))).patch.ledger?.["2026-12-24"]?.[id]?.party).toEqual(next);
  await send(cookie, "PATCH", "/revenue/party", { ...change, week: "2026-12-24", size: 1 });
  now += 6 * MINUTE;
  await refresh(cookie, hero(id));
  const { ledger } = await board(cookie);
  expect([ledger["2026-12-24"]?.[id]?.party, ledger["2026-12-17"]?.[id]?.party]).toEqual([{ "하드 스우": 1 }, next]);
});

test("메이플ID는 명단 순서만 저장하고 식별자는 보내지 않는다", async () => {
  const cookie = await enter();
  now += 61 * MINUTE;
  const character = (ocid: string, name: string) => ({ ocid, character_name: name, world_name: "루나", character_class: "팬텀", character_level: 260 });
  replies["list"] = () => Response.json({ account_list: [
    { account_id: "secret-1", character_list: [character("demo-1", "가")] },
    { account_id: "secret-2", character_list: [character("demo-2", "나")] },
  ] });
  const { patch } = await refresh(cookie, { kind: "roster" });
  expect(patch.heroes!.map((h) => [h.name, h.account]).sort()).toEqual([["가", 0], ["나", 1]]);
  expect(JSON.stringify(patch)).not.toContain("secret");
});

test("다른 사용자의 캐릭터를 읽거나 바꿀 수 없다", async () => {
  const [a, b] = [await enter("a"), await enter("b")];
  const [id = ""] = await track(a, "별빛산책");
  await refresh(a, hero(id));
  calls = [];
  const before = await board(a);
  const answers = await Promise.all([
    send(b, "POST", "/refresh", hero(id)),
    send(b, "PUT", "/tracked", { ids: [id] }),
    send(b, "PATCH", "/revenue/party", { week: "2026-12-17", heroId: id, name: "하드 스우", size: 2 }),
  ]);
  expect(answers.map((r) => r.status)).toEqual([404, 404, 404]);
  const other = await board(b);
  expect(other.heroes.some((h) => before.heroes.some((mine) => mine.id === h.id))).toBe(false);
  expect([other.weeks, other.ledger, other.tracked]).toEqual([{}, {}, []]);
  expect(await board(a)).toEqual(before);
  expect(calls).toEqual([]);
});

test("명단에서 사라진 캐릭터는 숨기고 돌아오면 추적과 기록을 되살린다", async () => {
  const cookie = await enter();
  const [id = ""] = await track(cookie, "별빛산책");
  await refresh(cookie, hero(id));
  now += 61 * MINUTE;
  replies["list"] = () => Response.json({ account_list: [{ character_list: [{ ocid: "demo-2", character_name: "새벽나무", character_level: 278 }] }] });
  const gone = (await refresh(cookie, { kind: "roster" })).patch;
  expect([gone.heroes!.map((h) => h.level), gone.tracked]).toEqual([[278], []]);
  now += 61 * MINUTE;
  replies = {};
  const back = (await refresh(cookie, { kind: "roster" })).patch;
  expect(back.tracked).toEqual([id]);
  expect((await board(cookie)).weeks[id]).toBeDefined();
});

test("세션이 없거나 끝났거나 만료되면 401이다", async () => {
  const [first, second] = [await enter(), await enter()];
  expect((await send("", "GET", "/dashboard")).status).toBe(401);
  await send(first, "DELETE", "/session");
  expect((await send(first, "GET", "/dashboard")).status).toBe(401);
  expect((await send(second, "GET", "/dashboard")).status).toBe(200);
  now += 30 * 86_400_000;
  expect((await send(second, "GET", "/dashboard")).status).toBe(401);
});

test("다른 사이트의 변경 요청과 외부 주소에서 온 모의 계정 요청을 거부한다", async () => {
  const cookie = await enter();
  const cross = { "Sec-Fetch-Site": "cross-site" };
  expect((await send(cookie, "PUT", "/tracked", { ids: [] }, cross)).status).toBe(403);
  expect((await send(cookie, "DELETE", "/session", undefined, cross)).status).toBe(403);
  const noHeaders = await app.request("http://localhost/api/session", { method: "DELETE", headers: { Cookie: cookie } }, { DB: db });
  expect(noHeaders.status).toBe(403);
  const outside = await app.request("https://memoa.example/api/mock/session", {
    method: "POST", headers: { "Sec-Fetch-Site": "same-origin" }, body: '{"account":"a"}',
  }, { DB: db });
  expect(outside.status).toBe(404);
});

test("응답에 ocid, 넥슨 원문, 캐시 허용이 없고 잘못된 요청은 JSON 오류다", async () => {
  const cookie = await enter();
  const [id = ""] = await track(cookie, "별빛산책");
  await refresh(cookie, hero(id));
  const response = await send(cookie, "GET", "/dashboard");
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.text()).not.toMatch(/ocid|demo-\d|registration_flag/);
  const session = await send("", "POST", "/mock/session", { account: "a" });
  expect(session.headers.get("set-cookie")).toMatch(/HttpOnly.*SameSite=Strict/);
  for (const [method, path, body, status] of [
    ["GET", "/nothing", undefined, 404], ["POST", "/refresh", { kind: "url", id: "https://example.com" }, 400],
    ["PUT", "/tracked", { ids: [1] }, 400], ["PUT", "/tracked", undefined, 400], ["PUT", "/tracked", { ids: ["x".repeat(70_000)] }, 400], ["PATCH", "/revenue/party", { size: 1.5 }, 400],
  ] as const) {
    const answer = await send(cookie, method, path, body);
    expect(answer.status, path).toBe(status);
    expect(await answer.json()).toHaveProperty("code");
  }
});

test("30일 동안 갱신하지 않은 넥슨 기록은 보여 주지 않고 다음 조회 때 지운다", async () => {
  const cookie = await enter();
  const [first = "", second = ""] = await track(cookie, "별빛산책", "새벽나무");
  await refresh(cookie, hero(first));
  now += 30 * 86_400_000 - 1;
  const again = await enter();
  expect((await board(again)).weeks[first]).toBeDefined();
  now += 1;
  const after = await board(again);
  expect(after.weeks).toEqual({});
  // 내가 계산한 수익 기록은 남는다
  expect(Object.keys(after.ledger)).toEqual(["2026-12-17"]);
  await refresh(again, hero(second));
  const { results } = await db.prepare("SELECT resource FROM cache WHERE resource LIKE 'hero:%'").all();
  expect(results).toEqual([{ resource: `hero:${second}` }]);
});

test("변경 뒤 응답은 바뀐 항목만 담고, 전체 조회는 모든 주를 담는다", async () => {
  const cookie = await enter();
  const [id = "", other = ""] = await track(cookie, "별빛산책", "새벽나무");
  await refresh(cookie, hero(other));
  await refresh(cookie, hero(id));
  now += 7 * 86_400_000;
  const { patch } = await refresh(cookie, hero(id));
  expect(Object.keys(patch).sort()).toEqual(["ledger", "now", "weeks"]);
  expect([Object.keys(patch.weeks!), Object.keys(patch.ledger!)]).toEqual([[id], ["2026-12-24"]]);
  expect(Object.keys((await refresh(cookie, { kind: "events" })).patch).sort()).toEqual(["events", "eventsAt", "now"]);
  const past = (await (await send(cookie, "PATCH", "/revenue/party", { week: "2026-12-17", heroId: id, name: "하드 스우", size: 2 })).json()) as DashboardPatch;
  expect(past.ledger).toMatchObject({ "2026-12-17": { [id]: { party: { "하드 스우": 2 } } } });
  expect(Object.keys((await board(cookie)).ledger).sort()).toEqual(["2026-12-17", "2026-12-24"]);
});

test("명단과 선택을 다시 저장해도 달라진 캐릭터만 쓴다", async () => {
  const cookie = await enter();
  const [id = ""] = await track(cookie, "별빛산책");
  const state = async () => (await db.prepare("SELECT id, level, tracked, listed, listed_at FROM heroes ORDER BY id").all()).results;
  const before = await state();
  now += 61 * MINUTE;
  await refresh(cookie, { kind: "roster" });
  await send(cookie, "PUT", "/tracked", { ids: [id] });
  expect(await state()).toEqual(before);
});

test("30일 경계에서 같은 대상의 재조회가 실패해도 만료 기록을 돌려주지 않는다", async () => {
  const cookie = await enter();
  const [id = ""] = await track(cookie, "별빛산책");
  await refresh(cookie, hero(id));
  await refresh(cookie, { kind: "events" });
  now += 30 * 86_400_000;
  const next = await enter();
  replies["demo-1"] = replies["notice-event"] = () => new Response(null, { status: 503 });
  const result = await refresh(next, hero(id));
  expect(result.outcome.status).toBe("failed");
  expect(result.patch.weeks).toBeUndefined();
  expect((await refresh(next, { kind: "events" })).patch.events).toBeUndefined();
});

test("수익은 최근 네 주차만 먼저 읽고 이전 주차와 파티 인원을 계정별로 불러온다", async () => {
  const cookie = await enter();
  const [id = ""] = await track(cookie, "별빛산책");
  await refresh(cookie, hero(id));
  const week = "2026-12-17";
  expect((await send(cookie, "PATCH", "/revenue/party", { week, heroId: id, name: "하드 스우", size: 2 })).status).toBe(200);
  for (const later of ["2026-12-24", "2026-12-31", "2027-01-07", "2027-01-14"]) {
    await db.prepare("INSERT INTO income SELECT connection_id, ?, hero_id, fetched_at, sales FROM income WHERE week = ?").bind(later, week).run();
  }
  const snapshot = await board(cookie);
  expect(snapshot.archive).toEqual([week]);
  expect(Object.keys(snapshot.ledger)).toHaveLength(4);
  const path = "/revenue/" + week;
  expect(await (await send(cookie, "GET", path)).json()).toMatchObject({ ledger: { [week]: { [id]: { party: { "하드 스우": 2 } } } } });
  expect(await (await send(await enter("b"), "GET", path)).json()).toMatchObject({ ledger: {} });
  expect((await send(cookie, "GET", "/revenue/invalid")).status).toBe(400);
});
