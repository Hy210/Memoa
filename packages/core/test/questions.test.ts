import { expect, test } from "vitest";
import { describe as goalsOf, estimate, lastAfter, listen, type Heard, type Plan, type Ports, type Told } from "../src/assistant";
import type { GearItem, Hero } from "../src";
import questions from "./fixtures/questions.json";

/*
 * 질문마다 기대하는 답을 적어 둔 목록. 답이 하나라도 바뀌면 실패한다. 이어지는 질문은 ' > '로 나눈다.
 * 신고받은 질문은 합성 문장으로 바꿔 questions.json에 추가한다.
 * 의도한 변경이면 바뀐 줄을 읽어 확인한 뒤 `npx vitest run packages/core/test/questions.test.ts -u`로 고친다.
 */
const worn = (slot: string, kind: string, name: string, level: number, main: string | null, additional: string | null): GearItem => ({
  slot, kind, name, icon: null, level, star: 0, scroll: false, stats: [], upgraded: 0, upgradable: 0, cuts: null, soul: null, exceptional: 0, ring: 0, expires: null,
  potential: main ? { grade: main, lines: [] } : null, additional: additional ? { grade: additional, lines: [] } : null,
});
const heroes = [{ id: "a", name: "아침이슬" }, { id: "b", name: "별빛산책" }] as Hero[];
const gear: Record<string, GearItem[]> = {
  a: [
    worn("보조무기", "매그넘", "합성 매그넘", 100, "유니크", "에픽"), worn("무기", "건", "합성 피스톨", 200, "레전드리", "유니크"),
    worn("엠블렘", "엠블렘", "합성 엠블렘", 200, "에픽", null), worn("모자", "모자", "합성 모자", 200, "레전드리", "레전드리"),
    worn("장갑", "장갑", "합성 장갑", 200, "유니크", "레어"), worn("신발", "신발", "합성 신발", 200, null, null),
    worn("반지1", "반지", "합성 링", 200, "유니크", null), worn("반지2", "반지", "다른 합성 링", 200, "에픽", null),
  ],
  b: [worn("보조무기", "카드", "다른 합성 카드", 100, "에픽", "레어")],
};

const show = (plan: Plan) =>
  [
    plan.item.name, plan.additional ? "에디" : "윗잠", plan.goals.length ? goalsOf(plan.goals) : "등업", plan.start && `${plan.start}에서${plan.end ? ` ${plan.end}까지` : ""}`,
    plan.miracle && "미라클", plan.stack && `천장 ${plan.stack}`, plan.cube, plan.budget && `예산 ${plan.budget / 1e8}억`, estimate(plan) ? "" : "계산 불가",
  ].filter(Boolean).join(" · ");

const text = ({ record, answers, picks, ask, relation }: Heard) =>
  [
    record && JSON.stringify(record.query),
    answers?.map(({ plan }) => show(plan)).join(" & "),
    picks && `확인: ${picks.map((plans) => plans.map(show).join(" & ")).join(" / ")}`,
    ask && `되물음: ${ask.message}${/이해하지|옵션 목표를 읽지/.test(ask.message) ? ` → ${ask.choices[0]}` : ""}`,
    relation && "되물음: 두 조건의 관계",
  ].filter(Boolean).join(" + ");

/** 앱과 같은 코드로 대화한다. AI는 답하지 못했다고 보고, 마지막 질문을 AI에 물었는지 적는다 */
async function talk(questions: string[], more: Partial<Ports> = {}): Promise<{ heard: Heard; ai: boolean }> {
  const turns: Told[] = [];
  let last: Plan | undefined;
  let ai = false;
  for (const question of questions) {
    ai = false;
    const ports: Ports = {
      gear: async (who) => ({ gear: gear["id" in who ? who.id : ""] ?? [], magic: false }),
      route: async () => {
        ai = true;
        throw Error();
      },
      explain: () => "AI 없음",
      ...more,
    };
    const { full, heard, later } = listen(question, { turns, before: last, heroes, lead: heroes[0], hero: heroes[0] }, ports);
    const told: Told = { question, full, ...heard, ...(await later) };
    last = lastAfter(told, last);
    turns.push(told);
  }
  return { heard: turns.at(-1)!, ai };
}

test("적어 둔 질문의 답이 바뀌지 않는다", async () => {
  const answers = await Promise.all(
    questions.map(async (line) => {
      if (line.startsWith("#")) return line;
      const { heard, ai } = await talk(line.split(" > "));
      const note = heard.status && !ai ? ` [${heard.status}]` : "";
      return `${line}\n    ${ai ? "(AI에 물음) " : ""}${text(heard)}${note}`;
    }),
  );
  await expect(answers.join("\n") + "\n").toMatchFileSnapshot("./fixtures/questions.answers.txt");
});

test("AI가 고른 도구를 확인해 답으로 바꾼다", async () => {
  const route = (answer: object) => ({ route: async () => ({ 캐릭터: null, 주차: null, 찾기: null, ...answer }) });
  // 등업과 스타포스를 함께 물으면 둘 다 답한다
  const both = await talk(["보조 등업하고 22성"], route({ 도구: "함께", 장비: "보조", 목표: 22 }));
  expect(both.heard).toMatchObject({ by: "AI", record: { query: { tool: "스타포스", to: 22, hero: "a" } }, answers: [{ plan: { start: "유니크", goals: [] } }] });
  // AI가 지어낸 닉네임은 쓰지 않는다
  const own = await talk(["내 전투력 좀 알려줄래"], route({ 도구: "정보", 보기: "전투력", 캐릭터: "지어낸이름" }));
  expect(own.heard.record).toEqual({ query: { tool: "정보", view: "전투력", hero: "a" }, missing: undefined });
  expect((await talk(["번 돈으로 무기 강화 돼?"], route({ 도구: "복합" }))).heard.ask?.message).toContain("하나씩");
  // 로그아웃됐으면 답을 더 만들지 않는다
  const out = listen("오늘 뭐 할까", { turns: [], heroes }, { route: () => Promise.reject(Error()), explain: () => null });
  expect(await out.later).toBeNull();
});
