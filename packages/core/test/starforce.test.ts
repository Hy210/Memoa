import { expect, test } from "vitest";
import { defaultStarSettings as base, estimateStars, maxStars, noEvent, restoreAdvice, restoreCost, shining, starBlock, starCost, starEventOf, starOdds, type StarPlan } from "../src/assistant";

const plan = (change: Partial<StarPlan>): StarPlan => ({ name: "아케인셰이드 신발", level: 200, from: 0, to: 17, ...change });

test("확률은 2026-09-17 공식 표와 같다", () => {
  const percent = (star: number) => { const { p, d } = starOdds(star); return [p, d].map((x) => Number((x * 100).toFixed(4))); };
  expect([0, 1, 5, 14].map((s) => percent(s)[0])).toEqual([99.75, 94.5, 78.75, 31.5]);
  expect(percent(15)).toEqual([31.5, 2.055]);
  expect(percent(17)).toEqual([15.75, 6.74]);
  expect(percent(19)).toEqual([15.75, 8.425]);
  expect(starOdds(21, shining).d).toBeCloseTo(starOdds(21).d * 0.7, 12);
  expect(starOdds(22, shining).d).toBe(starOdds(22).d);
  expect([94, 95, 108, 118, 128, 138].map(maxStars)).toEqual([5, 8, 10, 15, 20, 30]);
});

test("할인은 17성까지만 더하고 파괴 방지 추가 비용은 깎지 않는다", () => {
  const cost = (star: number, guard = false, change = {}, event = noEvent) => starCost(200, star, guard, { ...base, ...change }, event);
  const plain = cost(16);
  expect(cost(0)).toBe(223_200);
  expect(cost(16, false, { mvp: "다이아 이상", pc: true })).toBe(Math.round(plain * 0.85));
  expect(cost(17, false, { mvp: "다이아 이상", pc: true })).toBe(cost(17));
  expect(cost(16, true, {}, shining)).toBe(Math.round(plain * 0.7) + 2 * plain);
});

test("파괴가 없는 구간은 비용을 성공 확률로 나눈 합과 같다", () => {
  const result = estimateStars(plan({ to: 15 }), base, noEvent)!;
  const expected = Array.from({ length: 15 }, (_, s) => starCost(200, s, false, base, noEvent) / starOdds(s).p).reduce((a, b) => a + b);
  expect(result.meso).toBeCloseTo(expected, 3);
  expect([result.broken, result.spares, result.safe]).toEqual([0, 0, 1]);
  // 10성 이하 1+1은 두 단계를 한 번에 올린다
  expect(estimateStars(plan({ to: 4 }), base, { ...noEvent, double: true })!.steps.map((x) => x.star)).toEqual([0, 2]);
});

test("추천은 직접 고른 어떤 방법보다 비싸지 않고 모의 강화와도 맞는다", () => {
  for (const spare of [0, 3e8, 5e9]) {
    const target = plan({ from: 12, to: 22, spare });
    const best = estimateStars(target, base, noEvent)!;
    for (const guard of ["사용", "안 함"] as const)
      for (const recover of ["그대로 복구", "12성 복구"] as const)
        expect(best.total).toBeLessThanOrEqual(estimateStars(target, { ...base, guard, recover }, noEvent)!.total * (1 + 1e-9));
    expect(best.median!).toBeLessThan(best.p90!);
    expect(estimateStars(target, base, shining)!.total).toBeLessThan(best.total);
  }
  // 예산을 평균의 몇 배로 늘리면 성공 확률이 1에 가까워진다
  const target = plan({ from: 15, to: 18, spare: 1e9 });
  const { total } = estimateStars(target, base, noEvent)!;
  expect(estimateStars({ ...target, budget: total / 20 }, base, noEvent)!.within).toBeLessThan(0.1);
  expect(estimateStars({ ...target, budget: total * 12 }, base, noEvent)!.within).toBeGreaterThan(0.99);
  expect(estimateStars({ ...target, budget: total }, base, noEvent)).toEqual(estimateStars({ ...target, budget: total }, base, noEvent));
});

test("복구 비용과 필요한 장비 수", () => {
  expect(restoreCost("아케인셰이드 신발", 200, 22, noEvent)).toEqual({ star: 22, meso: 242e8, spares: 4 });
  expect(restoreCost("아케인셰이드 신발", 200, 25, shining)).toEqual({ star: 22, meso: 242e8 * 0.8, spares: 4 });
  expect(restoreCost("아스트라 카드", 200, 21, shining)).toEqual({ star: 21, meso: 148e8 * 0.8 + 20e8, spares: 1 });
  const middle = restoreCost("파풀라투스 마크", 145, 18, noEvent).meso;
  expect(middle).toBeGreaterThan(138e7);
  expect(middle).toBeLessThan(206e7);
  const cheap = restoreAdvice(plan({ from: 18, to: 22, spare: 0 }), base, noEvent);
  const dear = restoreAdvice(plan({ from: 18, to: 22, spare: 2e11 }), base, noEvent);
  expect(cheap.map((x) => x.star)).toEqual([18, 19, 20, 21]);
  // 예비 장비가 아주 비싸면 한 개만 쓰는 쪽이 낫지만, 12성에서 올리다 또 터지는 몫까지 센다
  for (const row of [...cheap, ...dear]) expect(row.better).toBe(row.keep.total <= row.rebuild.total ? "그대로 복구" : "12성 복구");
});

test("계산할 수 없는 장비와 목표", () => {
  expect(starBlock("제네시스 카드")).toContain("22성");
  for (const change of [{ name: "타일런트 헤르메스 부츠" }, { from: 17 }, { to: 31 }, { level: 120, to: 16 }, { from: -1 }]) expect(estimateStars(plan(change), base, noEvent)).toBeNull();
  expect(estimateStars(plan({ from: 22, to: 30 }), base, noEvent)!.median).toBeUndefined();
});

test("썬데이 혜택은 실제 공지 문장에서 읽는다", () => {
  expect(starEventOf(["샤이닝 스타포스 타임"])).toEqual(shining);
  expect(starEventOf(["미라클 타임", "스타포스 강화 비용 30% 할인", "21성 이하에서 스타포스 강화 시 파괴 확률 30% 감소", "흔적 복구 비용 20% 할인"])).toEqual(shining);
  expect(starEventOf(["주문의 흔적 강화 비용 50% 할인", "스타포스 10성 이하에서 강화 시 1+1", "21성 이하에서 스타포스 강화 시 파괴 확률 30% 감소"])).toEqual({ ...noEvent, destroy: true, double: true });
  expect(starEventOf(["몬스터파크 클리어 경험치 추가 250%", "메인 스탯의 강화 확률 20% 증가"])).toEqual(noEvent);
});
