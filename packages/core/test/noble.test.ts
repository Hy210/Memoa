import { expect, test } from "vitest";
import { flagReminder, guildScore, noble, rankingDate } from "../src";

const guild = { name: "아침숲", world: "루나", date: "2026-12-23", flag: 9999, culvert: 60000, rank: 11 };
test("플래그·미션 상한, 수로 최소 점수와 순위·비율·절대 점수 중 최선", () => {
  expect(noble(guild, 199, null)).toMatchObject({ flag: 9, remaining: 1, finishes: 1, weekly: 9, culvert: 25, total: 43 });
  expect(noble({ ...guild, flag: 11000, rank: 1 }, 250, null)).toMatchObject({ total: 60, flagProgress: 10000 });
  expect(noble(guild, null, null).flagProgress).toBe(9999);
  expect(noble({ ...guild, flag: 0 }, null, null).flagProgress).toBe(0);
  expect(noble({ ...guild, flag: null }, null, null).flagProgress).toBeNull();
  expect(noble({ ...guild, culvert: 499, rank: 1 }, null, 1).culvert).toBe(0);
  expect(noble({ ...guild, culvert: 500 }, null, 5).culvert).toBe(29);
  expect(noble({ ...guild, culvert: 500 }, null, null).culvert).toBe(10);
  expect(noble({ ...guild, flag: null, culvert: null }, null, null).total).toBeNull();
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
