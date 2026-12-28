import { expect, test } from "vitest";
import { createApp } from "../src/app";
import type { Bindings, Runtime } from "../src/env";
import { COOKIE, openSession } from "../src/session";
import { seal } from "../src/vault";
import { openDatabase } from "./setup";

async function setup() {
  const store = await openDatabase();
  const db = store.db;
  const clock = { now: Date.parse("2026-12-27T12:00:00+09:00") };
  const env: Bindings = { DB: db, KEY_SECRET: btoa("x".repeat(32)) };
  await db.prepare("INSERT INTO users VALUES ('owner')").run();
  await db.prepare("INSERT INTO connections(id,user_id,credential) VALUES ('a','owner',?)").bind(await seal(env.KEY_SECRET!, "a", "test")).run();
  for (const [id, tracked] of [["h", 1], ["other", 0]])
    await db.prepare("INSERT INTO heroes(connection_id,id,ocid,name,world,job,level,tracked,listed_at,listed) VALUES ('a',?1,'o-'||?1,'예시','루나','팬텀',200,?2,0,1)").bind(id, tracked).run();
  const calls: string[] = [];
  const images: string[] = [];
  let answer: (path: string) => Response = () => new Response(null, { status: 404 });
  const runtime: Runtime = {
    now: () => clock.now,
    sleep: async (ms) => void (clock.now += ms),
    mock: async () => { throw new Error(); },
    transport: async (request) => {
      if (request.url.includes("/static/")) {
        images.push(request.url);
        return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
      }
      const path = decodeURIComponent(request.url.split("/v1/")[1]!);
      calls.push(path);
      return answer(path);
    },
  };
  const cookie = `${COOKIE}=${await openSession(db, "owner", "내 PC", clock.now)}`;
  const app = createApp(runtime);
  const post = (path: string, input: object) =>
    app.request("https://example.com/api" + path, { method: "POST", headers: { cookie, "Sec-Fetch-Site": "same-origin" }, body: JSON.stringify(input) }, env);
  const get = (path: string) => app.request("https://example.com/api" + path, { headers: { cookie } }, env);
  return { get, store, db, env, calls, images, clock, post, reply: (next: typeof answer) => void (answer = next) };
}

const basic = { character_name: "푸른노을", world_name: "루나", character_class: "비숍", character_level: 281, character_guild_name: "아침숲" };

test("내 캐릭터는 id로, 다른 사람은 닉네임으로 필요한 정보만 조회한다", async () => {
  const { store, calls, clock, post, reply } = await setup();
  try {
    reply((path) =>
      path.startsWith("id?") ? Response.json({ ocid: "secret-ocid" })
      : path.startsWith("character/basic") ? Response.json(basic)
      : path.startsWith("character/stat") ? Response.json({ final_stat: [{ stat_name: "전투력", stat_value: "150000000" }] })
      : Response.json({ item_equipment: [] }));
    const mine = await (await post("/person", { id: "h", need: "power" })).json();
    expect(mine).toMatchObject({ power: 150000000, profile: { name: "푸른노을", guild: "아침숲" } });
    expect(calls).toEqual(["character/basic?ocid=o-h", "character/stat?ocid=o-h"]);
    calls.length = 0;
    const text = await (await post("/person", { name: "푸른노을", need: "gear" })).text();
    expect(text).not.toContain("secret-ocid");
    expect(calls).toEqual(["id?character_name=푸른노을", "character/basic?ocid=secret-ocid", "character/item-equipment?ocid=secret-ocid"]);
    calls.length = 0;
    // 다시 물으면 저장된 것을 쓰고 새로 필요한 것만 조회한다
    await post("/person", { name: "푸른노을", need: "power" });
    expect(calls).toEqual(["character/stat?ocid=secret-ocid"]);
    calls.length = 0;
    clock.now += 11 * 60_000;
    await post("/person", { name: "푸른노을", need: "power" });
    // 기본 정보는 길드, 모습과 함께 15분 동안 쓴다
    expect(calls).toEqual(["character/stat?ocid=secret-ocid"]);
    clock.now += 5 * 60_000;
    await post("/person", { name: "푸른노을", need: "profile" });
    expect(calls.at(-1)).toBe("character/basic?ocid=secret-ocid");

    for (const input of [{ id: "h", need: "all" }, { need: "power" }, { name: "a b", need: "power" }, { name: "<script>", need: "power" }])
      expect((await post("/person", input)).status).toBe(400);
    // 추적하지 않는 내 캐릭터는 조회하지 않는다
    calls.length = 0;
    expect((await post("/person", { id: "other", need: "power" })).status).toBe(503);
    expect(calls).toEqual([]);
    reply(() => Response.json({ error: { name: "OPENAPI00004" } }, { status: 400 }));
    expect(await (await post("/person", { name: "없는사람", need: "power" })).json()).toMatchObject({ nexon: { code: "not_found" } });
  } finally {
    await store.close();
  }
}, 30_000);

test("길드, 모습, 전투력이 기본 정보를 한 번만 조회해 함께 쓴다", async () => {
  const { store, calls, images, post, reply, get } = await setup();
  try {
    reply((path) =>
      path.startsWith("character/basic") ? Response.json({ ...basic, character_image: "https://open.api.nexon.com/static/maplestory/character/look/A" })
      : path.startsWith("character/stat") ? Response.json({ final_stat: [] })
      : Response.json({ ranking: [] }));
    expect((await get("/heroes/h/look")).status).toBe(200);
    await post("/person", { id: "h", need: "power" });
    expect(await (await post("/guild", { id: "h" })).json()).toMatchObject({ name: "아침숲" });
    expect(calls.filter((path) => path.startsWith("character/basic"))).toHaveLength(1);
    expect(images).toHaveLength(1);
  } finally {
    await store.close();
  }
}, 30_000);

test("다른 사람의 모습은 하루 한 번만 받고 주소와 식별자를 보내지 않는다", async () => {
  const { store, calls, clock, post, reply, images } = await setup();
  try {
    const image = "https://open.api.nexon.com/static/maplestory/character/look/SECRET";
    reply((path) => (path.startsWith("id?") ? Response.json({ ocid: "secret-ocid" }) : Response.json({ ...basic, character_image: image })));
    const person = await (await post("/person", { name: "푸른노을", need: "profile" })).text();
    expect(person).not.toMatch(/SECRET|secret-ocid|static/);
    expect(calls).toHaveLength(2);
    const look = async () => post("/person/look", { name: "푸른노을" });
    expect(new Uint8Array(await (await look()).arrayBuffer())).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
    await look();
    // 방금 조회한 기본 정보를 써서 API를 더 부르지 않는다
    expect(calls).toHaveLength(2);
    expect(images).toEqual([image]);
    clock.now += 86_400_000;
    await look();
    expect(images).toHaveLength(2);
    reply(() => new Response(null, { status: 503 }));
    clock.now += 86_400_000;
    expect((await look()).status).toBe(200);
    reply(() => Response.json({ error: { name: "OPENAPI00004" } }, { status: 400 }));
    expect((await post("/person/look", { name: "없는사람" })).status).toBe(204);
    expect((await post("/person/look", { name: "<b>" })).status).toBe(400);
  } finally {
    await store.close();
  }
}, 30_000);

test("썬데이 혜택은 저장된 공지만 한 번 읽고 날짜가 다르면 버린다", async () => {
  const { store, db, env, clock, post } = await setup();
  try {
    const start = Date.parse("2026-12-27T00:00:00+09:00");
    const events = [{ id: 7, title: "스페셜 썬데이 메이플", url: "", start, end: start + 86_400_000 }, { id: 8, title: "출석부", url: "", start, end: start + 1 }];
    await db.prepare("INSERT INTO cache(connection_id,resource,data,fetched_at,reservation,retry_at) VALUES ('a','events',?,?,'t',0)").bind(JSON.stringify(events), clock.now).run();
    let text = '{"날짜":"2026-12-20","혜택":["다른 날 혜택"]}';
    let runs = 0;
    env.AI = {
      run: async (_m, { messages }) => {
        runs++;
        expect(messages).toHaveLength(1);
        expect(messages[0]!.content).toHaveLength(3);
        return { choices: [{ message: { content: text } }], usage: { neurons: 16 } };
      },
    };
    const parts = ["QUJD", "REVG"];
    expect(await (await post("/assistant/sunday", { id: 7 })).json()).toEqual({ benefits: null });
    expect((await post("/assistant/sunday", { id: 8, parts })).status).toBe(404);
    for (const bad of [[], ["<svg>"], Array(9).fill("QUJD"), ["A".repeat(200_004)], "QUJD"]) expect((await post("/assistant/sunday", { id: 7, parts: bad })).status).toBe(400);
    expect(runs).toBe(0);
    expect(await (await post("/assistant/sunday", { id: 7, parts })).json()).toEqual({ benefits: null });
    text = '```json\n{"날짜":"2026-12-27","혜택":["스타포스 10성 이하에서 강화 시 1+1"," ",3]}\n```';
    const read = { benefits: ["스타포스 10성 이하에서 강화 시 1+1"] };
    expect(await (await post("/assistant/sunday", { id: 7, parts })).json()).toEqual(read);
    expect(await (await post("/assistant/sunday", { id: 7, parts })).json()).toEqual(read);
    expect(await (await post("/assistant/sunday", { id: 7 })).json()).toEqual(read);
    expect(runs).toBe(2);
    // 큰 본문은 이 경로에서만 받는다
    expect((await post("/person", { name: "가나", need: "power", pad: "x".repeat(70_000) })).status).toBe(400);
  } finally {
    await store.close();
  }
}, 30_000);
