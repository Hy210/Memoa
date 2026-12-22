import { weekState } from "./progress";
import type { TaskItem, Weekly } from "./types";

export const GUILD_CONTENTS = [
  { key: "flag", label: "플래그 레이스" },
  { key: "culvert", label: "지하 수로" },
  { key: "mission", label: "주간 미션 포인트" },
] as const;
export type GuildKey = (typeof GUILD_CONTENTS)[number]["key"];

/** 비교할 세 콘텐츠. 응답에 없는 항목은 만들지 않고 undefined로 둔다. */
export function guildOf(weekly: Weekly | undefined): Record<GuildKey, TaskItem | undefined> {
  const find = (text: string) => weekly?.guild.find((item) => item.name.includes(text));
  return { flag: find("플래그 레이스"), culvert: find("지하 수로"), mission: find("주간 미션") };
}

export interface GuildCount {
  done: number;
  pending: number;
  /** 확인 필요와 수로 기록 없음 */
  unknown: number;
}

/** 이번 주 기록이 있는 캐릭터만 센다. 길드 주차 근거는 docs/02-domain.md에 있다. */
export function guildTotals(records: readonly (Weekly | undefined)[], now: number): Record<GuildKey, GuildCount> {
  const zero = (): GuildCount => ({ done: 0, pending: 0, unknown: 0 });
  const totals = { flag: zero(), culvert: zero(), mission: zero() };
  for (const record of records) {
    if (!record || weekState(record, now) === "stale") continue;
    const items = guildOf(record);
    for (const { key } of GUILD_CONTENTS) {
      const item = items[key];
      if (item) totals[key][item.done === null ? "unknown" : item.done ? "done" : "pending"]++;
    }
  }
  return totals;
}
