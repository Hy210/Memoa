import { InvalidResponseError } from "./parse";
import { kstDayStart, weekOf } from "./time";

export interface GuildRanking {
  name: string;
  world: string;
  date: string;
  flag: number | null;
  culvert: number | null;
  rank: number | null;
  rankedGuilds: number | null;
}

export function rankingDate(now: number) {
  const start = kstDayStart(now);
  const date = new Date(start + 9 * 3600000 - (now - start < 570 * 60000 ? 86400000 : 0)).toISOString().slice(0, 10);
  return date > weekOf(now) ? date : null; // 목요일 자정 집계는 정산 전 기록일 수 있다
}

export function guildScore(data: unknown, name: string, world: string, date: string) {
  const rows = (data as { ranking?: unknown } | null)?.ranking;
  if (!Array.isArray(rows)) throw new InvalidResponseError("ranking");
  const row = rows.find(r => r?.guild_name === name && r.world_name === world);
  if (!row) return null;
  if (typeof row.date !== "string" || row.date.slice(0, 10) !== date ||
      !Number.isSafeInteger(row.guild_point) || row.guild_point < 0) throw new InvalidResponseError("score");
  return { score: row.guild_point as number, rank: Number.isSafeInteger(row.ranking) && row.ranking > 0 ? row.ranking as number : null };
}

const PAGE_SIZE = 200;

/** 랭킹 원문에서 기준일과 월드만 검증하고 행 수만 남긴다. */
export function rankingPageSize(data: unknown, world: string, date: string, page: number) {
  const rows = (data as { ranking?: unknown } | null)?.ranking;
  if (!Array.isArray(rows) || rows.length > PAGE_SIZE || (page === 1 && !rows.length) ||
      rows.some(row => row?.world_name !== world || typeof row.date !== "string" || row.date.slice(0, 10) !== date ||
        !Number.isSafeInteger(row.ranking) || row.ranking <= 0)) throw new InvalidResponseError("ranking page");
  return rows.length;
}

/** 전날 마지막 페이지는 탐색 시작점으로만 쓴다. 오늘의 행 수로만 전체 길드 수를 확정한다. */
export function rankingStep(sizes: ReadonlyMap<number, number>, hint = 1) {
  let full = 0;
  let empty: number | null = null;
  for (const [page, count] of sizes) {
    if (count === PAGE_SIZE) full = Math.max(full, page);
    else if (count === 0) empty = Math.min(empty ?? page, page);
    else return { total: (page - 1) * PAGE_SIZE + count, page: null };
  }
  if (empty === full + 1 && full) return { total: full * PAGE_SIZE, page: null };
  if (sizes.size >= 14 || (empty !== null && empty <= full + 1)) return { total: null, page: null };
  const page = sizes.size === 0 ? hint : empty === null ? full * 2 : Math.floor((full + empty) / 2);
  return { total: null, page };
}

export function rankingHint(sizes: ReadonlyMap<number, number>) {
  const { total } = rankingStep(sizes);
  return total ? Math.ceil(total / PAGE_SIZE) : 1;
}

export function flagReminder(now: number, date: string, flag: number | null) {
  const kst = new Date(now + 9 * 3600000);
  return kst.getUTCDay() === 3 && kst.getUTCHours() >= 10 && date === kst.toISOString().slice(0, 10)
    && flag !== null && flag >= 0 && flag < 10000;
}

const tiers = [
  [60000, 15, 25], [40000, 20, 23], [20000, 25, 21], [10000, 30, 19],
  [5000, 40, 17], [3000, 60, 15], [1500, 80, 13], [500, 100, 10],
] as const;

function waterSP(score: number, rank: number | null, percent: number) {
  if (score < 500) return 0;
  if (rank && rank <= 10) return rank <= 3 ? 42 - rank * 2 : rank <= 5 ? 34 : 32;
  if (percent <= 10) return percent <= 5 ? 29 : 27;
  return tiers.find(([minimum, top]) => score >= minimum || percent <= top)![2];
}

/** 미확인 항목은 합산에서 제외한다. 백분위가 없으면 점수와 순위로 알 수 있는 하한이다. */
export function noble(guild: GuildRanking, mission: number | null) {
  const { rank, rankedGuilds } = guild;
  const percentile = rank && rankedGuilds && rank > 0 && rank <= rankedGuilds ? rank * 100 / rankedGuilds : null;
  const flag = guild.flag === null ? null : Math.min(10, Math.floor(guild.flag / 1000));
  const remaining = guild.flag === null ? null : Math.max(0, 10000 - guild.flag);
  const culvert = guild.culvert === null ? null : waterSP(guild.culvert, guild.rank, percentile ?? 100);
  const weekly = mission === null ? null : Math.min(10, Math.floor(mission / 20));
  const total = flag === null && culvert === null && weekly === null ? null : (flag ?? 0) + (culvert ?? 0) + (weekly ?? 0);
  const finishes = remaining === null ? null : Math.ceil(remaining / 1000);
  const flagProgress = guild.flag === null ? null : Math.min(guild.flag, 10000);
  return { percentile, flag, flagProgress, remaining, finishes, culvert, weekly, total };
}
