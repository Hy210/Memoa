import type { ConnectOutcome, ConnectResult, Dashboard, Device, DeviceCode, RefreshResult } from "@memoa/contracts";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { createApp } from "../src/app";
import { cleanCode, newCode, OWNER, sha256 } from "../src/code";
import { mockTransport } from "../src/mock";
import { createAuthenticator, type Tamper } from "./authenticator";
import { seal, unseal } from "../src/vault";
import { openDatabase } from "./setup";

const MINUTE = 60_000;
const ORIGIN = "https://memoa.example";
const SECRET = btoa("0123456789abcdef0123456789abcdef");
const KEY_A = "test_key_a_0123456789";
const KEY_A2 = "test_key_a_reissued_0123456789";
const KEY_B = "test_key_b_0123456789";
type Authenticator = Awaited<ReturnType<typeof createAuthenticator>>;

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

const send = async (cookie: string, method: string, path: string, body?: unknown) =>
  app.request(`${ORIGIN}/api${path}`, {
    method, headers: { Cookie: cookie, "Sec-Fetch-Site": "same-origin" },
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
async function register(device: Authenticator, code: string, tamper?: Tamper, name = "내 PC"): Promise<Response> {
  const options = await send("", "POST", "/auth/register/options", { code });
  if (!options.ok) return options;
  return send("", "POST", "/auth/register", { response: await device.create(await options.json(), tamper), name });
}
async function login(device: Authenticator, tamper?: Tamper): Promise<Response> {
  const response = await device.get(await read(send("", "POST", "/auth/login/options")), tamper);
  return send("", "POST", "/auth/login", { response });
}
/** 기기를 등록하고 넥슨 키까지 연결한 세션 */
async function owner(device?: Authenticator): Promise<string> {
  const cookie = cookieOf(await register(device ?? await createAuthenticator(ORIGIN), await invite()));
  const { outcome } = await connect(cookie, KEY_A);
  expect(outcome).toEqual({ status: "connected" });
  return cookie;
}
const connect = (cookie: string, key: string, replace?: boolean) => read<ConnectResult>(send(cookie, "POST", "/connection", { key, replace }));
const status = async (cookie: string) => (await send(cookie, "GET", "/dashboard")).status;

test("초대 코드로 기기를 등록하고 이후에는 패스키만으로 들어온다", async () => {
  const pc = await createAuthenticator(ORIGIN);
  const code = await invite();
  expect(await read(send("", "GET", "/auth/status"))).toEqual({ registered: false, keyEntry: false });
  expect(await read(send("", "POST", "/auth/register/options", { code }))).toMatchObject({
    hints: ["client-device"], authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "required", userVerification: "required" },
  });
  const registered = await register(pc, code.toLowerCase().replaceAll("-", " "));
  expect(registered.status).toBe(204);
  expect(await read(send("", "GET", "/auth/status"))).toEqual({ registered: true, keyEntry: false });
  expect(registered.headers.get("set-cookie")).toMatch(/HttpOnly; Secure; SameSite=Strict/);
  expect(await read(send(cookieOf(registered), "GET", "/dashboard"))).toMatchObject({ source: null, connected: false, heroes: [] });
  const { dashboard: first } = await connect(cookieOf(registered), KEY_A);
  expect(first.heroes.length).toBeGreaterThan(0);

  now += 31 * 86_400_000;
  expect(await status(cookieOf(registered))).toBe(401);
  const again = await login(pc);
  expect(again.status).toBe(204);
  const later = await read<Dashboard>(send(cookieOf(again), "GET", "/dashboard"));
  expect(later.heroes).toEqual(first.heroes);
});

test("초대 코드는 한 번만, 기한 안에만 쓸 수 있고 원본은 저장하지 않는다", async () => {
  const code = await invite();
  const { results } = await store.db.prepare("SELECT * FROM invites").all();
  expect(JSON.stringify(results)).not.toContain(cleanCode(code));
  expect((await register(await createAuthenticator(ORIGIN), "AAAA-BBBB-CCCC")).status).toBe(400);

  // 두 기기가 같은 코드로 동시에 시작해도 하나만 등록된다
  const both = await Promise.all([1, 2].map(async () => register(await createAuthenticator(ORIGIN), code)));
  expect(both.map((r) => r.status).sort()).toEqual([204, 400]);
  expect((await register(await createAuthenticator(ORIGIN), code)).status).toBe(400);

  const late = await invite();
  now += 24 * 60 * MINUTE;
  expect(await read(register(await createAuthenticator(ORIGIN), late))).toEqual({ code: "invalid_code" });
});

test("다른 사이트, 다른 도메인, 본인 확인 없는 응답과 모르는 기기를 거부한다", async () => {
  const pc = await createAuthenticator(ORIGIN);
  const code = await invite();
  const bad: Tamper[] = [{ origin: "https://evil.example" }, { rpId: "evil.example" }, { verified: false }, { challenge: "AAAA" }];
  for (const tamper of bad) expect((await register(pc, code, tamper)).status, JSON.stringify(tamper)).toBe(400);
  // 실패한 시도는 초대 코드를 쓰지 않는다
  expect((await register(pc, code)).status).toBe(204);
  for (const tamper of bad) expect((await login(pc, tamper)).status, JSON.stringify(tamper)).toBe(400);
  expect((await login(await createAuthenticator(ORIGIN))).status).toBe(400);
  for (const response of [null, {}, { response: { clientDataJSON: "x" } }]) expect((await send("", "POST", "/auth/login", { response })).status).toBe(400);
});

test("가로챈 응답은 다시 쓸 수 없고 5분이 지나면 무효다", async () => {
  const pc = await createAuthenticator(ORIGIN);
  await register(pc, await invite());
  const response = await pc.get(await read(send("", "POST", "/auth/login/options")));
  expect((await send("", "POST", "/auth/login", { response })).status).toBe(204);
  expect((await send("", "POST", "/auth/login", { response })).status).toBe(400);
  const slow = await pc.get(await read(send("", "POST", "/auth/login/options")));
  now += 5 * MINUTE;
  expect((await send("", "POST", "/auth/login", { response: slow })).status).toBe(400);
});

test("로그인 요청으로 받은 값으로는 기기를 등록할 수 없다", async () => {
  const code = await invite();
  const creation = await read<Parameters<Authenticator["create"]>[0]>(send("", "POST", "/auth/register/options", { code }));
  const { challenge } = await read<{ challenge: string }>(send("", "POST", "/auth/login/options"));
  const response = await (await createAuthenticator(ORIGIN)).create({ ...creation, challenge });
  expect((await send("", "POST", "/auth/register", { response, name: "몰래" })).status).toBe(400);
});

test("기기를 추가하면 같은 기록을 보고, 지운 기기는 로그인도 끊긴다", async () => {
  const [pc, phone] = [await createAuthenticator(ORIGIN), await createAuthenticator(ORIGIN)];
  const onPc = await owner(pc);
  const old = await read<DeviceCode>(send(onPc, "POST", "/devices/code"));
  const { code, expiresAt } = await read<DeviceCode>(send(onPc, "POST", "/devices/code"));
  expect(expiresAt).toBe(now + 10 * MINUTE);
  expect((await register(phone, old.code)).status).toBe(400);
  const onPhone = cookieOf(await register(phone, code, undefined, "휴대폰"));

  const { heroes } = await read<Dashboard>(send(onPc, "GET", "/dashboard"));
  await send(onPc, "PUT", "/tracked", { ids: [heroes[0]!.id] });
  expect((await read<Dashboard>(send(onPhone, "GET", "/dashboard"))).tracked).toEqual([heroes[0]!.id]);

  const devices = await read<Device[]>(send(onPc, "GET", "/devices"));
  expect(devices.map((d) => [d.name, d.current]).sort()).toEqual([["내 PC", true], ["휴대폰", false]]);
  expect(JSON.stringify(devices)).not.toContain("key");
  expect((await send(onPc, "DELETE", `/devices/${phone.id}`)).status).toBe(204);
  expect([await status(onPhone), await status(onPc), (await login(phone)).status]).toEqual([401, 200, 400]);
  // 마지막 기기는 지울 수 없다
  expect((await send(onPc, "DELETE", `/devices/${pc.id}`)).status).toBe(404);
});

test("남의 기기를 지우거나 모의 계정으로 기기를 등록할 수 없다", async () => {
  const [pc, phone] = [await createAuthenticator(ORIGIN), await createAuthenticator(ORIGIN)];
  const owner = cookieOf(await register(pc, await invite()));
  await register(phone, (await read<DeviceCode>(send(owner, "POST", "/devices/code"))).code);
  const entered = await app.request("http://localhost/api/mock/session", {
    method: "POST", headers: { "Sec-Fetch-Site": "same-origin" }, body: '{"account":"b"}',
  }, { DB: store.db, KEY_SECRET: SECRET });
  const mock = cookieOf(entered);
  expect(await read(send(mock, "GET", "/devices"))).toEqual([]);
  expect((await send(mock, "DELETE", `/devices/${phone.id}`)).status).toBe(404);
  expect((await send(mock, "POST", "/devices/code")).status).toBe(403);
  for (const [method, path] of [["GET", "/devices"], ["POST", "/devices/code"], ["DELETE", `/devices/${phone.id}`]] as const)
    expect((await send("", method, path)).status).toBe(401);
});

test("모든 기기를 잃어도 새 초대 코드로 같은 기록에 돌아온다", async () => {
  const before = await read<Dashboard>(send(await owner(), "GET", "/dashboard"));
  const after = await read<Dashboard>(send(cookieOf(await register(await createAuthenticator(ORIGIN), await invite())), "GET", "/dashboard"));
  expect(after.heroes).toEqual(before.heroes);
});

test("넥슨 키는 암호화해 저장하고 응답과 DB, 로그 어디에도 원문이 없다", async () => {
  const logs: string[] = [];
  const spies = (["log", "warn", "error"] as const).map((level) => vi.spyOn(console, level).mockImplementation((...args) => void logs.push(args.join(" "))));
  const cookie = cookieOf(await register(await createAuthenticator(ORIGIN), await invite()));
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

test("넥슨 키만으로 처음 들어오고 코드 없이 기기를 등록한 뒤 패스키로 들어온다", async () => {
  const entered = await start(KEY_A);
  expect(await outcomeOf(entered.clone())).toEqual({ status: "connected" });
  const cookie = cookieOf(entered);
  const { heroes, connected, deviceRegistered } = await read<Dashboard>(send(cookie, "GET", "/dashboard"));
  // 등록을 취소하면 안내할 수 있게 등록하지 않았다고 알린다
  expect([heroes.length > 0, connected, deviceRegistered]).toEqual([true, true, false]);

  const pc = await createAuthenticator(ORIGIN);
  const options = await read<Parameters<Authenticator["create"]>[0]>(send(cookie, "POST", "/auth/register/options", {}));
  expect((await send(cookie, "POST", "/auth/register", { response: await pc.create(options), name: "내 PC" })).status).toBe(204);
  // 등록하면 새 세션으로 바뀌고 이전 세션은 끊긴다
  expect(await status(cookie)).toBe(401);
  expect(await read<Dashboard>(send(cookieOf(await login(pc)), "GET", "/dashboard"))).toMatchObject({ heroes, deviceRegistered: true });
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

test("기록을 모두 지웠으면 등록한 기기로만 들어온다", async () => {
  const pc = await createAuthenticator(ORIGIN);
  const cookie = await owner(pc);
  await send(cookie, "DELETE", "/connection", { records: true });
  expect(await outcomeOf(await enter(KEY_B))).toEqual({ status: "not_owner" });
  expect((await login(pc)).status).toBe(204);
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

test("다른 곳을 모두 로그아웃하고, 로그인 없이 코드도 없으면 등록할 수 없다", async () => {
  const [lost, mine] = [cookieOf(await start(KEY_A)), cookieOf(await enter(KEY_A))];
  expect((await send(mine, "DELETE", "/sessions")).status).toBe(204);
  expect([await status(lost), await status(mine)]).toEqual([401, 200]);
  expect((await send("", "POST", "/auth/register/options", {})).status).toBe(401);
});

test("공개 주소에서는 주인이 정해지기 전에 키로 들어올 수 없고, 시작 링크로 등록한 뒤 키를 연결한다", async () => {
  expect(await outcomeOf(await enter(KEY_B))).toEqual({ status: "closed" });
  expect(keys).toEqual([]);
  const pc = await createAuthenticator(ORIGIN);
  const cookie = cookieOf(await register(pc, await invite()));
  // 기기만 등록하고 키를 연결하기 전에도 다른 사람이 끼어들 수 없다
  expect(await outcomeOf(await enter(KEY_B))).toEqual({ status: "not_owner" });
  expect((await connect(cookie, KEY_A)).outcome).toEqual({ status: "connected" });
  expect(await read(send("", "GET", "/auth/status"))).toEqual({ registered: true, keyEntry: true });
  expect(await outcomeOf(await enter(KEY_A))).toEqual({ status: "connected" });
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

test("등록 창을 여러 번 띄워도 확인을 마친 창의 등록이 거부되지 않는다", async () => {
  const cookie = cookieOf(await start(KEY_A));
  const pc = await createAuthenticator(ORIGIN);
  const ask = () => read<Parameters<Authenticator["create"]>[0]>(send(cookie, "POST", "/auth/register/options", {}));
  const [first] = [await ask(), await ask()];
  expect((await send(cookie, "POST", "/auth/register", { response: await pc.create(first), name: "내 PC" })).status).toBe(204);
});

test("앱 안의 브라우저로 등록한 기기는 그 앱에서만 앱 서명으로 들어온다", async () => {
  const signature = (letter: string) => `android:apk-key-hash:${letter.repeat(43)}`;
  const cookie = cookieOf(await start(KEY_A));
  const phone = await createAuthenticator(ORIGIN);
  const options = await read<Parameters<Authenticator["create"]>[0]>(send(cookie, "POST", "/auth/register/options", {}));
  const added = await send(cookie, "POST", "/auth/register", { response: await phone.create(options, { origin: signature("A") }), name: "휴대폰" });
  expect(added.status).toBe(204);
  expect((await login(phone, { origin: signature("A") })).status).toBe(204);
  expect((await login(phone)).status).toBe(204);
  for (const origin of [signature("B"), "android:apk-key-hash:짧음", "https://evil.example"]) expect((await login(phone, { origin })).status, origin).toBe(400);

  // 일반 브라우저로 등록한 기기는 어떤 앱 서명도 받지 않는다
  const pc = await createAuthenticator(ORIGIN);
  const { code } = await read<DeviceCode>(send(cookieOf(added), "POST", "/devices/code"));
  expect((await register(pc, code)).status).toBe(204);
  expect((await login(pc, { origin: signature("A") })).status).toBe(400);
  // 앱 서명이어도 다른 사이트용 패스키는 거부한다
  expect((await login(phone, { origin: signature("A"), rpId: "evil.example" })).status).toBe(400);
});
