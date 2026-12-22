import { weekOf } from "./time";
import type { TaskItem, Weekly } from "./types";

export interface Progress {
  cleared: number;
  total: number;
  /** 확인 필요 항목 수. total에는 포함되고 cleared에는 포함되지 않는다. */
  unknown: number;
  complete: boolean;
}

export function progressOf(items: readonly TaskItem[]): Progress {
  const cleared = items.filter((item) => item.done === true).length;
  const unknown = items.filter((item) => item.done === null).length;
  return { cleared, total: items.length, unknown, complete: items.length > 0 && cleared === items.length };
}

/**
 * unfetched: 조회한 적 없음 / stale: 지난 주차 기록 / empty: 등록한 주간 보스 없음
 * 왕관은 complete에만 붙는다.
 */
export type WeekState = "unfetched" | "stale" | "empty" | "partial" | "complete";

export function weekState(weekly: Weekly | undefined, now: number): WeekState {
  if (!weekly) return "unfetched";
  if (weekOf(weekly.fetchedAt) !== weekOf(now)) return "stale";
  const { total, complete } = progressOf(weekly.bosses);
  return total === 0 ? "empty" : complete ? "complete" : "partial";
}

/** 확인 필요 항목도 남은 항목으로 본다. */
export const pendingOf = <T extends TaskItem>(items: readonly T[]): T[] =>
  items.filter((item) => item.done !== true);

/**
 * 넥슨 ID 공통 에픽 던전. 이번 주 기록에서 던전별 최신 항목을 고른다.
 * 한 사용자의 한 연결에서 나온 기록만 넘겨야 한다.
 */
export function accountEpic(records: readonly Weekly[], now: number): TaskItem[] {
  const week = weekOf(now);
  const latest = new Map<string, TaskItem>();
  for (const record of records
    .filter((r) => weekOf(r.fetchedAt) === week)
    .sort((a, b) => b.fetchedAt - a.fetchedAt))
    for (const item of record.epic) if (!latest.has(item.name)) latest.set(item.name, item);
  return [...latest.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** 여러 캐릭터의 이번 주 주간 보스 합계. 미조회와 지난 주 기록은 합치지 않고 outdated로 센다. */
export function boardTotals(records: readonly (Weekly | undefined)[], now: number) {
  const totals = { cleared: 0, total: 0, outdated: 0 };
  for (const record of records) {
    if (!record || weekState(record, now) === "stale") {
      totals.outdated++;
      continue;
    }
    const { cleared, total } = progressOf(record.bosses);
    totals.cleared += cleared;
    totals.total += total;
  }
  return totals;
}
