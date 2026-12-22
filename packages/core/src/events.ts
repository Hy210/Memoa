import type { Notice } from "./types";

export const isSunday = (notice: Notice): boolean =>
  notice.title.replace(/\s/g, "").replaceAll("썬", "선").includes("선데이메이플");

export const activeEvents = (notices: readonly Notice[], now: number): Notice[] =>
  notices.filter((notice) => now < notice.end).sort((a, b) => a.end - b.end);

export function countdown(notice: Notice, now: number): string {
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
