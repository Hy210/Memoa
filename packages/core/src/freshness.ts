import { kstDayStart } from "./time";

export type ResourceKind = "roster" | "events" | "hero";

const MINUTE = 60_000;
const TTL: Record<ResourceKind, number> = { roster: 60 * MINUTE, events: 2 * MINUTE, hero: 5 * MINUTE };

/** 이 시각 이하에 조회한 기록은 다시 조회할 수 있다. 캐릭터는 KST 날짜가 바뀌면 기한이 남아도 만료된다. */
export function staleBefore(kind: ResourceKind, now: number): number {
  const expired = now - TTL[kind];
  return kind === "hero" ? Math.max(expired, kstDayStart(now) - 1) : expired;
}

export const isFresh = (kind: ResourceKind, fetchedAt: number | null | undefined, now: number): boolean =>
  fetchedAt != null && fetchedAt > staleBefore(kind, now);
