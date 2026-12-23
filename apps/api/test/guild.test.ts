import { expect, test } from "vitest";
import { createApp } from "../src/app";
import { notifyGuilds, pushEndpoint } from "../src/push";
import { openSession, COOKIE } from "../src/session";
import { seal } from "../src/vault";
import { openDatabase } from "./setup";
import type { Runtime } from "../src/env";

test("알림 서비스 주소만 허용", () => {
  expect(pushEndpoint("https://fcm.googleapis.com.evil.test/fcm/send/abc")).toBe(false);
  expect(pushEndpoint("https://localhost/")).toBe(false);
  expect(pushEndpoint("https://web.push.apple.com/abc")).toBe(true);
});

test("길드 조회와 알림 등록, 중복 방지, 해제", async () => {
  const store = await openDatabase();
  const db = store.db;
  try {
    let now = Date.parse("2026-12-23T10:00:00+09:00");
    const secret = btoa("x".repeat(32));
    const env = { DB: db, KEY_SECRET: secret };
    await db.prepare("INSERT INTO users VALUES ('owner')").run();
    await db.prepare("INSERT INTO connections(id,user_id,credential) VALUES ('a','owner',?)").bind(await seal(secret, "a", "test")).run();
    await db.prepare("INSERT INTO heroes(connection_id,id,ocid,name,world,job,level,tracked,listed_at,listed) VALUES ('a','h','o','예시','루나','팬텀',200,1,0,1)").run();
    const cookie = COOKIE + "=" + await openSession(db, "owner", null, now);
    const endpoint = "https://fcm.googleapis.com/fcm/send/example";
    const pushes: Request[] = [];
    let calls = 0;
    let failRanking = false;
    const runtime: Runtime = {
      now: () => now, sleep: async ms => { now += ms; },
      mock: async () => { throw new Error(); },
      transport: async req => {
        if (req.url === endpoint) {
          pushes.push(req);
          return new Response(null, { status: 201 });
        }
        calls++;
        const url = new URL(req.url);
        if (url.pathname.endsWith("/character/basic")) return Response.json({ character_guild_name: "아침숲", world_name: "루나" });
        if (url.searchParams.has("page")) {
          if (failRanking) return new Response(null, { status: 503 });
          const page = Number(url.searchParams.get("page"));
          return Response.json({ ranking: Array.from({ length: page === 1 ? 200 : 54 }, (_, i) => ({
            date: url.searchParams.get("date"), world_name: "루나", ranking: (page - 1) * 200 + i + 1,
          })) });
        }
        return Response.json({ ranking: [{ date: url.searchParams.get("date"), guild_name: "아침숲", world_name: "루나",
          ranking: 123, guild_point: url.searchParams.get("ranking_type") === "1" ? 9000 : 60000 }] });
      },
    };
    const app = createApp(runtime);
    const post = (action: string, id = "h") => app.request("https://example.com/api/guild" + (action ? "/alert" : ""), {
      method: "POST", headers: { Cookie: cookie, Origin: "https://example.com" }, body: JSON.stringify({ id, action, endpoint }),
    }, env);
    expect((await post("on", "other")).status).toBe(400);
    expect(await (await post("")).json()).toMatchObject({ flag: 9000, culvert: 60000, rank: 123, rankedGuilds: 254 });
    expect(await (await post("")).json()).toMatchObject({ rankedGuilds: 254 });
    expect((await post("key")).status).toBe(200);
    expect((await post("on")).status).toBe(204);
    expect(await (await post("status")).json()).toEqual({ id: "h" });
    await notifyGuilds(env, runtime);
    await notifyGuilds(env, runtime);
    expect(calls).toBe(5);
    expect(pushes).toHaveLength(1);
    expect(pushes[0]?.headers.get("Authorization")).toMatch(/^vapid t=/);
    expect(pushes[0]?.headers.has("x-nxopen-api-key")).toBe(false);
    expect((await post("off")).status).toBe(204);
    expect(await (await post("status")).json()).toEqual({ id: null });

    // 길드 점수 캐시가 끝나도 같은 일자의 월드 집계는 재사용한다.
    now += 16 * 60000;
    failRanking = true;
    expect(await (await post("")).json()).toMatchObject({ rankedGuilds: 254 });
    expect(calls).toBe(8);
    now += 7 * 86400000;
    expect(await (await post("")).json()).toMatchObject({ rankedGuilds: null, culvert: 60000, rank: 123 });
  } finally { await store.close(); }
});
