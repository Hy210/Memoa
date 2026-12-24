import { formatWeek, weekOf, type PastBosses, type WeekState } from "@memoa/core";

const WEEK = 7 * 86_400_000;

/** 접속 전에 조회한 기록의 안내. 지난 주 기록이면 그 뒤 접속했는지 모른다. */
export const awayNote = (state: WeekState): string =>
  state === "stale" ? "접속 전에 조회해 목록이 없습니다." : "접속한 뒤 다시 조회하면 이번 주 목록이 나옵니다.";

export const pastTitle = ({ week }: PastBosses, now: number): string =>
  week === weekOf(now - WEEK) ? "지난주에 등록한 보스" : `${formatWeek(week)}에 등록한 보스`;
