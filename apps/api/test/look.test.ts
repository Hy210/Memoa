import { expect, test } from "vitest";
import { createApp } from "../src/app";
import type { Runtime } from "../src/env";
import { COOKIE, openSession } from "../src/session";
import { seal } from "../src/vault";
import { openDatabase } from "./setup";

const HOUR = 60 * 60_000;
const IMAGE = "https://open.api.nexon.com/static/maplestory/character/look/EXAMPLE";
const png = (last: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, last]);

test("캐릭터 그림은 한국 날짜로 하루 한 번만 받고 실패하면 이전 그림을 쓴다", async () => {
  const store = await openDatabase();
  const db = store.db;
  try {
    let now = Date.parse("2026-12-24T12:00:00+09:00");
    const env = { DB: db, KEY_SECRET: btoa("x".repeat(32)) };
    await db.prepare("INSERT INTO users VALUES ('owner')").run();
    await db.prepare("INSERT INTO connections(id,user_id,credential) VALUES ('a','owner',?)").bind(await seal(env.KEY_SECRET, "a", "test")).run();
    for (const [id, tracked] of [["h", 1], ["other", 0]])
      await db.prepare("INSERT INTO heroes(connection_id,id,ocid,name,world,job,level,tracked,listed_at,listed) VALUES ('a',?1,'o-'||?1,'예시','루나','팬텀',200,?2,0,1)").bind(id, tracked).run();
    const calls: string[] = [];
    let address = IMAGE;
    let picture = () => new Response(png(1));
    const runtime: Runtime = {
      now: () => now,
      sleep: async (ms) => void (now += ms),
      mock: async () => { throw new Error(); },
      transport: async (request) => {
        calls.push(request.url);
        if (request.url.includes("/character/basic")) return Response.json({ character_name: "예시", world_name: "루나", character_image: address });
        expect(request.headers.get("x-nxopen-api-key")).toBeNull();
        return picture();
      },
    };
    const cookie = `${COOKIE}=${await openSession(db, "owner", "내 PC", now)}`;
    const get = (id: string) => createApp(runtime).request(`https://example.com/api/heroes/${id}/look`, { headers: { cookie } }, env);
    const bytes = async () => new Uint8Array(await (await get("h")).arrayBuffer());

    // 추적하지 않거나 모르는 캐릭터는 조회하지 않는다
    for (const id of ["other", "none"]) expect((await get(id)).status).toBe(204);
    expect(calls).toEqual([]);

    const first = await get("h");
    expect(first.headers.get("Content-Type")).toBe("image/png");
    expect(first.headers.get("Cache-Control")).toBe("no-store");
    expect(new Uint8Array(await first.arrayBuffer())).toEqual(png(1));
    now = Date.parse("2026-12-24T23:59:00+09:00");
    expect(await bytes()).toEqual(png(1));
    expect(calls).toEqual(["https://open.api.nexon.com/maplestory/v1/character/basic?ocid=o-h", IMAGE]);

    // 날짜가 바뀌면 다시 받는다. 실패하면 1시간 동안 쉰다
    now = Date.parse("2026-12-25T00:01:00+09:00");
    picture = () => new Response(null, { status: 503 });
    expect(await bytes()).toEqual(png(1));
    expect(await bytes()).toEqual(png(1));
    expect(calls).toHaveLength(4);
    now += HOUR + 1000;
    picture = () => new Response("<html>");
    expect(await bytes()).toEqual(png(1));
    now += HOUR + 1000;
    picture = () => new Response(png(2));
    expect(await bytes()).toEqual(png(2));
    expect(await bytes()).toEqual(png(2));
    expect(calls).toHaveLength(8);

    // 넥슨 그림 주소가 아니면 받지 않는다
    now += 24 * HOUR;
    address = "https://example.com/look.png";
    expect(await bytes()).toEqual(png(2));
    expect(calls).toHaveLength(9);
  } finally {
    await store.close();
  }
}, 30_000);
