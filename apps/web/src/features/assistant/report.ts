import type { AssistantReport, ReportTurn } from "@memoa/contracts";
import type { Hero } from "@memoa/core";
import { writeRoute } from "@memoa/core/assistant";
import { planLabel } from "./PotentialCard";
import type { Turn } from "./useDialogue";

export type ReportDraft = Pick<AssistantReport, "scope" | "target" | "turns">;
/** 서버가 받는 본문 크기보다 조금 작게 잡는다 */
const LIMIT = 60_000;
const cut = (text: string, max: number) => (text.length > max ? text.slice(0, max - 1) + "…" : text);

/** 내 캐릭터와 조회한 유저의 이름을 번호로 바꾼다. 질문에 적기만 하고 조회하지 않은 이름은 알 수 없다. */
function hideNames(turns: readonly Turn[], heroes: readonly Hero[]) {
  const names = new Map(heroes.map(({ name }, i) => [name.toLowerCase(), `캐릭터${i + 1}`]));
  let others = 0;
  for (const { record } of turns)
    for (const name of [record && "name" in record.query ? record.query.name : undefined, record?.missing])
      if (name && name.length > 1 && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), `유저${++others}`);
  const words = [...names.keys()].sort((a, b) => b.length - a.length);
  if (!words.length) return (text: string) => text;
  const any = new RegExp(words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "gi");
  return (text: string) => text.replace(any, (word) => names.get(word.toLowerCase()) ?? word);
}

/** 도우미가 질문을 어떻게 읽었는지. 해석이 틀렸는지 계산이 틀렸는지 구분하는 데 쓴다 */
function understood(turn: Turn, heroes: readonly Hero[]): string {
  const parts: string[] = [];
  if (turn.record) {
    const row = JSON.parse(writeRoute(turn.record.query, heroes)) as Record<string, unknown>;
    parts.push(
      Object.entries(row)
        .filter(([, value]) => value !== null)
        .map(([key, value]) => `${key}: ${String(value)}`)
        .join(", "),
    );
  }
  for (const { plan } of turn.answers ?? []) parts.push(planLabel(plan) + (plan.cube ? ` · 큐브 ${plan.cube}` : ""));
  if (turn.picks) parts.push("확인 필요: " + turn.picks.map((plans) => plans.map(planLabel).join(" ↔ ")).join(" / "));
  if (turn.relation) parts.push("두 조건의 관계를 되물음");
  return `${parts.join(" + ") || "못 읽음"} (${turn.by ?? "규칙"})`;
}

/** 신고할 내용을 만든다. 답은 화면에 보이는 글자를 그대로 옮긴다. */
export function draftReport(
  turns: readonly Turn[],
  id: number,
  scope: ReportDraft["scope"],
  heroes: readonly Hero[],
  shown: (id: number) => string,
): ReportDraft {
  const at = turns.findIndex((turn) => turn.id === id);
  let first = scope === "전체" ? 0 : Math.max(0, at - 1);
  const chosen = scope === "전체" ? turns : turns.slice(first, at + 1);
  const hide = hideNames(turns, heroes);
  const all: ReportTurn[] = chosen.map((turn) => ({
    question: cut(hide(turn.question), 1000),
    read: cut(hide(understood(turn, heroes)), 1000),
    answer: cut(hide(shown(turn.id)), 2000),
  }));
  // 너무 길면 오래된 대화부터 뺀다. 신고한 답은 남긴다
  while (first < at && new Blob([JSON.stringify(all)]).size > LIMIT) {
    all.shift();
    first++;
  }
  while (all.length > at - first + 1 && new Blob([JSON.stringify(all)]).size > LIMIT) all.pop();
  return { scope, target: at - first, turns: all };
}
