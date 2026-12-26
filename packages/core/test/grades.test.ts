import { expect, test } from "vitest";
import { customItem, estimate, findItem, grades, interpret, phrase, takeGrade, type Plan } from "../src/assistant";
import { rankSteps } from "../src/assistant/grades";

const mitra = findItem("미트라의 분노")!;
const attack = [[{ stat: "공", value: 30, lines: false, exact: false }]];
const plan = (change: Partial<Plan> = {}): Plan => ({ item: mitra, additional: false, goals: attack, ...change });

test("등급별 비용과 확률은 공식 표와 같다", () => {
  const main = rankSteps(mitra, false, "레어", "레전드리")!;
  expect(main.map(({ from, to, limit, cost }) => [from, to, limit, cost])).toEqual([
    ["레어", "에픽", 10, 4_500_000],
    ["에픽", "유니크", 42, 18_000_000],
    ["유니크", "레전드리", 107, 38_250_000],
  ]);
  const additional = rankSteps(customItem(6, 160)!, true, "레어", "레전드리")!;
  expect(additional.map(({ p, limit, cost }) => [Number((p * 100).toFixed(4)), limit, cost])).toEqual([
    [2.381, 62, 10_375_000],
    [0.9804, 152, 29_050_000],
    [0.7, 214, 70_550_000],
  ]);
  // 미라클 타임은 확률만 2배로 올린다
  expect(rankSteps(mitra, false, "유니크", "레전드리", undefined, true)![0]).toMatchObject({ p: expect.closeTo(0.028, 9), limit: 107 });
  expect(rankSteps(customItem(6, 160)!, true, "레어", "에픽", "white")![0]).toMatchObject({ p: expect.closeTo(0.047619, 9), limit: 31, cost: 1 });
  // 골드 큐브는 보장이 없고, 실버와 브론즈는 최고 등급을 넘지 못한다
  expect(rankSteps(mitra, false, "유니크", "레전드리", "gold")![0]).toMatchObject({ tries: expect.closeTo(1 / 0.001996, 6), limit: undefined });
  expect(rankSteps(mitra, false, "유니크", "레전드리", "silver")).toBeNull();
  expect(rankSteps(mitra, true, "레어", "유니크", "bronze")).toBeNull();
});

test("보장 횟수를 넣은 평균은 직접 더한 값과 같다", () => {
  const [step] = rankSteps(mitra, false, "유니크", "레전드리")!;
  let alive = 1;
  let mean = 0;
  for (let n = 1; n <= 108; n++) {
    const hit = n === 108 ? alive : alive * step!.p;
    mean += n * hit;
    alive -= hit;
  }
  expect(step!.tries).toBeCloseTo(mean, 9);
});

test("등업 비용을 더하고 마지막 등업에서 바로 뜬 경우를 센다", () => {
  const plain = estimate(plan())!;
  const from = grades.slice(0, 3).map((start) => estimate(plan({ start }))!);
  expect(from[0]!.mean).toBeGreaterThan(from[1]!.mean);
  expect(from[1]!.mean).toBeGreaterThan(from[2]!.mean);
  for (const { mean, rank } of from) {
    expect(rank!.after).toBeCloseTo(plain.mean - plain.cost, 0);
    expect(mean).toBeCloseTo(rank!.mean + rank!.after, 0);
  }
  expect(plain.rank).toBeUndefined();
  const only = estimate(plan({ goals: [], start: "유니크", end: "레전드리" }))!;
  expect(only.rank!.after).toBe(0);
  expect(only.mean).toBeCloseTo(rankSteps(mitra, false, "유니크", "레전드리")![0]!.tries * 38_250_000, 0);
  // 보장이 있어 가장 운이 나빠도 정해진 비용을 넘지 않는다
  const worst = 108 * 38_250_000;
  expect(only.p90).toBeLessThanOrEqual(worst);
  expect(estimate(plan({ goals: [], start: "유니크", budget: worst }))!.within).toBe(1);
  expect(estimate(plan({ goals: [], start: "유니크", budget: only.median }))!.within).toBeCloseTo(0.5, 1);
  expect(estimate(plan({ goals: [], start: "유니크", miracle: true }))!.mean).toBeLessThan(only.mean);
  expect(estimate(plan({ goals: [] }))).toBeNull();
  expect(estimate(plan({ start: "유니크", cube: "silver" }))).toBeNull();
});

test("쌓인 천장은 시작 등급에만 반영한다", () => {
  const steps = (stack: number, cube?: "gold") => rankSteps(mitra, false, "에픽", "레전드리", cube, false, stack)!;
  expect(steps(40).map(({ stack, most }) => [stack, most])).toEqual([[40, 3], [undefined, 108]]);
  // 다 쌓았으면 다음은 확정이고, 더 크게 적어도 넘지 않는다
  for (const stack of [42, 999]) expect(steps(stack)[0]).toMatchObject({ stack: 42, most: 1, tries: expect.closeTo(1, 9) });
  expect(steps(40)[0]!.tries).toBeCloseTo(1 + 0.965 + 0.965 ** 2, 9);
  expect(steps(20, "gold")[0]).toMatchObject({ stack: undefined, most: undefined });
  const only = (stack?: number) => estimate(plan({ goals: [], start: "유니크", stack }))!;
  expect(only(50).mean).toBeLessThan(only().mean);
  expect(only(107)).toMatchObject({ mean: expect.closeTo(38_250_000, 0), p90: 38_250_000 });
});

test("쌓인 천장을 질문에서 읽는다", () => {
  const last = plan({ start: "유니크" });
  const stackOf = (question: string, before?: Plan, cube?: "white") => {
    const reading = takeGrade(question, before, cube);
    return reading.kind === "plans" || reading.kind === "rest" ? reading.stack : reading.kind;
  };
  for (const question of ["천장 50 쌓였어", "천장 50번 쌓였는데?", "50번 쌓였어", "천장이 50이면", "지금 50스택", "보장 횟수 50회 쌓임", "천장 57 남았어", "천장까지 57번 남았는데"])
    expect(stackOf(question, last), question).toBe(50);
  expect(takeGrade("천장 50 쌓였어", last)).toMatchObject({ kind: "plans", plans: [{ start: "유니크", goals: attack }] });
  expect(takeGrade("미트라 유니크에서 천장 50 쌓였는데 공30 얼마")).toMatchObject({ kind: "rest", start: "유니크", stack: 50, text: "미트라 공30 얼마" });
  expect(takeGrade("거공 유니크에서 레전 천장 80")).toMatchObject({ kind: "plans", stack: 80, plans: [{ start: "유니크", end: "레전드리", goals: [] }] });
  // 남은 횟수는 윗잠과 에디, 큐브마다 다른 보장 횟수로 바꾼다
  expect(stackOf("거공 에디 에픽에서 레전까지 천장 10 남았어")).toBe(142);
  expect(stackOf("거공 에디 에픽에서 레전까지 천장 10 남았어", undefined, "white")).toBe(66);
  // 등급을 모르면 묻고, 고른 답을 다시 읽을 수 있다
  const asked = takeGrade("천장 50 쌓였어", plan());
  expect(asked).toMatchObject({ kind: "ask", message: expect.stringContaining("등급마다 따로"), choices: ["유니크에서 시작, 천장 50", "에픽에서 시작, 천장 50", "레어에서 시작, 천장 50"] });
  expect(takeGrade("유니크에서 시작, 천장 50", plan())).toMatchObject({ kind: "plans", stack: 50, plans: [{ start: "유니크" }] });
  expect(takeGrade("유니크에서 시작, 천장 50 남음", plan())).toMatchObject({ stack: 57 });
  // 캐릭터 이름에 든 말은 천장이 아니다
  for (const question of ["미트라 공30 얼마", "힙스택 22성 얼마", "힙스택 신발 17에서 22성"]) expect(takeGrade(question), question).toEqual({ kind: "none" });
  expect(takeGrade("유니크에서 레전 천장 50 쌓였어")).toMatchObject({ kind: "ask", choices: expect.arrayContaining(["유니크에서 레전드리까지 200제 모자, 천장 50"]) });
  expect(takeGrade("유니크에서 레전드리까지 200제 모자, 천장 50")).toMatchObject({ kind: "plans", stack: 50 });
  expect(takeGrade(phrase(plan({ start: "유니크", stack: 50 })))).toMatchObject({ kind: "rest", start: "유니크", stack: 50 });
});

test("등급을 말한 질문을 읽고 나머지는 기존 규칙에 맡긴다", () => {
  const read = (question: string, last?: Plan) => takeGrade(question, last);
  const only = (question: string, last?: Plan) => {
    const reading = read(question, last);
    if (reading.kind !== "plans") return reading.kind;
    const [{ item, additional, start, end, goals, budget }] = reading.plans as [Plan];
    return [item.name, additional ? "에디" : "윗잠", start, end, goals.length, budget];
  };
  expect(read("미트라 공30 얼마야")).toEqual({ kind: "none" });
  expect(only("미트라 유니크에서 레전 가는데 얼마야")).toEqual(["미트라의 분노", "윗잠", "유니크", "레전드리", 0, undefined]);
  expect(only("160제 모자 에디 레어에서 유니크까지")).toEqual(["160제 모자", "에디", "레어", "유니크", 0, undefined]);
  expect(only("거공 에픽에서 등업 비용")).toEqual(["거대한 공포", "윗잠", "에픽", "레전드리", 0, undefined]);
  for (const question of ["미트라 유니크에서 공30 얼마", "유니크인데 미트라 공30", "미트라 유니크부터 등업 포함해서 공30"]) {
    const reading = read(question);
    expect(reading, question).toMatchObject({ kind: "rest", start: "유니크" });
    const reply = interpret(reading.kind === "rest" ? reading.text : "");
    expect(reply.kind === "plans" && reply.plans[0]!.goals[0]![0], question).toMatchObject({ stat: "공", value: 30 });
  }
  // 이어지는 질문
  const last = plan({ budget: 5e10 });
  expect(only("에픽에서 시작", last)).toEqual(["미트라의 분노", "윗잠", "에픽", undefined, 1, 5e10]);
  expect(only("유니크에서는?", last)).toEqual(["미트라의 분노", "윗잠", "유니크", undefined, 1, 5e10]);
  const included = read("등업 비용도 포함된거야?", last);
  expect(included).toMatchObject({ kind: "ask", choices: ["유니크에서 시작", "에픽에서 시작", "레어에서 시작"] });
  expect(included.kind === "ask" && included.message).toContain("등업 비용은 들어 있지 않아요");
  expect(read("레전드리 기준으로는?", plan({ start: "에픽" }))).toMatchObject({ kind: "plans", plans: [{ start: undefined }] });
  expect(read("미라클 타임이면?", plan({ start: "에픽" }))).toMatchObject({ kind: "plans", plans: [{ start: "에픽", miracle: true }] });
  // 모르는 것은 묻는다
  expect(read("미트라 레전 등업 얼마")).toMatchObject({ kind: "ask", choices: ["유니크에서 레전드리까지 미트라 얼마", "에픽에서 레전드리까지 미트라 얼마", "레어에서 레전드리까지 미트라 얼마"] });
  expect(read("에픽에서 레전 얼마")).toMatchObject({ kind: "ask" });
  expect(read("유니크에서 에픽까지 미트라")).toMatchObject({ kind: "ask" });
  expect(read("미트라 에픽에서 유니크까지 공21")).toMatchObject({ kind: "ask" });
});

test("고른 조건을 적은 질문을 다시 읽으면 같은 조건이다", () => {
  for (const start of grades.slice(0, 3)) {
    const question = phrase(plan({ start }));
    const reading = takeGrade(question);
    expect(reading).toMatchObject({ kind: "rest", start });
    expect(takeGrade(phrase(plan({ goals: [], start, end: "레전드리" })))).toMatchObject({ kind: "plans", plans: [{ start, end: "레전드리", goals: [] }] });
  }
});
