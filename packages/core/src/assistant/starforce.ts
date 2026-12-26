/** 스타포스 기댓값. 확률과 규칙은 공식 공지, 강화 비용과 복구 비용은 여러 계산기가 일치한 값이다. 근거는 docs/05-assistant.md */

export const mvpTiers = ["없음", "실버", "골드", "다이아 이상"] as const;
export const guards = ["추천", "사용", "안 함"] as const;
export const recovers = ["추천", "그대로 복구", "12성 복구"] as const;
export interface StarSettings {
  mvp: (typeof mvpTiers)[number];
  /** PC방이나 VIP 멤버십 */
  pc: boolean;
  guard: (typeof guards)[number];
  recover: (typeof recovers)[number];
}
export const defaultStarSettings: StarSettings = { mvp: "없음", pc: false, guard: "추천", recover: "추천" };

/** 썬데이 메이플 혜택 */
export interface StarEvent {
  /** 강화 비용 30% 할인 */
  cost: boolean;
  /** 21성 이하 파괴 확률 30% 감소 */
  destroy: boolean;
  /** 흔적 복구 메소 20% 할인 */
  restore: boolean;
  /** 10성 이하 1+1 */
  double: boolean;
}
export const noEvent: StarEvent = { cost: false, destroy: false, restore: false, double: false };
export const shining: StarEvent = { cost: true, destroy: true, restore: true, double: false };

export interface StarPlan {
  name: string;
  level: number;
  from: number;
  to: number;
  /** 예비 장비 한 개의 값. 모르면 없다 */
  spare?: number;
  budget?: number;
}

const success = [95, 90, 85, 85, 80, 75, 70, 65, 60, 55, 50, 45, 40, 35, 30, 30, 30, 15, 15, 15, 30, 15, 15, 10, 10, 10, 7, 5, 3, 1];
/** 실패했을 때 파괴되는 비율(%) */
const broken = [...Array<number>(15).fill(0), 3, 3, 8, 8, 10, 15, 15, ...Array<number>(8).fill(20)];
const divisor: Record<number, number> = { 10: 571, 11: 314, 12: 214, 13: 157, 14: 107, 17: 150, 18: 70, 19: 45, 21: 125 };
const discount = { 없음: 0, 실버: 0.03, 골드: 0.05, "다이아 이상": 0.1 };
/** 그대로 복구할 때 드는 메소(백만). 표에 없는 레벨은 레벨의 세제곱으로 잇는다 */
const fees: Record<number, number[]> = {
  140: [149, 359, 606, 1380, 2280, 4020, 5050, 8290],
  160: [222, 535, 904, 2060, 3410, 6000, 7540, 12400],
  200: [433, 1050, 1770, 4010, 6650, 11800, 14800, 24200],
  250: [846, 2040, 3450, 7830, 13000, 22900, 28800, 47300],
};
const spares = [1, 1, 1, 1, 2, 2, 3, 4];
/** 예비 장비 대신 받는 추가 메소(억). 19성, 20성, 21성, 22성 */
const extras: Record<string, number[]> = { 아스트라: [10, 10, 20, 30], 데스티니: [100, 100, 200, 300] };

export function maxStars(level: number): number {
  return level < 95 ? 5 : level < 108 ? 8 : level < 118 ? 10 : level < 128 ? 15 : level < 138 ? 20 : 30;
}

/** 스타포스를 계산할 수 없는 장비의 이유 */
export function starBlock(name: string): string | null {
  if (name.includes("제네시스")) return "제네시스 무기는 22성으로 고정되어 강화할 수 없어요.";
  if (name.includes("타일런트")) return "슈페리얼 장비는 강화 규칙이 달라서 아직 계산하지 못해요.";
  return null;
}

export function starOdds(star: number, event: StarEvent = noEvent) {
  // 스타캐치의 5%는 2026-03-19부터 항상 적용된다.
  const p = (success[star]! / 100) * 1.05;
  const d = ((1 - p) * broken[star]!) / 100;
  return { p, d: event.destroy && star <= 21 ? d * 0.7 : d };
}

export function starCost(level: number, star: number, guard: boolean, settings: StarSettings, event: StarEvent): number {
  const base =
    100 * Math.round((1000 + (level ** 3 * (star < 10 ? star + 1 : (star + 1) ** 2.7)) / (star < 10 ? 36 : (divisor[star] ?? 200))) / 100);
  const mine = star < 17 ? 1 - discount[settings.mvp] - (settings.pc ? 0.05 : 0) : 1;
  // 파괴 방지로 더 내는 메소에는 할인이 붙지 않는다.
  return Math.round(base * mine * (event.cost ? 0.7 : 1)) + (guard ? 2 * base : 0);
}

const canGuard = (star: number) => star >= 15 && star <= 17;

/** 파괴 직전 성급(23성부터는 22성)으로 되돌리는 비용 */
export function restoreCost(name: string, level: number, star: number, event: StarEvent): { star: number; meso: number; spares: number } {
  const to = Math.min(star, 22);
  const index = to - 15;
  const levels = Object.keys(fees).map(Number);
  const upper = levels.find((l) => l >= level) ?? levels.at(-1)!;
  const lower = levels.findLast((l) => l <= level) ?? levels[0]!;
  const [a, b] = [fees[lower]![index]!, fees[upper]![index]!];
  const cube = (l: number) => l ** 3;
  const fee =
    lower === upper
      ? a * (cube(level) / cube(lower))
      : a + ((cube(level) - cube(lower)) / (cube(upper) - cube(lower))) * (b - a);
  const special = Object.keys(extras).find((word) => name.includes(word));
  const extra = special && to >= 19 ? extras[special]![to - 19]! * 1e8 : 0;
  return { star: to, meso: Math.round(fee) * 1e6 * (event.restore ? 0.8 : 1) + extra, spares: special ? 1 : spares[index]! };
}

export interface StarStep {
  star: number;
  p: number;
  d: number;
  cost: number;
  guard: boolean;
  /** 파괴됐을 때 그대로 복구하는지. 파괴되지 않으면 null */
  restore: boolean | null;
  /** 다음 성까지의 평균. 파괴 뒤 다시 올리는 비용까지 포함한다 */
  meso: number;
  spares: number;
  broken: number;
  tries: number;
}
type Sum = Pick<StarStep, "meso" | "spares" | "broken" | "tries">;
const zero = (): Sum => ({ meso: 0, spares: 0, broken: 0, tries: 0 });
const add = (a: Sum, b: Sum): Sum => ({ meso: a.meso + b.meso, spares: a.spares + b.spares, broken: a.broken + b.broken, tries: a.tries + b.tries });

/** 성급마다 파괴 방지와 복구 방법을 정한다. 추천은 메소와 예비 장비 값을 더한 평균이 가장 작은 쪽이다. */
function climb(plan: StarPlan, settings: StarSettings, event: StarEvent): StarStep[] {
  const { name, level, to } = plan;
  const price = plan.spare ?? 0;
  const worth = (sum: Sum) => sum.meso + sum.spares * price;
  const steps: StarStep[] = [];
  const between = (from: number, until: number) => steps.slice(from, until).reduce<Sum>(add, zero());
  for (let star = 0; star < to; star++) {
    const { p, d } = starOdds(star, event);
    const options: StarStep[] = [];
    for (const guard of [false, true]) {
      if (guard ? !canGuard(star) || settings.guard === "안 함" : canGuard(star) && settings.guard === "사용") continue;
      const cost = starCost(level, star, guard, settings, event);
      const risk = guard ? 0 : d;
      for (const restore of risk ? [false, true] : [null]) {
        if (restore !== null && settings.recover !== "추천" && restore !== (settings.recover === "그대로 복구")) continue;
        let back = zero();
        if (restore) {
          const fee = restoreCost(name, level, star, event);
          back = add(between(fee.star, star), { meso: fee.meso, spares: fee.spares, broken: 1, tries: 0 });
        } else if (restore === false) back = add(between(12, star), { meso: 0, spares: 1, broken: 1, tries: 0 });
        options.push({
          star, p, d: risk, cost, guard, restore,
          meso: (cost + risk * back.meso) / p,
          spares: (risk * back.spares) / p,
          broken: (risk * back.broken) / p,
          tries: (1 + risk * back.tries) / p,
        });
      }
    }
    steps.push(options.reduce((best, x) => (worth(x) < worth(best) ? x : best)));
  }
  return steps;
}

/** 같은 조건에는 언제나 같은 결과가 나오게 난수를 고정한다. */
export function dice(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORK = 3_000_000;

/** 모의 강화로 총비용(메소와 예비 장비 값)의 분포를 구한다. 너무 오래 걸리는 목표는 생략한다. */
function spread(plan: StarPlan, steps: StarStep[], event: StarEvent, tries: number): number[] | null {
  const runs = Math.min(20_000, Math.floor(WORK / Math.max(tries, 1)));
  if (runs < 1000) return null;
  const roll = dice(plan.level * 1000 + plan.from * 40 + plan.to);
  const price = plan.spare ?? 0;
  const lost = steps.map((step) => {
    if (step.restore === null) return { to: step.star, pay: 0 };
    if (!step.restore) return { to: 12, pay: price };
    const fee = restoreCost(plan.name, plan.level, step.star, event);
    return { to: fee.star, pay: fee.meso + fee.spares * price };
  });
  const totals: number[] = [];
  for (let run = 0; run < runs; run++) {
    let star = plan.from;
    let total = 0;
    while (star < plan.to) {
      const step = steps[star]!;
      total += step.cost;
      const x = roll();
      if (x < step.p) star += event.double && star <= 10 ? 2 : 1;
      else if (x < step.p + step.d) {
        total += lost[star]!.pay;
        star = lost[star]!.to;
      }
    }
    totals.push(total);
  }
  return totals.sort((a, b) => a - b);
}

export interface StarResult extends Sum {
  /** 예비 장비 값까지 더한 평균. 값을 모르면 메소만 센다 */
  total: number;
  /** 한 번도 파괴되지 않을 확률 */
  safe: number;
  median?: number;
  p90?: number;
  /** 예산 안에 끝낼 확률 */
  within?: number;
  steps: StarStep[];
}

const possible = ({ name, level, from, to }: StarPlan) =>
  [from, to].every(Number.isInteger) && from >= 0 && from < to && to <= maxStars(level) && !starBlock(name);

export function estimateStars(plan: StarPlan, settings: StarSettings, event: StarEvent): StarResult | null {
  const { from, to } = plan;
  if (!possible(plan)) return null;
  const all = climb(plan, settings, event);
  let sum = zero();
  let safe = 1;
  const steps: StarStep[] = [];
  for (let star = from; star < to; star += event.double && star <= 10 ? 2 : 1) {
    const step = all[star]!;
    steps.push(step);
    sum = add(sum, step);
    safe *= step.p / (step.p + step.d);
  }
  const totals = spread(plan, all, event, sum.tries);
  const at = (q: number) => totals?.[Math.min(totals.length - 1, Math.floor(totals.length * q))];
  return {
    ...sum,
    total: sum.meso + sum.spares * (plan.spare ?? 0),
    safe,
    median: at(0.5),
    p90: at(0.9),
    within: plan.budget === undefined || !totals ? undefined : totals.filter((x) => x <= plan.budget!).length / totals.length,
    steps,
  };
}

export interface RestoreAdvice {
  /** 강화하던 성급 */
  star: number;
  back: number;
  /** 그대로 복구 */
  keep: { meso: number; spares: number; total: number };
  /** 12성으로 복구한 뒤 같은 성급까지 다시 올리는 평균 */
  rebuild: { meso: number; spares: number; total: number };
  better: "그대로 복구" | "12성 복구";
}

/** 파괴된 성급마다 그대로 복구하는 편과 12성에서 다시 올리는 편을 견준다. */
export function restoreAdvice(plan: StarPlan, settings: StarSettings, event: StarEvent): RestoreAdvice[] {
  const top = Math.min(plan.to - 1, 22);
  if (!possible(plan)) return [];
  const steps = climb(plan, { ...settings, recover: "추천" }, event);
  const price = plan.spare ?? 0;
  const advice: RestoreAdvice[] = [];
  for (let star = Math.max(15, Math.min(plan.from, 22)); star <= top; star++) {
    // 파괴 방지를 쓰는 성급에서는 파괴되지 않는다.
    if (steps[star]!.guard) continue;
    const fee = restoreCost(plan.name, plan.level, star, event);
    const again = steps.slice(12, fee.star).reduce<Sum>(add, zero());
    const keep = { meso: fee.meso, spares: fee.spares, total: fee.meso + fee.spares * price };
    const rebuild = { meso: again.meso, spares: 1 + again.spares, total: again.meso + (1 + again.spares) * price };
    advice.push({ star, back: fee.star, keep, rebuild, better: keep.total <= rebuild.total ? "그대로 복구" : "12성 복구" });
  }
  return advice;
}

/** 썬데이 공지의 혜택 제목에서 스타포스에 영향을 주는 것만 고른다. */
export function starEventOf(benefits: readonly string[]): StarEvent {
  const lines = benefits.map((line) => line.replace(/\s/g, ""));
  const has = (pattern: RegExp) => lines.some((line) => pattern.test(line));
  if (has(/샤이닝스타포스/)) return { ...shining, double: has(/스타포스.*1\+1/) };
  return {
    cost: has(/스타포스강화비용30%할인/),
    destroy: has(/스타포스.*확률30%감소/),
    restore: has(/흔적복구.*20%할인/),
    double: has(/스타포스.*1\+1/),
  };
}
