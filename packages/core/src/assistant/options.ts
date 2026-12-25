import { hasMainAttack, level, partOf, type Equipment } from "./equipment";
import { estimate, ratesOf, statNames, type Goal, type Plan } from "./potential";

export interface Preset {
  label: string;
  goals: Goal[];
}
const order = ["공", "마", "보", "방", "공보", "마보", "쿨", "크", "드", "메", "힘", "덱", "인", "럭", "올", "HP"];
/** 수치 대신 줄 수로만 세는 옵션 */
export const linesOnly = (stat: string) => ["크", "드", "메", "공보", "마보"].includes(stat);

/** 이 장비의 레전드리 잠재에서 나올 수 있는 옵션 */
export function statsOf(item: Equipment, additional: boolean): string[] {
  const found = new Set((ratesOf(item, additional) ?? []).flatMap(Object.keys).map((key) => key.replace(/\d+$/, "")));
  if (hasMainAttack(item)) for (const stat of ["공보", "마보"]) found.add(stat);
  return order.filter((stat) => found.has(stat));
}

const percent = (stat: string, value: number): Goal => ({ stat, value, lines: false, exact: false });
const lines = (stat: string, value: number): Goal => ({ stat, value, lines: true, exact: false });
const main = ["힘", "덱", "인", "럭"];
/**
 * 장비에 맞는 자주 쓰는 목표. 나올 수 없는 조합은 뺀다.
 * 주스탯을 알면 그 스탯만 여러 수치로, 모르면 네 스탯을 모두 보여 준다. INT면 마력, 그 밖에는 공격력이다.
 */
export function presets(item: Equipment, additional: boolean, stat?: string): Preset[] {
  const part = partOf(item);
  const high = level(item) > 200;
  const stats = stat ? [stat] : main;
  const powers = stat ? [stat === "인" ? "마" : "공"] : ["공", "마"];
  const list: Preset[] = [];
  const add = (label: string, ...goals: Goal[]) => list.push({ label, goals });
  const attack = (values: number[]) => {
    for (const power of powers) for (const v of values) add(power + v + "%", percent(power, v));
  };
  if (part === 2) attack(additional ? [21, 30, 33] : stat ? [30, 33, 36] : [30, 33]);
  else if (hasMainAttack(item)) {
    if (!additional)
      for (const power of powers) {
        add(power + "·보공 3줄", lines(power + "보", 3));
        add("보보" + power, lines("보", 2), lines(power, 1));
        if (stat) add("보" + power + power, lines("보", 1), lines(power, 2));
      }
    attack(additional ? [21, 30, 33] : [21, 30]);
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
    // 올스탯은 한 줄이 낮아 합계도 따로 둔다.
    const values =
      stat === "올"
        ? additional
          ? [14, 16, 17, 19]
          : [21, 24, 27]
        : additional
          ? high
            ? [21, 23, 25]
            : [18, 20, 22]
          : high
            ? [30, 33, 36, 39]
            : [27, 30, 33, 36];
    const shown = stat ? values : values.slice(1, 3);
    for (const v of shown) for (const s of stats) add((statNames[s] ?? s) + " " + v + "%", percent(s, v));
  }
  return list.filter(({ goals }) => estimate({ item, additional, goals: [goals] }));
}

/** 직접 고른 조건을 다시 고쳐 물을 수 있는 짧은 질문으로 적는다. */
export function phrase({ item, additional, goals }: Plan): string {
  const word = ({ stat, value, lines, exact }: Goal) =>
    stat === "공보" || stat === "마보"
      ? stat[0] + " 방무 빼고 " + value + "줄"
      : (exact ? "딱 " : "") + stat + value + (lines ? "줄" : stat === "쿨" ? "초" : "%");
  return [item.name, additional ? "에디" : "윗잠", goals.map((g) => g.map(word).join(" ")).join(" 또는 ")].join(" ");
}
