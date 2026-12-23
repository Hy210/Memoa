import { kstDayStart, weekOf } from "./time";

export interface GuildRanking {
  name: string;
  world: string;
  date: string;
  flag: number | null;
  culvert: number | null;
  rank: number | null;
}

export function rankingDate(now: number) {
  const start = kstDayStart(now);
  const date = new Date(start + 9 * 3600000 - (now - start < 570 * 60000 ? 86400000 : 0)).toISOString().slice(0, 10);
  return date > weekOf(now) ? date : null; // 목요일 자정 집계는 정산 전 기록일 수 있다
}

export function guildScore(data: unknown, name: string, world: string, date: string) {
  const rows = (data as { ranking?: unknown } | null)?.ranking;
  if (!Array.isArray(rows)) throw new Error("ranking");
  const row = rows.find(r => r?.guild_name === name && r.world_name === world);
  if (!row) return null;
  if (typeof row.date !== "string" || row.date.slice(0, 10) !== date ||
      !Number.isSafeInteger(row.guild_point) || row.guild_point < 0) throw new Error("score");
  return { score: row.guild_point as number, rank: Number.isSafeInteger(row.ranking) && row.ranking > 0 ? row.ranking as number : null };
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
export function noble(guild: GuildRanking, mission: number | null, percentile: number | null) {
  const flag = guild.flag === null ? null : Math.min(10, Math.floor(guild.flag / 1000));
  const remaining = guild.flag === null ? null : Math.max(0, 10000 - guild.flag);
  const culvert = guild.culvert === null ? null : waterSP(guild.culvert, guild.rank, percentile ?? 100);
  const weekly = mission === null ? null : Math.min(10, Math.floor(mission / 20));
  const total = flag === null && culvert === null && weekly === null ? null : (flag ?? 0) + (culvert ?? 0) + (weekly ?? 0);
  const finishes = remaining === null ? null : Math.ceil(remaining / 1000);
  const flagProgress = guild.flag === null ? null : Math.min(guild.flag, 10000);
  return { flag, flagProgress, remaining, finishes, culvert, weekly, total };
}
