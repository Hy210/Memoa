import { expect, test } from "vitest";
import {
  describe as goalsOf, estimate, fillItem, interpretAll, joinAnswer, partOf, saidPart, takeCube, takeGrade, takeHero, tidy, withoutCall, type Plan, type Reply,
} from "../src/assistant";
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

/** 화면과 같은 순서로 읽는다. AI는 부르지 않는다 */
function talk(questions: string[]): string {
  let last: Plan | undefined;
  let asked: string | null = null;
  let said = "";
  for (const question of questions) {
    const full: string = (asked && joinAnswer(asked, withoutCall(question))) || question;
    const { text, hero } = takeHero(full, heroes, heroes[0]);
    const read = (words: string) => {
      const part = saidPart(words);
      const before = part && last && part !== partOf(last.item) ? undefined : last;
      const taken = takeCube(withoutCall(words));
      const grade = takeGrade(taken.text, before, taken.cube?.id);
      if (taken.cube && !taken.text && last) return { grade, reply: { kind: "plans", plans: [{ ...last, cube: taken.cube.id }] } as Reply };
      const reply: Reply = grade.kind === "plans" || grade.kind === "ask" ? grade : interpretAll(tidy(grade.kind === "rest" ? grade.text : taken.text), before);
      if (reply.kind !== "plans") return { grade, reply };
      const plans = reply.plans.map((plan) => {
        const same = before?.item.name === plan.item.name && before.additional === plan.additional ? before : undefined;
        return {
          ...plan, additional: taken.cube?.additional ?? plan.additional, cube: taken.cube?.id ?? same?.cube,
          start: grade.kind === "plans" ? plan.start : ((grade.kind === "rest" ? grade.start : undefined) ?? same?.start),
          miracle: grade.kind === "plans" ? plan.miracle : ((grade.kind === "rest" ? grade.miracle : undefined) ?? same?.miracle),
          stack: grade.kind === "plans" || grade.kind === "rest" ? grade.stack : same?.stack,
        };
      });
      return { grade, reply: { kind: "plans", plans } as Reply };
    };
    let { reply } = read(text);
    let by = "";
    if (reply.kind === "ask") {
      const filled = fillItem(text, gear[hero?.id ?? "a"]!, !hero && saidPart(text) && last ? last.item : null);
      if (filled.text !== text) ({ reply } = read(filled.text));
      if (filled.worn && reply.kind === "plans") by = ` [${filled.worn.name}]`;
    }
    asked = reply.kind === "ask" ? full : null;
    if (reply.kind === "plans" && reply.plans.length === 1) last = reply.plans[0];
    said =
      reply.kind === "plans" ? reply.plans.map(show).join(" & ") + by
      : reply.kind === "ask" ? `되물음: ${reply.message}${/이해하지|읽지 못했어요\. 옵션/.test(reply.message) ? ` → ${reply.choices[0]}` : ""}`
      : "되물음: 두 조건의 관계";
  }
  return said;
}

test("적어 둔 질문의 답이 바뀌지 않는다", async () => {
  const answers = questions.map((line) => (line.startsWith("#") ? line : `${line}\n    ${talk(line.split(" > "))}`));
  await expect(answers.join("\n") + "\n").toMatchFileSnapshot("./fixtures/questions.answers.txt");
});
