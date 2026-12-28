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
    await db
      .prepare("INSERT INTO connections(id,user_id,credential) VALUES ('a','owner',?)")
      .bind(await seal(secret, "a", "test"))
      .run();
    await db
      .prepare(
        "INSERT INTO heroes(connection_id,id,ocid,name,world,job,level,tracked,listed_at,listed) VALUES ('a','h','o','예시','루나','팬텀',200,1,0,1)",
      )
      .run();
    const cookie = COOKIE + "=" + (await openSession(db, "owner", "내 PC", now));
    const endpoint = "https://fcm.googleapis.com/fcm/send/example";
    const pushes: Request[] = [];
    let calls = 0;
    let failRanking = false;
    let releasePage!: () => void;
    const pageGate = new Promise<void>((resolve) => {
      releasePage = resolve;
    });
    const runtime: Runtime = {
      now: () => now,
      sleep: async (ms) => {
        now += ms;
      },
      mock: async () => {
        throw new Error();
      },
      transport: async (req) => {
        if (req.url === endpoint) {
          pushes.push(req);
          return new Response(null, { status: 201 });
        }
        calls++;
        const url = new URL(req.url);
        if (url.pathname.endsWith("/character/basic"))
          return Response.json({ character_name: "예시", character_guild_name: "아침숲", world_name: "루나" });
        if (url.searchParams.has("page")) {
          await pageGate;
          if (failRanking) return new Response(null, { status: 503 });
          const page = Number(url.searchParams.get("page"));
          return Response.json({
            ranking: Array.from({ length: page === 1 ? 200 : 54 }, (_, i) => ({
              date: url.searchParams.get("date"),
              world_name: "루나",
              ranking: (page - 1) * 200 + i + 1,
            })),
          });
        }
        return Response.json({
          ranking: [
            {
              date: url.searchParams.get("date"),
              guild_name: "아침숲",
              world_name: "루나",
              ranking: 123,
              guild_point: url.searchParams.get("ranking_type") === "1" ? 9000 : 60000,
            },
          ],
        });
      },
    };
    const app = createApp(runtime);
    const post = (action: string, id = "h") =>
      app.request(
        "https://example.com/api/guild" + (action ? "/alert" : ""),
        {
          method: "POST",
          headers: { Cookie: cookie, Origin: "https://example.com" },
          body: JSON.stringify({ id, action, endpoint }),
        },
        env,
      );
    const population = async () =>
      (
        await app.request(
          "https://example.com/api/guild/population",
          {
            method: "POST",
            headers: { Cookie: cookie, Origin: "https://example.com" },
            body: JSON.stringify({ id: "h", date: new Date(now + 9 * 3600000).toISOString().slice(0, 10) }),
          },
          env,
        )
      ).json();
    expect((await post("on", "other")).status).toBe(400);
    expect(await (await post("")).json()).toMatchObject({ flag: 9000, culvert: 60000, rank: 123, rankedGuilds: null });
    expect(calls).toBe(3);
    // 한 요청이 외부 응답을 기다리는 동안 다른 요청이 예약 상태를 읽도록 한다.
    const requests = [population(), population()];
    await Promise.race(requests).finally(releasePage);
    const parallel = await Promise.all(requests);
    expect(parallel).toEqual([
      { pending: true, total: null },
      { pending: true, total: null },
    ]);
    expect(calls).toBe(4);
    expect(await population()).toEqual({ pending: false, total: 254 });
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
    await post("");
    expect(await population()).toMatchObject({ total: 254 });
    expect(calls).toBe(8);
    // 목요일 정산일 대신 다음 주 화요일과 수요일에 같은 길드 수로 전날 탐색 위치 재사용 확인
    now += 6 * 86400000;
    failRanking = false;
    expect(await population()).toMatchObject({ pending: true });
    expect(await population()).toMatchObject({ total: 254 });
    now += 86400000;
    const before = calls;
    expect(await population()).toMatchObject({ total: 254 });
    expect(calls - before).toBe(1);
    now += 7 * 86400000;
    failRanking = true;
    expect(await population()).toMatchObject({ code: "unavailable", nexon: { code: "unavailable" } });
    expect(await (await post("")).json()).toMatchObject({ rankedGuilds: null, culvert: 60000, rank: 123 });

    // 조회하지 못한 이유를 알려 주고, 호출이 막힌 동안에는 집계를 기다리게 하지 않는다
    now += 6 * 86400000;
    const until = now + 60000;
    await db.prepare("UPDATE connections SET blocked_until = ?").bind(until).run();
    const blocked = { code: "unavailable", nexon: { code: "rate_limited", retryAt: until } };
    const count = calls;
    expect(await (await post("")).json()).toEqual(blocked);
    expect(await population()).toEqual(blocked);
    expect(calls).toBe(count);
    await db.prepare("UPDATE connections SET blocked_until = 0, credential = 'broken'").run();
    expect(await (await post("")).json()).toEqual({ code: "unavailable", nexon: { code: "credential", retryAt: null } });
  } finally {
    await store.close();
  }
});
