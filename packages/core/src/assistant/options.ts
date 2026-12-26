import { cubeOf, type CubeId } from "./cubes";
import { hasMainAttack, partOf, type Equipment } from "./equipment";
import { estimate, ratesOf, statNames, type Goal, type Plan } from "./potential";

export interface Preset {
  label: string;
  goals: Goal[];
}
const order = ["공", "마", "보", "방", "공보", "마보", "쿨", "크", "드", "메", "힘", "덱", "인", "럭", "올", "HP"];
/** 수치 대신 줄 수로만 세는 옵션 */
export const linesOnly = (stat: string) => ["크", "드", "메", "공보", "마보"].includes(stat);

/** 이 장비의 잠재에서 나올 수 있는 옵션 */
export function statsOf(item: Equipment, additional: boolean, cube?: CubeId): string[] {
  const found = new Set(
    (ratesOf(item, additional, cube) ?? []).flatMap(Object.keys).map((key) => key.replace(/\d+$/, "")),
  );
  if (hasMainAttack(item)) for (const stat of ["공보", "마보"]) found.add(stat);
  return order.filter((stat) => found.has(stat));
}

const percent = (stat: string, value: number): Goal => ({ stat, value, lines: false, exact: false });
const lines = (stat: string, value: number): Goal => ({ stat, value, lines: true, exact: false });
const main = ["힘", "덱", "인", "럭"];
/** 같은 옵션 세 줄로 나오는 합계와, 두 줄만 떴을 때의 가장 낮은 합계 */
function sumsOf(item: Equipment, additional: boolean, stat: string, cube?: CubeId) {
  const [a = [], b = [], c = []] = (ratesOf(item, additional, cube) ?? []).map((row) =>
    Object.keys(row)
      .filter((key) => key.replace(/\d+$/, "") === stat)
      .map((key) => Number(key.slice(stat.length))),
  );
  const three = new Set(a.flatMap((x) => b.flatMap((y) => c.map((z) => x + y + z))));
  return { two: a.length && b.length ? Math.min(...a) + Math.min(...b) : 0, three: [...three].sort((x, y) => x - y) };
}
/**
 * 장비에 맞는 자주 쓰는 목표. 나올 수 없는 조합은 뺀다.
 * 주스탯을 알면 그 스탯만 여러 수치로, 모르면 네 스탯을 모두 보여 준다. INT면 마력, 그 밖에는 공격력이다.
 */
export function presets(item: Equipment, additional: boolean, stat?: string, cube?: CubeId): Preset[] {
  const part = partOf(item);
  if (cube && cubeOf(cube)!.additional !== additional) return [];
  const stats = stat ? [stat] : main;
  const powers = stat ? [stat === "인" ? "마" : "공"] : ["공", "마"];
  const list: Preset[] = [];
  const add = (label: string, ...goals: Goal[]) => list.push({ label, goals });
  const attack = (pair: boolean, count: number) => {
    for (const power of powers) {
      const { two, three } = sumsOf(item, additional, power, cube);
      for (const v of [...(pair && two ? [two] : []), ...three.slice(0, count)])
        add(power + v + "%", percent(power, v));
    }
  };
  if (part === 2) attack(additional, stat && !additional ? 3 : 2);
  else if (hasMainAttack(item)) {
    if (!additional)
      for (const power of powers) {
        add(power + "·보공 3줄", lines(power + "보", 3));
        add("보보" + power, lines("보", 2), lines(power, 1));
        if (stat) add("보" + power + power, lines("보", 1), lines(power, 2));
      }
    attack(true, additional ? 2 : 1);
  } else {
    if (part === 11) {
      if (!additional) {
        add("쌍크", lines("크", 2));
        for (const s of stats) add("쌍크+" + (statNames[s] ?? s), lines("크", 2), lines(s, 1));
      }
      add("크뎀 1줄", lines("크", 1));
    }
    if (part === 6) for (const v of additional ? [1, 2] : [2, 4, 6]) add("쿨" + v + "초", percent("쿨", v));
    if (part >= 15 && part <= 19 && !additional) {
      add("드메", lines("드", 1), lines("메", 1));
      add("쌍드", lines("드", 2));
      add("쌍메", lines("메", 2));
    }
    const sums = stats.map((s) => ({ s, three: sumsOf(item, additional, s, cube).three }));
    for (let i = 0; i < (stat ? 4 : 2); i++)
      for (const { s, three } of sums) {
        const v = three[i];
        if (v) add((statNames[s] ?? s) + " " + v + "%", percent(s, v));
      }
  }
  return list.filter(({ goals }) => estimate({ item, additional, goals: [goals], cube }));
}

/** 직접 고른 조건을 다시 고쳐 물을 수 있는 짧은 질문으로 적는다. */
export function phrase({ item, additional, goals, cube, start, end, stack }: Plan): string {
  const word = ({ stat, value, lines, exact }: Goal) =>
    stat === "공보" || stat === "마보"
      ? stat[0] + " 방무 빼고 " + value + "줄"
      : (exact ? "딱 " : "") + stat + value + (lines ? "줄" : stat === "쿨" ? "초" : "%");
  const by = cubeOf(cube);
  return [
    ...(by ? [by.name + "로"] : []),
    ...(start ? [start + "에서", ...(stack ? [`천장 ${stack}`] : []), ...(goals.length ? [] : [(end ?? "레전드리") + "까지"])] : []),
    item.name,
    additional ? "에디" : "윗잠",
    goals.map((g) => g.map(word).join(" ")).join(" 또는 "),
  ]
    .filter(Boolean)
    .join(" ");
}
