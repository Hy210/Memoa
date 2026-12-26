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

test("규칙이 못 읽은 질문은 로그인 사용자만 AI로 해석하고 같은 한도를 쓴다", async () => {
  const store = await openDatabase();
  try {
    const db = store.db;
    const time = Date.parse("2026-12-25T12:00:00Z");
    const no = async (): Promise<never> => {
      throw Error("외부 호출 금지");
    };
    const app = createApp({ now: () => time, transport: no, mock: no, sleep: no });
    const tokens: string[] = [];
    for (const uid of ["one", "mock-x"]) {
      await db.prepare("INSERT INTO users(id) VALUES(?)").bind(uid).run();
      tokens.push(await openSession(db, uid, null, time));
    }
    let content = "";
    const sent: string[] = [];
    const env: Bindings = {
      DB: db,
      AI: {
        run: async (_m, { messages }) => {
          sent.push(messages[1]!.content as string);
          return { choices: [{ message: { content } }], usage: { neurons: 13 } };
        },
      },
    };
    const request = (index: number, value: object) =>
      app.request(
        "http://localhost/api/assistant/read",
        {
          method: "POST",
          headers: { cookie: COOKIE + "=" + tokens[index], "Sec-Fetch-Site": "same-origin" },
          body: JSON.stringify(value),
        },
        env,
      );
    const ok = { question: "나 미트라 공30 가고싶은데", last: null };
    expect((await request(2, ok)).status).toBe(401);
    expect((await request(1, ok)).status).toBe(403);
    for (const bad of [{ last: null }, { question: " ", last: null }, { question: "가".repeat(161), last: null }])
      expect((await request(0, bad)).status).toBe(400);
    expect((await request(0, { ...ok, last: "가".repeat(1001) })).status).toBe(400);
    expect(sent).toEqual([]);
    content = '```json\n{"종류":"기타","plans":[]]}\n```';
    expect(await (await request(0, ok)).json()).toEqual({ answer: { 종류: "기타", plans: [] } });
    expect(sent).toEqual(["직전 계산: 없음\n질문: 나 미트라 공30 가고싶은데"]);
    expect(await db.prepare("SELECT calls,neurons FROM assistant_usage").first()).toEqual({ calls: 1, neurons: 13 });
    content = "잘 모르겠어요";
    expect(await (await request(0, ok)).json()).toEqual({ answer: null });
    content = "";
    expect((await request(0, ok)).status).toBe(503);
    const usage = (index: number) =>
      app.request("http://localhost/api/assistant/usage", { headers: { cookie: COOKIE + "=" + tokens[index] } }, env);
    // 지난 날짜의 사용량은 세지 않는다.
    await db.prepare("INSERT INTO users(id) VALUES('old')").run();
    await db.prepare("INSERT INTO assistant_usage(user_id,day,calls,neurons) VALUES('old',1,1,500)").run();
    expect(await (await usage(0)).json()).toEqual({ used: 39, limit: 9000, account: false });
    expect((await usage(1)).status).toBe(403);
    expect((await usage(2)).status).toBe(401);
    await db.prepare("DELETE FROM assistant_usage WHERE user_id='old'").run();
    await db.prepare("UPDATE assistant_usage SET neurons=8990").run();
    expect((await request(0, ok)).status).toBe(429);
    expect(sent).toHaveLength(3);
  } finally {
    await store.close();
  }
});

test("토큰이 있으면 계정 전체 사용량을 쓰고, 실패하면 앱이 센 값으로 돌아간다", async () => {
  const store = await openDatabase();
  try {
    const db = store.db;
    let time = Date.parse("2026-12-25T12:00:00Z");
    const no = async (): Promise<never> => {
      throw Error("외부 호출 금지");
    };
    let answer: () => Response = () => new Response("", { status: 500 });
    const asked: { auth: string | null; body: string }[] = [];
    const transport = async (request: Request) => {
      expect(request.url).toBe("https://api.cloudflare.com/client/v4/graphql");
      asked.push({ auth: request.headers.get("Authorization"), body: await request.text() });
      return answer();
    };
    const app = createApp({ now: () => time, transport, mock: no, sleep: no });
    await db.prepare("INSERT INTO users(id) VALUES('one')").run();
    const token = await openSession(db, "one", null, time);
    const day = Math.floor(time / 86400000);
    await db.prepare("INSERT INTO assistant_usage(user_id,day,calls,neurons) VALUES('one',?,3,40)").bind(day).run();
    const env: Bindings = { DB: db, AI: { run: no }, CF_ANALYTICS_TOKEN: "synthetic", CF_ACCOUNT_ID: "account" };
    const usage = async () => {
      const r = await app.request(
        "http://localhost/api/assistant/usage",
        { headers: { cookie: COOKIE + "=" + token } },
        env,
      );
      return r.json();
    };
    const groups = (list: object[]) => () =>
      Response.json({ data: { viewer: { accounts: [{ aiInferenceAdaptiveGroups: list }] } }, errors: null });
    answer = groups([{ sum: { totalNeurons: 8200.5 } }]);
    expect(await usage()).toEqual({ used: 8200.5, limit: 10000, account: true });
    expect(asked[0]!.auth).toBe("Bearer synthetic");
    expect(JSON.parse(asked[0]!.body).variables).toEqual({ account: "account", date: "2026-12-25" });
    // 30초 안에는 다시 묻지 않는다.
    await usage();
    expect(asked).toHaveLength(1);
    // 집계가 아직 늦으면 메모아가 센 값을 쓴다.
    time += 30000;
    answer = groups([]);
    expect(await usage()).toEqual({ used: 40, limit: 10000, account: true });
    for (const broken of [
      () => new Response("", { status: 403 }),
      () => new Response("not json"),
      () => Response.json({ data: null, errors: [{ message: "denied" }] }),
    ]) {
      time += 30000;
      answer = broken;
      expect(await usage()).toEqual({ used: 40, limit: 9000, account: false });
    }
    expect(asked).toHaveLength(5);
  } finally {
    await store.close();
  }
});

test("도구 선택은 질문과 직전 칸만 AI로 보내고 형식이 다르면 거절한다", async () => {
  const store = await openDatabase();
  try {
    const db = store.db;
    const time = Date.parse("2026-12-26T12:00:00Z");
    const no = async (): Promise<never> => {
      throw Error("외부 호출 금지");
    };
    const app = createApp({ now: () => time, transport: no, mock: no, sleep: no });
    const tokens: string[] = [];
    for (const uid of ["one", "mock-x"]) {
      await db.prepare("INSERT INTO users(id) VALUES(?)").bind(uid).run();
      tokens.push(await openSession(db, uid, null, time));
    }
    const sent: string[] = [];
    const env: Bindings = {
      DB: db,
      AI: {
        run: async (_m, { messages }) => {
          sent.push(messages[1]!.content as string);
          return { choices: [{ message: { content: '{"도구":"수익","보기":"합계"}' } }], usage: { neurons: 5 } };
        },
      },
    };
    const post = (index: number, input: object) =>
      app.request(
        "http://localhost/api/assistant/route",
        {
          method: "POST",
          headers: { cookie: COOKIE + "=" + tokens[index], "Sec-Fetch-Site": "same-origin" },
          body: JSON.stringify(input),
        },
        env,
      );
    expect((await post(2, { question: "얼마", last: null })).status).toBe(401);
    expect((await post(1, { question: "얼마", last: null })).status).toBe(403);
    for (const input of [
      { question: "", last: null },
      { question: "가".repeat(401), last: null },
      { question: "얼마" },
      { question: "얼마", last: { question: "앞" } },
      { question: "얼마", last: { question: "앞", answer: "가".repeat(301) } },
    ])
      expect((await post(0, input)).status).toBe(400);
    expect(sent).toEqual([]);
    expect(await (await post(0, { question: "나 얼마 벌었어", last: null })).json()).toEqual({
      answer: { 도구: "수익", 보기: "합계" },
    });
    await post(0, { question: "지난주는?", last: { question: "나 얼마 벌었어", answer: "{}" } });
    expect(sent).toEqual([
      "직전 질문: 없음\n질문: 나 얼마 벌었어",
      "직전 질문: 나 얼마 벌었어\n직전 답: {}\n질문: 지난주는?",
    ]);
    expect(await db.prepare("SELECT calls,neurons FROM assistant_usage").first()).toEqual({ calls: 2, neurons: 10 });
    env.AI = undefined;
    expect((await post(0, { question: "얼마", last: null })).status).toBe(503);
  } finally {
    await store.close();
  }
});
