import type { Notice } from "./types";

export const isSunday = (notice: Notice): boolean =>
  notice.title.replace(/\s/g, "").replaceAll("썬", "선").includes("선데이메이플");

export const activeEvents = (notices: readonly Notice[], now: number): Notice[] =>
  notices.filter((notice) => now < notice.end).sort((a, b) => a.end - b.end);

/** "[출석 이벤트] - 화이트 아르크스"를 분류와 이름으로 나눈다. 분류가 없는 공지는 null */
export function eventTitle(title: string): { category: string | null; name: string } {
  const [, category, name] = /^\[([^\]]+)\]\s*-?\s*(.+)$/.exec(title.trim()) ?? [];
  return { category: category?.trim() ?? null, name: (name ?? title).trim().replace(/\s*&\s*/g, " & ") };
}

export interface EventGroup {
  /** 같은 묶음이 끝나는 시각. 시작 전이면 시작하는 시각 */
  at: number;
  upcoming: boolean;
  items: Notice[];
}

/** 끝나는 시각이 같은 공지를 묶어 먼저 끝나는 순으로 둔다. 시작 전인 공지는 뒤에 시작 순으로 둔다. */
export function groupEvents(notices: readonly Notice[], now: number): EventGroup[] {
  const groups = new Map<string, EventGroup>();
  for (const notice of activeEvents(notices, now)) {
    const upcoming = now < notice.start;
    const at = upcoming ? notice.start : notice.end;
    const key = `${upcoming}:${at}`;
    const group = groups.get(key) ?? { at, upcoming, items: [] };
    group.items.push(notice);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => Number(a.upcoming) - Number(b.upcoming) || a.at - b.at);
}

export function countdown(notice: Pick<Notice, "start" | "end">, now: number): string {
  if (now >= notice.end) return "종료";
  const upcoming = notice.start > now;
  const minutes = Math.floor(((upcoming ? notice.start : notice.end) - now) / 60_000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const left =
    days >= 7 ? `${Math.floor(days / 7)}주 ${days % 7}일`
    : days > 0 ? `${days}일 ${hours % 24}시간`
    : hours > 0 ? `${hours}시간 ${minutes % 60}분`
    : minutes > 0 ? `${minutes}분`
    : "1분 미만";
  return left + (upcoming ? " 후 시작" : " 남음");
}
