import type { Dashboard, Device, DeviceCode } from "@memoa/contracts";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { createApp } from "../src/app";
import { cleanCode, newCode, OWNER, sha256 } from "../src/code";
import { mockTransport } from "../src/mock";
import { createAuthenticator, type Tamper } from "./authenticator";
import { openDatabase } from "./setup";

const MINUTE = 60_000;
const ORIGIN = "https://memoa.example";
type Authenticator = Awaited<ReturnType<typeof createAuthenticator>>;

let store: Awaited<ReturnType<typeof openDatabase>>;
let now = 0;
const app = createApp({ now: () => now, sleep: async () => {}, transport: mockTransport(() => now) });

beforeAll(async () => { store = await openDatabase(); });
afterAll(() => store.close());
beforeEach(async () => {
  await store.clear();
  now = Date.parse("2026-12-22T13:00:00+09:00");
});

const send = async (cookie: string, method: string, path: string, body?: unknown) =>
  app.request(`${ORIGIN}/api${path}`, {
    method, headers: { Cookie: cookie, "Sec-Fetch-Site": "same-origin" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }, { DB: store.db, NEXON: "mock" });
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
const status = async (cookie: string) => (await send(cookie, "GET", "/dashboard")).status;

test("초대 코드로 기기를 등록하고 이후에는 패스키만으로 들어온다", async () => {
  const pc = await createAuthenticator(ORIGIN);
  const code = await invite();
  const registered = await register(pc, code.toLowerCase().replaceAll("-", " "));
  expect(registered.status).toBe(204);
  expect(registered.headers.get("set-cookie")).toMatch(/HttpOnly; Secure; SameSite=Strict/);
  const first = await read<Dashboard>(send(cookieOf(registered), "GET", "/dashboard"));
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
  const onPc = cookieOf(await register(pc, await invite()));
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
  }, { DB: store.db, NEXON: "mock" });
  const mock = cookieOf(entered);
  expect(await read(send(mock, "GET", "/devices"))).toEqual([]);
  expect((await send(mock, "DELETE", `/devices/${phone.id}`)).status).toBe(404);
  expect((await send(mock, "POST", "/devices/code")).status).toBe(403);
  for (const [method, path] of [["GET", "/devices"], ["POST", "/devices/code"], ["DELETE", `/devices/${phone.id}`]] as const)
    expect((await send("", method, path)).status).toBe(401);
});

test("모든 기기를 잃어도 새 초대 코드로 같은 기록에 돌아온다", async () => {
  const before = await read<Dashboard>(send(cookieOf(await register(await createAuthenticator(ORIGIN), await invite())), "GET", "/dashboard"));
  const after = await read<Dashboard>(send(cookieOf(await register(await createAuthenticator(ORIGIN), await invite())), "GET", "/dashboard"));
  expect(after.heroes).toEqual(before.heroes);
});
