const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const KST = 9 * HOUR;
/** 1970-01-01은 목요일이므로 KST로 옮긴 시각을 7일로 나누면 목요일 0시 경계가 된다. */
const WEEK = 7 * DAY;

/** 주간 보스 주차 ID. 조회 시각 이전 가장 가까운 목요일 00시(KST)의 날짜 */
export function weekOf(at: number): string {
  return new Date(Math.floor((at + KST) / WEEK) * WEEK).toISOString().slice(0, 10);
}

/** 한국 시각 MM.DD HH:mm */
export function formatKst(at: number): string {
  const iso = new Date(at + KST).toISOString();
  return `${iso.slice(5, 7)}.${iso.slice(8, 10)} ${iso.slice(11, 16)}`;
}

/** 한국 시각 MM.DD HH:mm:ss. 다시 시도할 수 있는 시각에 쓴다. */
export const formatKstSeconds = (at: number): string => `${formatKst(at)}:${new Date(at).toISOString().slice(17, 19)}`;

/** 주차 ID를 YYYY.MM.DD ~ MM.DD(수요일)로 표시 */
export function formatWeek(week: string): string {
  const last = new Date(Date.parse(week) + 6 * DAY).toISOString();
  return `${week.replaceAll("-", ".")} ~ ${last.slice(5, 7)}.${last.slice(8, 10)}`;
}

/** 그 시각이 속한 한국 날짜의 0시 */
export const kstDayStart = (at: number): number => Math.floor((at + KST) / DAY) * DAY - KST;

/** 1월 20일 (화). 자정에 끝나는 기간은 전날 밤까지이므로 전날로 표시한다. */
export function formatDay(at: number, end = false): string {
  const date = new Date(at + KST - (end ? 1 : 0));
  return `${date.getUTCMonth() + 1}월 ${date.getUTCDate()}일 (${"일월화수목금토"[date.getUTCDay()]})`;
}

/** 서버가 한 시간에 한 번만 기록하는 마지막 사용 시각. 한 시간보다 잘게 나누지 않는다. */
export function sinceUse(at: number, now: number): string {
  const hours = Math.floor((now - at) / 3_600_000);
  if (hours < 1) return "1시간 이내";
  return hours < 24 ? `${hours}시간 전` : `${Math.floor(hours / 24)}일 전`;
}
