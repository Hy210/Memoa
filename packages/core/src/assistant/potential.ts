import rates from "./rates.json";
import { cubeOf, fits, type CubeId } from "./cubes";
import { level, partOf, type Equipment } from "./equipment";
import { rankSteps, resetPrice, type Grade, type RankStep } from "./grades";
import { dice } from "./starforce";
export interface Goal {
  stat: string;
  value: number;
  lines: boolean;
  exact: boolean;
}
export interface Plan {
  item: Equipment;
  additional: boolean;
  goals: Goal[][];
  budget?: number;
  /** 없으면 메소 재설정 */
  cube?: CubeId;
  /** 지금 등급. 없으면 이미 목표 등급이라 등업 비용을 더하지 않는다 */
  start?: Grade;
  /** 옵션 목표 없이 등업만 할 때의 목표 등급. 이때 goals는 비어 있다 */
  end?: Grade;
  /** 미라클 타임. 등급 상승 확률만 2배가 된다 */
  miracle?: boolean;
  /** 지금 등급에서 연달아 실패한 횟수. 등급과 재설정 방법마다 따로 쌓인다 */
  stack?: number;
}
const index: Record<string, number | undefined> = rates.index;
const tables = rates.tables as unknown as Record<string, number>[][];
/** 공식 확률표는 120~200과 201 이상으로 나뉜다. 표가 없는 구간은 undefined */
export function ratesOf(item: Equipment, additional: boolean, cube?: CubeId) {
  const l = level(item);
  const key = [
    cubeOf(cube)?.table ?? (additional ? "addi" : "black"),
    partOf(item),
    l < 120 ? 100 : l <= 200 ? 200 : 250,
  ].join("-");
  return tables[index[key] ?? -1];
}
const caps: Record<string, number> = { skill: 1, invincible: 1, ignore: 2, chance: 2 };
export const statNames: Record<string, string> = {
  공보: "공격력%·보공 합계",
  마보: "마력%·보공 합계",
  공: "공격력",
  마: "마력",
  드: "드롭률",
  메: "메획",
  인: "INT",
  럭: "LUK",
  힘: "STR",
  덱: "DEX",
  크: "크뎀",
  보: "보공",
  방: "방무",
  쿨: "쿨감",
  올: "올스탯",
};
/** ‘유니크 → 레전드리’. 등업하지 않으면 빈 문자열 */
export const climbOf = ({ start, end, cube }: Plan): string => (start ? `${start} → ${end ?? cubeOf(cube)?.grade ?? "레전드리"}` : "");
export function describe(goals: Goal[][]) {
  return goals
    .map((group) =>
      group
        .map(
          (g) =>
            (statNames[g.stat] ?? g.stat) +
            " " +
            g.value +
            (g.lines ? "줄" : g.stat === "쿨" ? "초" : "%") +
            (g.exact ? " 정확히" : " 이상"),
        )
        .join(" + "),
    )
    .join(" 또는 ");
}
// 앞줄에서 제한을 채운 옵션을 빼고 남은 공개 확률을 다시 정규화한다.
/** 한 번 재설정해서 목표가 나올 확률. 나올 수 없는 목표가 있으면 null */
function chance({ item, additional, goals, cube }: Plan): number | null {
  const rows = ratesOf(item, additional, cube);
  if (!rows || !goals.length || goals.some((group) => !group.length)) throw new Error("확률표 또는 목표 누락");
  const tests = goals.flat();
  const sums = tests.map(() => 0);
  const counts: Record<string, number> = {};
  const possible = goals.map(() => false);
  const options = rows.map((row) =>
    Object.entries(row).map(([key, w]) => {
      const stat = key.replace(/\d+$/, "");
      const delta = tests.map((g) => {
        const match =
          (g.lines && (g.stat === "공보" || g.stat === "마보") && (stat === "보" || stat === g.stat[0])) ||
          g.stat === stat ||
          (!g.lines && stat === "올" && ["힘", "덱", "인", "럭"].includes(g.stat));
        return match ? (g.lines ? 1 : Number(key.slice(stat.length))) : 0;
      });
      return { key, w, delta };
    }),
  );
  const groups = goals.map((group) => group.map((g) => tests.indexOf(g)));
  function walk(i: number): number {
    if (i === 3) {
      let hit = false;
      for (const [j, group] of groups.entries()) {
        if (group.every((k) => (tests[k]!.exact ? sums[k] === tests[k]!.value : sums[k]! >= tests[k]!.value))) {
          possible[j] = true;
          hit = true;
        }
      }
      return hit ? 1 : 0;
    }
    let mass = 0,
      success = 0;
    for (const { key, w, delta } of options[i]!) {
      const count = counts[key] ?? 0;
      if (count === (caps[key] ?? Infinity)) continue;
      counts[key] = count + 1;
      for (let j = 0; j < sums.length; j++) sums[j] = sums[j]! + delta[j]!;
      mass += w;
      success += w * walk(i + 1);
      for (let j = 0; j < sums.length; j++) sums[j] = sums[j]! - delta[j]!;
      counts[key] = count;
    }
    return success / mass;
  }
  const p = walk(0);
  return !p || possible.includes(false) ? null : p;
}

const RUNS = 20_000;

/** 등업과 옵션을 합친 비용의 분포. 같은 조건이면 언제나 같은 값이 나온다. */
function spread(steps: RankStep[], p: number, cost: number): number[] {
  const roll = dice(steps.length * 7919 + Math.round(p * 1e7));
  const tries = (chance: number) => (chance >= 1 ? 1 : Math.ceil(Math.log1p(-roll()) / Math.log1p(-chance)) || 1);
  return Array.from({ length: RUNS }, () => {
    let total = 0;
    for (const step of steps) total += Math.min(tries(step.p), step.most ?? Infinity) * step.cost;
    return total + (tries(p) - 1) * cost;
  }).sort((a, b) => a - b);
}

export interface Rank {
  steps: RankStep[];
  /** 등업에 드는 평균 */
  mean: number;
  /** 등업한 뒤 옵션을 띄우는 데 더 드는 평균. 등업만 하면 0 */
  after: number;
}
export interface Estimate {
  p: number;
  cost: number;
  mean: number;
  attempts: number;
  median: number;
  p90: number;
  rolls?: number;
  within?: number;
  /** 등업부터 시작할 때만 있다 */
  rank?: Rank;
}

/** 큐브로 계산하면 비용 자리의 값은 모두 큐브 개수다. 큐브 값은 알 수 없어 예산은 쓰지 않는다. */
export function estimate(plan: Plan): Estimate | null {
  const { item, additional, goals, cube, start } = plan;
  const by = cubeOf(cube);
  const budget = cube ? undefined : plan.budget;
  if (!fits(item, cube) || (by && by.additional !== additional)) return null;
  if (!goals.length && !start) return null;
  const top = (by?.grade ?? "레전드리") as Grade;
  const cost = cube ? 1 : resetPrice(item, additional, top);
  const p = goals.length ? chance(plan) : 1;
  if (!p) return null;
  if (start) {
    const steps = rankSteps(item, additional, start, goals.length ? top : (plan.end ?? top), cube, plan.miracle, plan.stack);
    if (!steps) return null;
    const mean = steps.reduce((sum, step) => sum + step.tries * step.cost, 0);
    // 마지막 등업에서 나온 옵션이 목표에 맞을 수도 있어 한 번을 뺀다.
    const after = cost * (1 / p - 1);
    const totals = spread(steps, p, cost);
    const at = (q: number) => totals[Math.floor(totals.length * q)]!;
    return {
      p,
      cost,
      mean: mean + after,
      attempts: steps.reduce((sum, step) => sum + step.tries, 0) + 1 / p - 1,
      median: at(0.5),
      p90: at(0.9),
      within: budget === undefined ? undefined : totals.filter((total) => total <= budget).length / totals.length,
      rank: { steps, mean, after },
    };
  }
  const log = Math.log1p(-p);
  const quantile = (q: number) => cost * (p === 1 ? 1 : Math.ceil(Math.log1p(-q) / log));
  const rolls = budget === undefined ? undefined : Math.floor(budget / cost);
  return {
    p,
    cost,
    mean: cost / p,
    attempts: 1 / p,
    median: quantile(0.5),
    p90: quantile(0.9),
    rolls,
    within: rolls === undefined ? undefined : rolls === 0 ? 0 : -Math.expm1(rolls * log),
  };
}
