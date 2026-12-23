import { expect, test } from "vitest";
import { rankingStep, rankingHint, rankingPageSize, flagReminder, guildScore, noble, rankingDate } from "../src";

const guild = { name: "아침숲", world: "루나", date: "2026-12-23", flag: 9999, culvert: 60000, rank: 11, rankedGuilds: null };
test("플래그·미션 상한, 수로 최소 점수와 순위·비율·절대 점수 중 최선", () => {
  expect(noble(guild, 199)).toMatchObject({ flag: 9, remaining: 1, finishes: 1, weekly: 9, culvert: 25, total: 43 });
  expect(noble({ ...guild, flag: 11000, rank: 1 }, 250)).toMatchObject({ total: 60, flagProgress: 10000 });
  expect(noble(guild, null).flagProgress).toBe(9999);
  expect(noble({ ...guild, flag: 0 }, null).flagProgress).toBe(0);
  expect(noble({ ...guild, flag: null }, null).flagProgress).toBeNull();
  expect(noble({ ...guild, culvert: 499, rank: 1, rankedGuilds: 100 }, null).culvert).toBe(0);
  expect(noble({ ...guild, culvert: 500, rankedGuilds: 220 }, null).culvert).toBe(29);
  expect(noble({ ...guild, culvert: 500 }, null).culvert).toBe(10);
  expect(noble({ ...guild, flag: null, culvert: null }, null).total).toBeNull();
});

test("월드 상위 비율은 표시 전 원래 값으로 SP를 결정한다", () => {
  expect(noble({ ...guild, rank: 100, rankedGuilds: 2000 }, null)).toMatchObject({ percentile: 5, culvert: 29 });
  expect(noble({ ...guild, rank: 100, rankedGuilds: 1999 }, null).culvert).toBe(27);
  expect(noble({ ...guild, rank: 100, rankedGuilds: 99 }, null).percentile).toBeNull();
});

test("랭킹 마지막 페이지와 200의 배수, 반복되는 응답", async () => {
  for (const total of [1, 200, 201, 600, 2000, 2126]) {
    for (const hint of [1, 3, 11]) {
      const sizes = new Map<number, number>();
      for (let n = 0; n < 14; n++) {
        const { page } = rankingStep(sizes, hint);
        if (page === null) break;
        sizes.set(page, Math.max(0, Math.min(200, total - (page - 1) * 200)));
      }
      expect(rankingStep(sizes).total).toBe(total);
      expect(rankingHint(sizes)).toBe(Math.ceil(total / 200));
    }
  }
  expect(rankingStep(new Map(Array.from({length:14}, (_,i) => [i + 1,200])))).toEqual({total:null,page:null});
  const row = { date: guild.date, world_name: guild.world, ranking: 1 };
  expect(rankingPageSize({ ranking: [row, row] }, guild.world, guild.date, 1)).toBe(2);
  expect(() => rankingPageSize({ ranking: [row] }, "베라", guild.date, 1)).toThrow();
  expect(() => rankingPageSize({ ranking: [row] }, guild.world, "2026-12-22", 1)).toThrow();
});

test("한국 수요일 당일 랭킹만 알림, 목요일 정산 데이터 제외", () => {
  const now = Date.parse("2026-12-23T10:00:00+09:00");
  expect(rankingDate(now)).toBe(guild.date);
  expect(rankingDate(now - 3600000)).toBe("2026-12-22");
  expect(rankingDate(now + 86400000)).toBeNull();
  expect(flagReminder(now, guild.date, 9999)).toBe(true);
  expect(flagReminder(now, guild.date, 0)).toBe(true);
  expect(flagReminder(now, guild.date, 10000)).toBe(false);
  expect(flagReminder(now, guild.date, null)).toBe(false);
  expect(flagReminder(now, "2026-12-22", 0)).toBe(false);
  expect(flagReminder(now - 1, guild.date, 0)).toBe(false);
  expect(flagReminder(now + 86400000, "2026-12-24", 1)).toBe(false);
});

test("동명 길드와 오래된 점수는 제외", () => {
  const row = { guild_name: guild.name, world_name: guild.world, date: guild.date, ranking: 7, guild_point: 0 };
  const data = { ranking: [row] };
  expect(guildScore(data, guild.name, "베라", guild.date)).toBeNull();
  expect(guildScore(data, guild.name, guild.world, guild.date)).toEqual({ score: 0, rank: 7 });
  expect(() => guildScore(data, guild.name, guild.world, "2026-12-22")).toThrow();
});
