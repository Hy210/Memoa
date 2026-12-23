import { countRankedGuilds, guildScore, rankingDate, rankingPageSize, type GuildRanking } from "@memoa/core";
import type { Bindings, Connection, Runtime } from "./env";
import { callNexon, NexonError } from "./nexon";
import { reserve, done } from "./refresh";
import { unseal } from "./vault";

export async function guildRanking(env: Bindings, runtime: Runtime, connection: Connection, id: string, flagOnly = false): Promise<GuildRanking | null> {
  const { DB: db } = env;
  const date = rankingDate(runtime.now());
  const hero = await db.prepare("SELECT world FROM heroes WHERE connection_id = ? AND id = ? AND tracked = 1 AND listed = 1")
    .bind(connection.id, id).first<{world: string}>();
  if (!hero || !date) throw new Error("unavailable");
  const { world } = hero;
  const key = connection.mock ?? (connection.credential && await unseal(env.KEY_SECRET, connection.id, connection.credential));
  if (!key) throw new Error("credential");
  const credential = key;

  async function load<T>(resource: string, path: (ocid: string) => string, parse: (data: unknown) => T, ttl = 900000): Promise<T> {
    const now = runtime.now();
    const cutoff = now - ttl;
    const slot = await reserve(db, connection.id, { kind: "hero", id }, now, resource, cutoff);
    if (!slot.ocid) throw new Error("hero");
    if (slot.at === null) {
      const cached = await db.prepare("SELECT data FROM cache WHERE connection_id = ? AND resource = ? AND fetched_at > ?")
        .bind(connection.id, resource, cutoff).first<string>("data");
      if (!cached) throw new Error("waiting");
      return JSON.parse(cached) as T;
    }
    if (slot.at > now) await runtime.sleep(slot.at - now);
    try {
      const data = parse(await callNexon(connection.mock ? runtime.mock : runtime.transport, credential, path(slot.ocid), runtime.now));
      await done(db, [connection.id, resource, slot.token], JSON.stringify(data), now).run();
      return data;
    } catch (error) {
      if (error instanceof NexonError && error.code === "rate_limited")
        await db.prepare("UPDATE connections SET blocked_until = max(blocked_until, ?) WHERE id = ?").bind(error.retryAt, connection.id).run();
      throw error;
    }
  }

  const name = await load("membership:" + id, ocid => "character/basic?ocid=" + encodeURIComponent(ocid), data => {
    const basic = data as { character_guild_name?: string | null; world_name?: string };
    if (basic.world_name !== world || (basic.character_guild_name !== null && typeof basic.character_guild_name !== "string"))
      throw new Error("membership");
    return basic.character_guild_name || null;
  });
  if (!name) return null;
  const score = (type: number) => {
    const params = new URLSearchParams({ date, world_name: world, guild_name: name, ranking_type: String(type) });
    return load("guild:" + params, () => "ranking/guild?" + params, data => guildScore(data, name, world, date));
  };
  async function population(day: string) {
    const prefix = `water:${day}:${encodeURIComponent(world)}:`;
    // 같은 연결의 다른 캐릭터도 그날 이미 확인한 페이지 수를 재사용한다.
    const cache = await db.prepare("SELECT resource, data FROM cache WHERE connection_id = ? AND resource GLOB ? AND data IS NOT NULL")
      .bind(connection.id, prefix + "*").all<{ resource: string; data: string }>();
    const sizes = new Map(cache.results.map(row => [row.resource, Number(row.data)]));
    return countRankedGuilds(async page => {
      const resource = prefix + page;
      const params = new URLSearchParams({ date: day, world_name: world, ranking_type: "2", page: String(page) });
      return sizes.get(resource) ?? load(resource, () => "ranking/guild?" + params,
        data => rankingPageSize(data, world, day, page), 86400000);
    });
  }

  const flag = await score(1);
  const water = flagOnly ? null : await score(2).catch(() => null);
  const count = water?.rank ? await population(date).catch(() => null) : null;
  const rankedGuilds = count && water?.rank && count >= water.rank ? count : null;
  return { name, world, date, rankedGuilds, flag: flag?.score ?? null, culvert: water?.score ?? null, rank: water?.rank ?? null };
}
