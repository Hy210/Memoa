import { expect, test } from "vitest";
import { createApp } from "../src/app";
import type { Runtime } from "../src/env";
import { COOKIE, openSession } from "../src/session";
import { seal } from "../src/vault";
import { openDatabase } from "./setup";

const HOUR = 60 * 60_000;

test("썬데이 공지의 그림 주소를 한 번만 조회하고 실패하면 이전 주소를 쓴다", async () => {
  const store = await openDatabase();
  const db = store.db;
  try {
    let now = Date.parse("2026-12-24T12:00:00+09:00");
    const env = { DB: db, KEY_SECRET: btoa("x".repeat(32)) };
    await db.prepare("INSERT INTO users VALUES ('owner')").run();
    await db.prepare("INSERT INTO connections(id,user_id,credential) VALUES ('a','owner',?)").bind(await seal(env.KEY_SECRET, "a", "test")).run();
    const notice = { url: "", start: now, end: now + 24 * HOUR };
    await db.prepare("INSERT INTO cache(connection_id,resource,data,fetched_at,reservation,retry_at) VALUES ('a','events',?,?,'t',0)")
      .bind(JSON.stringify([{ ...notice, id: 1, title: "스페셜 썬데이 메이플" }, { ...notice, id: 2, title: "출석부" }]), now).run();
    const calls: string[] = [];
    let answer = () => Response.json({ contents: '<img src="https://lwi.nexon.com/sunday.png">' });
    const runtime: Runtime = {
      now: () => now,
      sleep: async (ms) => void (now += ms),
      mock: async () => { throw new Error(); },
      transport: async (request) => { calls.push(request.url); return answer(); },
    };
    const cookie = `${COOKIE}=${await openSession(db, "owner", "내 PC", now)}`;
    const post = (id: unknown) => createApp(runtime).request("https://example.com/api/sunday", {
      method: "POST", headers: { cookie, "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" }, body: JSON.stringify({ id }),
    }, env);
    const found = { image: "https://lwi.nexon.com/sunday.png" };

    // 썬데이가 아니거나 목록에 없는 공지는 조회하지 않는다
    expect((await post("1")).status).toBe(400);
    for (const id of [2, 3]) expect((await post(id)).status).toBe(503);
    expect(calls).toEqual([]);

    expect(await (await post(1)).json()).toEqual(found);
    expect(await (await post(1)).json()).toEqual(found);
    expect(calls).toEqual(["https://open.api.nexon.com/maplestory/v1/notice-event/detail?notice_id=1"]);

    now += 7 * HOUR;
    answer = () => new Response(null, { status: 503 });
    expect(await (await post(1)).json()).toEqual(found);
    expect(calls).toHaveLength(2);
    now += HOUR;
    answer = () => Response.json({ contents: "<p>글자만</p>" });
    expect(await (await post(1)).json()).toEqual({ image: null });
  } finally {
    await store.close();
  }
}, 30_000);
