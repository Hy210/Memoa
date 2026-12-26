import { activeEvents, eventTitle, groupEvents, isSunday, type EventGroup } from "../events";
import { kstDayStart } from "../time";
import type { Notice } from "../types";

export interface EventQuery {
  tool: "이벤트";
  view: "마감" | "진행중" | "예정" | "찾기";
  find?: string;
}
export interface EventAnswer {
  /** 가장 가까운 썬데이 메이플 */
  sunday: Notice | null;
  groups: EventGroup[];
}

const DAY = 86_400_000;
export const isSundayWord = (word: string | undefined): boolean => /[썬선]데이/.test(word ?? "");

export function answerEvents({ view, find }: EventQuery, notices: readonly Notice[], now: number): EventAnswer {
  const active = activeEvents(notices, now);
  if (view === "찾기" && isSundayWord(find)) {
    const [sunday = null] = active.filter(isSunday).sort((a, b) => a.start - b.start);
    return { sunday, groups: [] };
  }
  const word = (find ?? "").replace(/\s|이벤트/g, "").toLowerCase();
  const keep = active.filter((notice) => {
    if (view === "찾기") return word !== "" && notice.title.replace(/\s/g, "").toLowerCase().includes(word);
    if (view === "예정") return notice.start > now;
    return notice.start <= now && (view === "진행중" || notice.end <= kstDayStart(now) + 8 * DAY);
  });
  return { sunday: null, groups: groupEvents(keep, now) };
}

export const eventName = (notice: Notice): string => eventTitle(notice.title).name;
