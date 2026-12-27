import { REPORT_REASONS, type AssistantReport, type ReportTurn } from "@memoa/contracts";
import type { Bindings, Runtime } from "./env";

const API = "https://discord.com/api/v10";
const DAY = 86_400_000;
/** 디스코드에 신고를 두는 기간 */
export const KEEP = 30 * DAY;
/** 한 사람이 24시간 동안 보낼 수 있는 신고 */
const DAILY = 20;
/** 이 예약 실행에서 기한이 지난 신고를 지운다. wrangler.jsonc의 triggers와 같아야 한다 */
export const PURGE_CRON = "30 18 * * *";

export const canReport = (env: Bindings) => !!env.DISCORD_BOT_TOKEN && /^\d{5,25}$/.test(env.DISCORD_REPORT_CHANNEL ?? "");

const text = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max;

/** 화면이 만든 신고를 확인한다. 모르는 칸은 버린다. */
export function readReport(value: Record<string, unknown>): AssistantReport | null {
  const { reason, scope, note, version, target, turns } = value;
  if (!REPORT_REASONS.some((x) => x === reason) || (scope !== "답변" && scope !== "전체")) return null;
  if (!text(note, 200) || !text(version, 40) || !Array.isArray(turns) || !turns.length || turns.length > 40) return null;
  if (!Number.isInteger(target) || !turns[target as number]) return null;
  const clean: ReportTurn[] = [];
  for (const turn of turns as (Partial<Record<keyof ReportTurn, unknown>> | null)[]) {
    if (!turn || !text(turn.question, 1000) || !text(turn.read, 1000) || !text(turn.answer, 2000)) return null;
    clean.push({ question: turn.question, read: turn.read, answer: turn.answer });
  }
  return { reason: reason as AssistantReport["reason"], scope, note, version, target: target as number, turns: clean };
}

const discord = (env: Bindings, runtime: Runtime, method: string, path: string, body?: FormData) =>
  runtime.transport(new Request(API + path, {
    method, body, redirect: "manual", signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, "User-Agent": "DiscordBot (https://discord.com/developers, 1.0)" },
  }));

/** 글에서 서식으로 읽히지 않게 한 줄로 줄인다 */
const line = (value: string, max: number) => {
  const flat = value.replace(/\s+/g, " ").trim();
  return (flat.length > max ? flat.slice(0, max) + "…" : flat).replace(/[\\*_~`|<>[\]]/g, "\\$&") || "없음";
};

/** 신고 하나를 포럼 글 하나로 만든다. 전체 내용은 첨부 파일에 있다. */
export function reportForm(report: AssistantReport, label: string, tags: string[]): FormData {
  const turn = report.turns[report.target]!;
  const content = [
    `**질문** ${line(turn.question, 200)}`,
    `**모아의 이해** ${line(turn.read, 200)}`,
    `**답변** ${line(turn.answer, 300)}`,
    `**의견** ${line(report.note, 200)}`,
    `${report.scope === "전체" ? "대화 전체" : "이 답변과 앞 대화"} ${report.turns.length}개 · 버전 ${line(report.version, 40)}`,
  ].join("\n");
  const form = new FormData();
  form.set("payload_json", JSON.stringify({
    name: `#${label} ${report.reason}`,
    auto_archive_duration: 10080,
    applied_tags: tags,
    message: {
      content: content.slice(0, 2000), flags: 4, allowed_mentions: { parse: [] },
      attachments: [{ id: 0, filename: "report.json" }],
    },
  }));
  form.set("files[0]", new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }), "report.json");
  return form;
}

/** 디스코드에 글이 올라간 것을 확인했을 때만 sent다. 실패하면 내용은 어디에도 남지 않는다. */
export async function sendReport(env: Bindings, runtime: Runtime, user: string, report: AssistantReport, local: boolean): Promise<"sent" | "too_many" | "unavailable"> {
  if (!canReport(env)) return "unavailable";
  const { DB: db, DISCORD_REPORT_CHANNEL: channel } = env;
  const now = runtime.now();
  const row = await db.prepare(`INSERT INTO assistant_reports(user_id, created_at, expires_at) SELECT ?1, ?2, ?3
    WHERE (SELECT count(*) FROM assistant_reports WHERE user_id = ?1 AND created_at > ?4) < ${DAILY} RETURNING id`)
    .bind(user, now, now + KEEP, now - DAY).first<{ id: number }>();
  if (!row) return "too_many";
  let thread: unknown;
  let failed = "";
  try {
    const forum = await discord(env, runtime, "GET", `/channels/${channel}`);
    const found = forum.ok ? await forum.json<{ available_tags?: { id: string; name: string }[] }>() : null;
    const tag = found?.available_tags?.find(({ name }) => name === "신규");
    const posted = found && await discord(env, runtime, "POST", `/channels/${channel}/threads`, reportForm(report, (local ? "L" : "") + row.id, tag ? [tag.id] : []));
    if (posted?.ok) thread = (await posted.json<{ id?: unknown }>()).id;
    else failed = String((posted ?? forum).status);
  } catch (error) {
    failed = error instanceof Error ? error.name : "오류";
  }
  if (typeof thread !== "string" || !/^\d+$/.test(thread)) {
    // 신고 내용은 로그에 남기지 않는다
    console.warn("신고 전송 실패", failed);
    await db.prepare("DELETE FROM assistant_reports WHERE id = ?").bind(row.id).run();
    return "unavailable";
  }
  await db.prepare("UPDATE assistant_reports SET thread = ? WHERE id = ?").bind(thread, row.id).run();
  return "sent";
}

/** 기록을 지우는 사용자의 신고를 바로 지울 대상으로 바꾼다. 연결 행을 지우기 전에 실행한다. */
export const expireReports = (db: D1Database, connection: string) =>
  db.prepare("UPDATE assistant_reports SET expires_at = 0 WHERE user_id = (SELECT user_id FROM connections WHERE id = ?)").bind(connection);

/** 기한이 지난 디스코드 글을 지운다. 지우지 못한 글은 다음 실행에서 다시 지운다. */
export async function purgeReports(env: Bindings, runtime: Runtime): Promise<void> {
  if (!canReport(env)) return;
  const { DB: db } = env;
  const { results } = await db.prepare("SELECT id, thread FROM assistant_reports WHERE expires_at <= ? ORDER BY expires_at, id LIMIT 20")
    .bind(runtime.now()).all<{ id: number; thread: string | null }>();
  for (const { id, thread } of results) {
    if (thread) {
      const gone = await discord(env, runtime, "DELETE", `/channels/${thread}`).catch(() => null);
      if (!gone?.ok && gone?.status !== 404) {
        console.warn("신고 삭제 실패", gone?.status ?? "연결");
        return;
      }
    }
    await db.prepare("DELETE FROM assistant_reports WHERE id = ?").bind(id).run();
  }
}
