import { readFileSync } from "node:fs";
import type { ConnectOutcome, ConnectResult, Dashboard, Device, DeviceCode, RefreshResult } from "@memoa/contracts";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { createApp } from "../src/app";
import { guessDevice } from "../src/devices";
import { cleanCode, newCode, OWNER, sha256 } from "../src/code";
import { mockTransport } from "../src/mock";
import { seal, unseal } from "../src/vault";
import { openDatabase } from "./setup";

const MINUTE = 60_000;
const ORIGIN = "https://memoa.example";
const SECRET = btoa("0123456789abcdef0123456789abcdef");
const KEY_A = "test_key_a_0123456789";
const KEY_A2 = "test_key_a_reissued_0123456789";
const KEY_B = "test_key_b_0123456789";

let store: Awaited<ReturnType<typeof openDatabase>>;
let now = 0;
/** 실제 넥슨 자리에 끼운 가짜. 받은 키를 기록한다 */
let keys: string[] = [];
let reply: (() => Response) | null = null;
const fake = mockTransport(() => now);
const app = createApp({
  now: () => now,
  sleep: async () => {},
  mock: fake,
  transport: async (request) => {
    keys.push(request.headers.get("x-nxopen-api-key") ?? "");
    // KEY_B는 캐릭터가 전혀 다른 계정이다
    return reply?.() ?? fake(keys.at(-1) === KEY_B ? new Request(request, { headers: { "x-nxopen-api-key": "b" } }) : request);
  },
});

beforeAll(async () => { store = await openDatabase(); });
afterAll(() => store.close());
beforeEach(async () => {
  await store.clear();
  [keys, reply] = [[], null];
  now = Date.parse("2026-12-22T13:00:00+09:00");
});

const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const ANDROID = "Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36";
const DAY = 86_400_000;
const send = async (cookie: string, method: string, path: string, body?: unknown, agent = WINDOWS) =>
  app.request(`${ORIGIN}/api${path}`, {
    method, headers: { Cookie: cookie, "Sec-Fetch-Site": "same-origin", "User-Agent": agent },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }, { DB: store.db, KEY_SECRET: SECRET });
const read = async <T>(answer: Promise<Response>) => (await answer).json() as Promise<T>;
const cookieOf = (response: Response) => response.headers.get("set-cookie")!.split(";")[0]!;

/** scripts/invite.mjs와 같은 내용을 넣는다 */
async function invite(): Promise<string> {
  const code = newCode();
  await store.db.batch([
    store.db.prepare("INSERT INTO users (id) VALUES (?1) ON CONFLICT DO NOTHING").bind(OWNER),
    store.db.prepare("INSERT INTO invites VALUES (?1, ?2, ?3)").bind(await sha256(cleanCode(code)), OWNER, now + 24 * 60 * MINUTE),
  ]);
  return code;
}
const link = (code: string, agent?: string) => send("", "POST", "/auth/code", { code }, agent);
/** 시작 링크와 넥슨 키로 들어온 세션 */
async function owner(): Promise<string> {
  const entered = await send("", "POST", "/auth/key", { key: KEY_A, code: await invite() });
  expect(await outcomeOf(entered.clone())).toEqual({ status: "connected" });
  return cookieOf(entered);
}
const connect = (cookie: string, key: string, replace?: boolean) => read<ConnectResult>(send(cookie, "POST", "/connection", { key, replace }));
const status = async (cookie: string) => (await send(cookie, "GET", "/dashboard")).status;

test("시작 링크로 들어온 뒤에는 쓰는 동안 로그인이 이어지고, 30일 동안 쓰지 않으면 끝난다", async () => {
  expect(await read(send("", "GET", "/auth/status"))).toEqual({ started: false, keyEntry: false });
  const cookie = await owner();
  expect(await read(send("", "GET", "/auth/status"))).toEqual({ started: true, keyEntry: true });
  // 방금 썼으면 기한을 다시 쓰지 않는다
  expect((await send(cookie, "GET", "/dashboard")).headers.get("set-cookie")).toBeNull();
  for (let i = 0; i < 3; i++) {
    now += 29 * DAY;
    const answer = await send(cookie, "GET", "/dashboard");
    expect(answer.status).toBe(200);
    expect(answer.headers.get("set-cookie")).toMatch(/^memoa_session=.+Max-Age=2592000;.*HttpOnly; Secure; SameSite=Strict/);
    expect(cookieOf(answer)).toBe(cookie);
  }
  now += 30 * DAY;
  expect(await status(cookie)).toBe(401);
});

test("링크의 코드는 한 번만, 기한 안에만 쓸 수 있고 원본은 저장하지 않는다", async () => {
  const code = await invite();
  const { results } = await store.db.prepare("SELECT * FROM invites").all();
  expect(JSON.stringify(results)).not.toContain(cleanCode(code));
  for (const wrong of ["AAAA-BBBB-CCCC", "", 1, null]) expect((await send("", "POST", "/auth/code", { code: wrong })).status).toBe(400);
  // 두 기기가 같은 코드를 동시에 써도 하나만 들어온다. 대소문자와 구분 기호는 무시한다
  const both = await Promise.all([code, code.toLowerCase().replaceAll("-", " ")].map((text) => link(text)));
  expect(both.map((r) => r.status).sort()).toEqual([204, 400]);

  const late = await invite();
  now += 24 * 60 * MINUTE;
  expect(await read(link(late))).toEqual({ code: "invalid_code" });
});

test("QR로 추가한 기기는 같은 기록을 보고, 목록에서 로그아웃시킬 수 있다", async () => {
  const onPc = await owner();
  const old = await read<DeviceCode>(send(onPc, "POST", "/devices/code"));
  const { code, expiresAt } = await read<DeviceCode>(send(onPc, "POST", "/devices/code"));
  expect(expiresAt).toBe(now + 10 * MINUTE);
  expect((await link(old.code)).status).toBe(400);
  const onPhone = cookieOf(await link(code, ANDROID));

  const { heroes } = await read<Dashboard>(send(onPc, "GET", "/dashboard"));
  await send(onPc, "PUT", "/tracked", { ids: [heroes[0]!.id] });
  expect((await read<Dashboard>(send(onPhone, "GET", "/dashboard", undefined, ANDROID))).tracked).toEqual([heroes[0]!.id]);

  const devices = await read<Device[]>(send(onPc, "GET", "/devices"));
  expect(devices.map((d) => [d.name, d.current]).sort()).toEqual([["Windows · 크롬", true], ["안드로이드 · 삼성 인터넷", false]]);
  // 목록의 값으로는 로그인할 수 없다
  expect(JSON.stringify(devices)).not.toContain(onPhone.split("=")[1]);
  const phone = devices.find((d) => !d.current)!;
  expect((await send(onPc, "DELETE", `/devices/${phone.id}`)).status).toBe(204);
  expect([await status(onPhone), await status(onPc)]).toEqual([401, 200]);
  expect((await send(onPc, "DELETE", `/devices/${phone.id}`)).status).toBe(404);
});

test("모의 계정은 남의 기기를 보거나 로그아웃시키거나 QR을 만들 수 없다", async () => {
  const [mine] = await read<Device[]>(send(await owner(), "GET", "/devices"));
  const entered = await app.request("http://localhost/api/mock/session", {
    method: "POST", headers: { "Sec-Fetch-Site": "same-origin" }, body: '{"account":"b"}',
  }, { DB: store.db, KEY_SECRET: SECRET });
  const mock = cookieOf(entered);
  expect((await read<Device[]>(send(mock, "GET", "/devices"))).map((d) => d.current)).toEqual([true]);
  expect((await send(mock, "DELETE", `/devices/${mine!.id}`)).status).toBe(404);
  expect((await send(mock, "POST", "/devices/code")).status).toBe(403);
  for (const [method, path] of [["GET", "/devices"], ["POST", "/devices/code"], ["DELETE", `/devices/${mine!.id}`]] as const)
    expect((await send("", method, path)).status).toBe(401);
});

test("모든 기기를 잃어도 새 시작 링크로 같은 기록에 돌아온다", async () => {
  const before = await read<Dashboard>(send(await owner(), "GET", "/dashboard"));
  const after = await read<Dashboard>(send(cookieOf(await link(await invite())), "GET", "/dashboard"));
  expect(after.heroes).toEqual(before.heroes);
});

test("넥슨 키는 암호화해 저장하고 응답과 DB, 로그 어디에도 원문이 없다", async () => {
  const logs: string[] = [];
  const spies = (["log", "warn", "error"] as const).map((level) => vi.spyOn(console, level).mockImplementation((...args) => void logs.push(args.join(" "))));
  const cookie = cookieOf(await link(await invite()));
  const connected = await (await send(cookie, "POST", "/connection", { key: `  ${KEY_A}\n` })).text();
  reply = () => Response.json({ error: { name: "OPENAPI00005", message: KEY_A } }, { status: 400 });
  const rejected = await (await send(cookie, "POST", "/refresh", { kind: "events" })).text();
  expect(rejected).toContain('"credential"');
  const dashboard = await (await send(cookie, "GET", "/dashboard")).text();
  const { results: tables } = await store.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_%' ESCAPE '\\'").all<{ name: string }>();
  const dump = await Promise.all(tables.map(async ({ name }) => JSON.stringify((await store.db.prepare(`SELECT * FROM "${name}"`).all()).results)));
  spies.forEach((spy) => spy.mockRestore());
  expect(dump.join()).toContain('"v1.');
  expect([connected, rejected, dashboard, ...dump, ...logs].join()).not.toContain(KEY_A);
  expect(keys).toEqual([KEY_A, KEY_A]);
});

test("암호화한 키는 다른 연결이나 다른 비밀로 풀리지 않는다", async () => {
  const sealed = await seal(SECRET, "a", KEY_A);
  expect(await seal(SECRET, "a", KEY_A)).not.toBe(sealed);
  expect(await unseal(SECRET, "a", sealed)).toBe(KEY_A);
  const other = btoa("another-secret-another-secret-32");
  const wrong: Parameters<typeof unseal>[] = [
    [SECRET, "b", sealed], [other, "a", sealed], [undefined, "a", sealed], [SECRET, "a", `${sealed.slice(0, -4)}AAAA`], [SECRET, "a", "x"],
  ];
  for (const args of wrong) expect(await unseal(...args)).toBeNull();
  await expect(seal(btoa("short"), "a", KEY_A)).rejects.toThrow();
});

test("거부된 키는 저장하지 않고 기존 연결을 그대로 둔다", async () => {
  const cookie = await owner();
  const saved = () => store.db.prepare("SELECT id, credential FROM connections").all();
  const before = (await saved()).results;
  for (const [name, code] of [["OPENAPI00005", "credential"], ["OPENAPI00010", "maintenance"]] as const) {
    reply = () => Response.json({ error: { name } }, { status: 400 });
    expect((await connect(cookie, KEY_B)).outcome).toEqual({ status: "failed", code, retryAt: null });
  }
  reply = () => Response.json({});
  expect((await connect(cookie, KEY_B)).outcome).toMatchObject({ code: "invalid_response" });
  for (const key of ["", "short", "키에 한글이 있으면 안 된다 0123456789", 1]) expect((await send(cookie, "POST", "/connection", { key })).status).toBe(400);
  expect((await saved()).results).toEqual(before);
});

test("재발급한 키는 기록을 잇고, 다른 계정의 키는 확인을 받은 뒤 이전 기록을 지운다", async () => {
  const cookie = await owner();
  const { heroes } = await read<Dashboard>(send(cookie, "GET", "/dashboard"));
  await send(cookie, "PUT", "/tracked", { ids: [heroes[0]!.id] });
  const reissued = await connect(cookie, KEY_A2);
  expect(reissued.dashboard).toMatchObject({ tracked: [heroes[0]!.id], heroes });

  const other = await connect(cookie, KEY_B);
  expect(other.outcome).toEqual({ status: "different_account" });
  expect(other.dashboard.heroes).toEqual(heroes);
  const replaced = await connect(cookie, KEY_B, true);
  expect(replaced.outcome).toEqual({ status: "connected" });
  expect(replaced.dashboard.tracked).toEqual([]);
  expect(replaced.dashboard.heroes.some((hero) => heroes.some(({ id }) => id === hero.id))).toBe(false);
  expect((await store.db.prepare("SELECT count(*) AS n FROM connections").first<{ n: number }>())!.n).toBe(1);
});

test("해제하면 키를 지우고 기록은 고른 대로 남기거나 지운다", async () => {
  const cookie = await owner();
  const kept = await read<Dashboard>(send(cookie, "DELETE", "/connection", { records: false }));
  expect(kept).toMatchObject({ source: "nexon", connected: false });
  expect(kept.heroes.length).toBeGreaterThan(0);
  expect((await store.db.prepare("SELECT credential FROM connections").first<{ credential: null }>())!.credential).toBeNull();
  keys = [];
  expect((await read<RefreshResult>(send(cookie, "POST", "/refresh", { kind: "events" }))).outcome).toMatchObject({ code: "credential", stop: true });
  expect(keys).toEqual([]);

  expect((await connect(cookie, KEY_A)).dashboard.heroes).toEqual(kept.heroes);
  expect(await read(send(cookie, "DELETE", "/connection", { records: true }))).toMatchObject({ source: null, heroes: [] });
  expect((await store.db.prepare("SELECT count(*) AS n FROM heroes").first<{ n: number }>())!.n).toBe(0);
  expect((await send(cookie, "POST", "/refresh", { kind: "events" })).status).toBe(404);
});

test("모의 계정에는 실제 키를 넣을 수 없고 로그인하지 않으면 연결할 수 없다", async () => {
  const entered = await app.request("http://localhost/api/mock/session", {
    method: "POST", headers: { "Sec-Fetch-Site": "same-origin" }, body: '{"account":"a"}',
  }, { DB: store.db, KEY_SECRET: SECRET });
  const mock = cookieOf(entered);
  expect((await send(mock, "POST", "/connection", { key: KEY_A })).status).toBe(403);
  expect((await send(mock, "DELETE", "/connection", { records: true })).status).toBe(403);
  expect((await send("", "POST", "/connection", { key: KEY_A })).status).toBe(401);
  expect(keys).toEqual([]);
});

/** 주인이 없을 때 키로 시작하는 것은 내 PC에서만 된다 */
const start = async (key: string) => app.request("http://localhost/api/auth/key", {
  method: "POST", headers: { "Sec-Fetch-Site": "same-origin" }, body: JSON.stringify({ key }),
}, { DB: store.db, KEY_SECRET: SECRET });
const enter = (key: string) => send("", "POST", "/auth/key", { key });
const outcomeOf = async (response: Response) => (await response.json()) as ConnectOutcome;

test("내 PC에서는 넥슨 키만으로 처음 들어온다", async () => {
  const entered = await start(KEY_A);
  expect(await outcomeOf(entered.clone())).toEqual({ status: "connected" });
  const { heroes, connected } = await read<Dashboard>(send(cookieOf(entered), "GET", "/dashboard"));
  expect([heroes.length > 0, connected]).toEqual([true, true]);
});

test("기록까지 모두 지우면 공개 주소에서는 시작 링크가 있어야 다시 시작한다", async () => {
  await send(await owner(), "DELETE", "/connection", { records: true });
  expect(await read(send("", "GET", "/auth/status"))).toEqual({ started: false, keyEntry: false });
  expect(await outcomeOf(await enter(KEY_A))).toEqual({ status: "closed" });
  await owner();
});

test("주인이 정해진 뒤에는 같은 넥슨 계정의 키만 받는다", async () => {
  const cookie = cookieOf(await start(KEY_A));
  const { heroes } = await read<Dashboard>(send(cookie, "GET", "/dashboard"));
  await send(cookie, "PUT", "/tracked", { ids: [heroes[0]!.id] });
  const stranger = await enter(KEY_B);
  expect(await outcomeOf(stranger.clone())).toEqual({ status: "not_owner" });
  expect(stranger.headers.get("set-cookie")).toBeNull();
  // 재발급한 키로 모든 기기를 잃은 뒤에도 같은 기록에 돌아온다
  const back = await enter(KEY_A2);
  expect((await read<Dashboard>(send(cookieOf(back), "GET", "/dashboard"))).tracked).toEqual([heroes[0]!.id]);
  // 키만 지운 뒤에도 명단으로 대조한다
  await send(cookieOf(back), "DELETE", "/connection", { records: false });
  expect(await outcomeOf(await enter(KEY_B))).toEqual({ status: "not_owner" });
  expect(await outcomeOf(await enter(KEY_A))).toEqual({ status: "connected" });
});

test("거부된 키와 캐릭터가 없는 계정은 들어오지 못하고 주인도 되지 못한다", async () => {
  reply = () => Response.json({ error: { name: "OPENAPI00005" } }, { status: 400 });
  expect(await outcomeOf(await start(KEY_B))).toMatchObject({ status: "failed", code: "credential" });
  reply = () => Response.json({ account_list: [] });
  expect(await outcomeOf(await start(KEY_B))).toEqual({ status: "no_characters" });
  reply = null;
  expect(await outcomeOf(await start(KEY_A))).toEqual({ status: "connected" });
  expect((await enter("짧음")).status).toBe(400);
});

test("로그인 전 키 확인은 10분에 10번까지만 넥슨에 묻는다", async () => {
  await start(KEY_A);
  now += 1000;
  for (let i = 1; i < 10; i++) await enter(KEY_B);
  keys = [];
  expect(await outcomeOf(await enter(KEY_A))).toEqual({ status: "failed", code: "waiting", retryAt: now - 1000 + 10 * MINUTE });
  expect(keys).toEqual([]);
  now += 10 * MINUTE;
  expect(await outcomeOf(await enter(KEY_A))).toEqual({ status: "connected" });
});

test("지금 기기만 남기고 다른 곳을 모두 로그아웃한다", async () => {
  const [lost, mine] = [cookieOf(await start(KEY_A)), cookieOf(await enter(KEY_A))];
  expect((await send(mine, "DELETE", "/sessions")).status).toBe(204);
  expect([await status(lost), await status(mine)]).toEqual([401, 200]);
});

test("로그인 전 요청과 전체 API의 횟수를 접속한 곳별로 따로 제한한다", async () => {
  const seen: string[] = [];
  const limiter = (name: string, success: boolean) => ({ limit: async ({ key }: { key: string }) => { seen.push(`${name} ${key}`); return { success }; } }) as RateLimit;
  const ask = (path: string, entry: boolean, api: boolean) => app.request(`${ORIGIN}/api${path}`, { headers: { "CF-Connecting-IP": "203.0.113.1" } },
    { DB: store.db, KEY_SECRET: SECRET, ENTRY_LIMIT: limiter("entry", entry), API_LIMIT: limiter("api", api) });
  expect((await ask("/auth/status", false, true)).status).toBe(429);
  expect((await ask("/dashboard", true, false)).status).toBe(429);
  expect((await ask("/dashboard", true, true)).status).toBe(401);
  expect(seen).toEqual(["entry 203.0.113.1", "api 203.0.113.1", "api 203.0.113.1"]);
});

test("공개 주소의 암호화되지 않은 요청은 거부한다", async () => {
  const ask = (origin: string) => app.request(`${origin}/api/auth/status`, {}, { DB: store.db, KEY_SECRET: SECRET });
  expect((await ask("http://memoa.example")).status).toBe(403);
  expect((await ask("http://localhost.evil.example")).status).toBe(403);
  for (const origin of [ORIGIN, "http://localhost:8787", "http://127.0.0.1:8787"]) expect((await ask(origin)).status).toBe(200);
});

test("공개 주소는 시작 링크의 코드와 넥슨 키만으로 시작하고, 코드는 성공할 때 한 번만 쓴다", async () => {
  const code = await invite();
  const begin = (key: string, given?: string) => send("", "POST", "/auth/key", { key, code: given });
  expect(await outcomeOf(await begin(KEY_A))).toEqual({ status: "closed" });
  expect(await outcomeOf(await begin(KEY_A, "AAAA-BBBB-CCCC"))).toEqual({ status: "closed" });
  expect(keys).toEqual([]);
  // 키를 잘못 넣어도 링크는 살아 있다
  reply = () => Response.json({ error: { name: "OPENAPI00005" } }, { status: 400 });
  expect(await outcomeOf(await begin(KEY_A, code))).toMatchObject({ code: "credential" });
  reply = null;
  const entered = await begin(KEY_A, code);
  expect(await outcomeOf(entered.clone())).toEqual({ status: "connected" });
  expect(await status(cookieOf(entered))).toBe(200);
  expect((await store.db.prepare("SELECT count(*) AS n FROM invites").first<{ n: number }>())!.n).toBe(0);
  // 주인이 정해진 뒤에는 새 코드가 있어도 다른 계정의 키를 받지 않는다
  expect(await outcomeOf(await begin(KEY_B, await invite()))).toEqual({ status: "not_owner" });
});

test("패스키로 로그인해 둔 기기는 옮긴 뒤에도 로그인이 이어진다", async () => {
  const expires = now + 20 * DAY;
  await store.db.batch([
    store.db.prepare("INSERT INTO users (id) VALUES (?1)").bind(OWNER),
    store.db.prepare("INSERT INTO credentials (id, user_id, public_key, counter, transports, name, created_at, used_at) VALUES ('p', ?1, '', 0, '[]', '안드로이드 휴대폰', 0, 0)").bind(OWNER),
    store.db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, credential_id) VALUES (?1, ?2, ?3, 'p')").bind(await sha256("옛토큰"), OWNER, expires),
  ]);
  const sql = readFileSync(new URL("../migrations/0012_session_devices.sql", import.meta.url), "utf8").replace(/--.*$/gm, "");
  await store.db.batch(sql.split(";").filter((part) => part.trim() && !part.includes("ALTER TABLE")).map((part) => store.db.prepare(part)));
  expect((await store.db.prepare("SELECT count(*) AS n FROM credentials").first<{ n: number }>())!.n).toBe(0);
  expect((await store.db.prepare("SELECT name, used_at, expires_at FROM sessions").all()).results)
    .toEqual([{ name: "안드로이드 휴대폰", used_at: expires - 30 * DAY, expires_at: expires }]);
});

test("브라우저 정보에서 기기와 브라우저 이름을 읽는다", () => {
  const chrome = "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
  const ios = "AppleWebKit/605.1.15 (KHTML, like Gecko)";
  const cases: [string | undefined, string | null][] = [
    [WINDOWS, "Windows · 크롬"],
    [`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${chrome} Edg/143.0.0.0`, "Windows · 엣지"],
    [`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${chrome} Whale/4.33.0`, "Windows · 웨일"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:145.0) Gecko/20100101 Firefox/145.0", "Windows · 파이어폭스"],
    [ANDROID, "안드로이드 · 삼성 인터넷"],
    [`Mozilla/5.0 (Linux; Android 16; K) ${chrome}`, "안드로이드 · 크롬"],
    [`Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) ${ios} Version/26.0 Mobile/15E148 Safari/604.1`, "아이폰 · 사파리"],
    [`Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) ${ios} CriOS/143.0 Mobile/15E148 Safari/604.1`, "아이폰 · 크롬"],
    [`Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${ios} Version/26.0 Safari/605.1.15`, "Mac · 사파리"],
    ["Mozilla/5.0 (Windows NT 10.0)", "Windows"],
    ["curl/8.0", null],
    [undefined, null],
  ];
  for (const [agent, name] of cases) expect(guessDevice(agent), agent).toBe(name);
});

test("이름 없이 남은 로그인은 그 기기로 다시 열면 이름이 채워진다", async () => {
  const cookie = await owner();
  const names = async () => (await store.db.prepare("SELECT name FROM sessions").all<{ name: string }>()).results.map((row) => row.name);
  await store.db.prepare("UPDATE sessions SET name = '내 기기'").run();
  // 어떤 기기인지 모르면 그대로 둔다
  await send(cookie, "GET", "/dashboard", undefined, "curl/8.0");
  expect(await names()).toEqual(["내 기기"]);
  await send(cookie, "GET", "/dashboard");
  expect(await names()).toEqual(["Windows · 크롬"]);
  expect(await status(cookie)).toBe(200);
});
