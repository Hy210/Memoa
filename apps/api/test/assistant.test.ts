import { test, expect } from "vitest";
import { openDatabase } from "./setup";
import { openSession, COOKIE } from "../src/session";
import { createApp } from "../src/app";
import type { Bindings } from "../src/env";

test("도우미는 로그인 사용자의 정해진 조건 표현만 분류하고 한도를 공유한다", async () => {
  const store = await openDatabase();
  try {
    const db = store.db;
    let time = Date.parse("2026-12-25T23:59:00Z");
    const no = async (): Promise<never> => {
      throw Error("외부 호출 금지");
    };
    const app = createApp({ now: () => time, transport: no, mock: no, sleep: no });
    const tokens: string[] = [];
    for (const uid of ["one", "two", "mock-x"]) {
      await db.prepare("INSERT INTO users(id) VALUES(?)").bind(uid).run();
      tokens.push(await openSession(db, uid, null, time));
    }
    let calls = 0;
    const env: Bindings = {
      DB: db,
      AI: {
        run: async (_m, { messages, chat_template_kwargs }) => {
          expect(chat_template_kwargs.enable_thinking).toBe(false);
          calls++;
          expect(messages[1]?.content).toBe("조건 A랑 조건 B");
          const content = calls === 1 ? "비교" : "관리자";
          return { choices: [{ message: { content } }], usage: { neurons: 2 } };
        },
      },
    };
    const request = (index: number, phrase = "조건 A랑 조건 B") =>
      app.request(
        "http://localhost/api/assistant/relation",
        {
          method: "POST",
          headers: { cookie: COOKIE + "=" + tokens[index], "Sec-Fetch-Site": "same-origin" },
          body: JSON.stringify({ phrase, user: "two" }),
        },
        env,
      );
    expect((await request(3)).status).toBe(401);
    expect((await request(2)).status).toBe(403);
    expect((await request(0, "자유 입력")).status).toBe(400);
    const report = (reason: string) =>
      app.request(
        "http://localhost/api/assistant/feedback",
        {
          method: "POST",
          headers: { cookie: COOKIE + "=" + tokens[0], "Sec-Fetch-Site": "same-origin" },
          body: JSON.stringify({ reason }),
        },
        env,
      );
    expect((await report("직접 입력")).status).toBe(400);
    expect((await report("옵션")).status).toBe(204);
    expect(await db.prepare("SELECT reason,total FROM assistant_feedback").first()).toEqual({
      reason: "옵션",
      total: 1,
    });
    expect(calls).toBe(0);
    expect(await (await request(0)).json()).toEqual({ relation: "비교" });
    expect(await db.prepare("SELECT user_id,calls,neurons FROM assistant_usage").first()).toEqual({
      user_id: "one",
      calls: 1,
      neurons: 2,
    });
    await db.prepare("UPDATE assistant_usage SET calls=299").run();
    const concurrent = await Promise.all([request(0), request(0)]);
    expect(concurrent.map((x) => x.status).sort()).toEqual([200, 429]);
    expect(await (await request(1)).json()).toEqual({ relation: null });
    await db.prepare("UPDATE assistant_usage SET neurons=4500").run();
    expect((await request(1)).status).toBe(429);
    time += 120000;
    expect((await request(0)).status).toBe(200);
    env.AI = { run: async () => ({ choices: [{ message: { content: "" } }] }) };
    expect((await request(0)).status).toBe(503);
    env.AI = undefined;
    expect((await request(0)).status).toBe(503);
  } finally {
    await store.close();
  }
});
