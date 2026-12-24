import { weekOf } from "./time";
import type { PastBosses, TaskItem, Weekly } from "./types";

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

/** 초기화 후 접속하지 않은 캐릭터는 보스, 길드, 주간 콘텐츠가 모두 빈 채로 온다. 접속했다면 길드 항목은 등록과 관계없이 있다. */
export const isAway = ({ bosses, guild, quests }: Weekly) => bosses.length + guild.length + quests.length === 0;

/**
 * 접속 전이라 빈 응답에 저장된 기록을 보탠다. 같은 주에 이미 받은 목록은 빈 응답으로 지우지 않는다.
 * fallback은 이전 조회 기록에 목록이 없을 때 쓴다.
 */
export function keepPast(weekly: Weekly, prior: Weekly | undefined, fallback?: PastBosses): Weekly {
  if (!isAway(weekly)) return weekly;
  let past = prior?.past;
  if (prior && !isAway(prior)) {
    if (weekOf(prior.fetchedAt) === weekOf(weekly.fetchedAt))
      return { ...weekly, bosses: prior.bosses, guild: prior.guild, quests: prior.quests };
    past = {
      week: weekOf(prior.fetchedAt),
      bosses: prior.bosses.map(({ name, boss, difficulty }) => ({ name, boss, difficulty })),
    };
  }
  past ??= fallback;
  return past?.bosses.length ? { ...weekly, past } : weekly;
}

/**
 * unfetched: 조회한 적 없음 / stale: 지난 주차 기록 / away: 이번 주 접속 전 / empty: 등록한 주간 보스 없음
 * 왕관은 complete에만 붙는다.
 */
export type WeekState = "unfetched" | "stale" | "away" | "empty" | "partial" | "complete";

export function weekState(weekly: Weekly | undefined, now: number): WeekState {
  if (!weekly) return "unfetched";
  if (weekOf(weekly.fetchedAt) !== weekOf(now)) return "stale";
  if (isAway(weekly)) return "away";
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

/** 여러 캐릭터의 이번 주 주간 보스 합계. 미조회와 지난 주 기록은 outdated, 접속 전은 away로 따로 센다. */
export function boardTotals(records: readonly (Weekly | undefined)[], now: number) {
  const totals = { cleared: 0, total: 0, outdated: 0, away: 0 };
  for (const record of records) {
    const state = weekState(record, now);
    if (!record || state === "stale") {
      totals.outdated++;
      continue;
    }
    if (state === "away") totals.away++;
    const { cleared, total } = progressOf(record.bosses);
    totals.cleared += cleared;
    totals.total += total;
  }
  return totals;
}
