import items from "./items.json";
import rates from "./rates.json";
export { items };
export type Equipment = (typeof items)[number];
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
}
const tables = rates as Record<string, Record<string, number>[]>;
const caps: Record<string, number> = { skill: 1, invincible: 1, ignore: 2, chance: 2 };
export function level(item: Equipment) {
  return Number(item.table.split("-")[1]);
}
function price(item: Equipment, additional: boolean) {
  const l = level(item);
  return (
    (additional ? [7800, 8300, 8800, 9800] : [4000, 4250, 4500, 5000])[l < 160 ? 0 : l < 200 ? 1 : l < 250 ? 2 : 3]! *
    10000
  );
}
const names: Record<string, string> = {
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
export function describe(goals: Goal[][]) {
  return goals
    .map((group) =>
      group
        .map(
          (g) =>
            (names[g.stat] ?? g.stat) +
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
export function estimate(plan: Plan) {
  const { item, additional, goals, budget } = plan;
  const rows = tables[(additional ? "addi-" : "black-") + item.table];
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
  if (!p || possible.includes(false)) return null;
  const cost = price(item, additional);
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
