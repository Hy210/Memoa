import { expect, test } from "vitest";
import type { AssistantReport } from "@memoa/contracts";
import { createApp } from "../src/app";
import type { Bindings } from "../src/env";
import { KEEP, PURGE_CRON, purgeReports } from "../src/report";
import { COOKIE, openSession } from "../src/session";
import { openDatabase } from "./setup";
import { readFileSync } from "node:fs";

const report: AssistantReport = {
  reason: "질문을 잘못 이해함", scope: "답변", note: "앞의 *모자* 얘기 @everyone", version: "abc1234", target: 1,
  turns: [
    { question: "모자 25성", read: "도구: 스타포스 (AI)", answer: "평균 비용" },
    { question: "윗잠 4초", read: "못 읽음 (규칙)", answer: "가".repeat(1500) },
  ],
};

test("신고는 디스코드에만 올리고 기한이 지나거나 기록을 지우면 글을 지운다", async () => {
  const store = await openDatabase();
  try {
    const { db } = store;
    let time = Date.parse("2026-12-27T00:00:00Z");
    const sent: { method: string; path: string; form?: FormData }[] = [];
    let answer = 200;
    const app = createApp({
      now: () => time, mock: () => Promise.reject(Error()), sleep: () => Promise.resolve(),
      transport: async (request) => {
        const url = new URL(request.url);
        expect(url.origin).toBe("https://discord.com");
        expect(request.headers.get("Authorization")).toBe("Bot test-token");
        sent.push({ method: request.method, path: url.pathname.replace("/api/v10", ""), ...(request.method === "POST" && { form: await request.formData() }) });
        if (request.method === "GET") return Response.json({ available_tags: [{ id: "7", name: "신규" }, { id: "8", name: "완료" }] });
        if (answer !== 200) return new Response(null, { status: answer });
        return request.method === "DELETE" ? Response.json({}) : Response.json({ id: String(900 + sent.length) });
      },
    });
    await db.batch(["one", "mock-x"].map((id) => db.prepare("INSERT INTO users(id) VALUES(?)").bind(id)));
    await db.prepare("INSERT INTO connections(id,user_id) VALUES('c','one')").run();
    const [one, mock] = [await openSession(db, "one", "내 PC", time), await openSession(db, "mock-x", "내 PC", time)];
    const env: Bindings = { DB: db, DISCORD_BOT_TOKEN: "test-token", DISCORD_REPORT_CHANNEL: "12345" };
    const call = (method: string, path: string, body: unknown, token = one, bindings = env) =>
      app.request("https://memoa.test/api" + path, {
        method, headers: { cookie: COOKIE + "=" + token, "Sec-Fetch-Site": "same-origin" }, body: JSON.stringify(body),
      }, bindings);
    const post = (body: unknown, token?: string, bindings?: Bindings) => call("POST", "/assistant/report", body, token, bindings);
    const rows = async () => (await db.prepare("SELECT * FROM assistant_reports ORDER BY id").all()).results;

    expect((await post(report, "none")).status).toBe(401);
    expect((await post(report, mock)).status).toBe(403);
    for (const bad of [{ ...report, reason: "아무거나" }, { ...report, target: 2 }, { ...report, turns: [] }, { ...report, note: "가".repeat(201) }, { ...report, turns: [null] }])
      expect((await post(bad)).status).toBe(400);
    expect((await post(report, one, { DB: db })).status).toBe(503);
    expect(sent).toEqual([]);

    expect((await post(report)).status).toBe(204);
    expect(sent.map(({ method, path }) => method + path)).toEqual(["GET/channels/12345", "POST/channels/12345/threads"]);
    const form = sent[1]!.form!;
    const payload = JSON.parse(form.get("payload_json") as string);
    expect(payload).toMatchObject({ name: "#1 질문을 잘못 이해함", applied_tags: ["7"], message: { allowed_mentions: { parse: [] } } });
    expect(payload.message.content).toContain("**질문** 윗잠 4초");
    expect(payload.message.content).toContain("앞의 \\*모자\\* 얘기");
    expect(payload.message.content.length).toBeLessThanOrEqual(2000);
    expect(JSON.parse(await (form.get("files[0]") as unknown as Blob).text())).toEqual(report);
    // DB에는 내용을 두지 않는다
    expect(await rows()).toEqual([{ id: 1, user_id: "one", thread: "902", created_at: time, expires_at: time + KEEP }]);

    // 전송에 실패하면 보냈다고 하지 않고 행도 남기지 않는다
    answer = 429;
    expect((await post(report)).status).toBe(503);
    expect(await rows()).toHaveLength(1);

    // 지우지 못한 글은 남겨 두었다가 다시 지운다
    const runtime = { now: () => time, mock: () => Promise.reject(Error()), sleep: () => Promise.resolve(), transport: async (request: Request) => {
      sent.push({ method: request.method, path: new URL(request.url).pathname.replace("/api/v10", "") });
      return new Response(null, { status: answer });
    } };
    await purgeReports(env, runtime);
    expect(sent.at(-1)!.method).toBe("POST");
    time += KEEP;
    await purgeReports(env, runtime);
    expect(sent.at(-1)).toEqual({ method: "DELETE", path: "/channels/902" });
    expect(await rows()).toHaveLength(1);
    answer = 404;
    await purgeReports(env, runtime);
    expect(await rows()).toEqual([]);

    // 하루 한도
    answer = 200;
    await db.batch(Array.from({ length: 20 }, (_, i) => db.prepare("INSERT INTO assistant_reports(user_id,thread,created_at,expires_at) VALUES('one',?,?,?)").bind(String(i + 1), time, time + KEEP)));
    const token = await openSession(db, "one", "내 PC", time);
    expect((await post(report, token)).status).toBe(429);
    // 넥슨 키만 지우면 두고, 기록까지 지우면 글도 지운다
    expect((await call("DELETE", "/connection", { records: false }, token)).status).toBe(200);
    expect(await rows()).toHaveLength(20);
    expect((await call("DELETE", "/connection", { records: true }, token)).status).toBe(200);
    expect(await rows()).toEqual([]);
    expect(sent.filter(({ method }) => method === "DELETE")).toHaveLength(22);
  } finally {
    await store.close();
  }
});

test("신고를 지우는 예약 실행 시각이 배포 설정과 같다", () => {
  expect(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8")).toContain(`"${PURGE_CRON}"`);
});
