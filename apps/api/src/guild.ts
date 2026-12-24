import type { GuildPopulation } from "@memoa/contracts";
import {
  InvalidResponseError,
  rankingStep,
  rankingHint,
  guildScore,
  rankingDate,
  rankingPageSize,
  type GuildRanking,
} from "@memoa/core";
import { credentialOf, done, fetchNexon, refusal, reserve, type Call } from "./calls";
import type { Bindings, Connection, Runtime } from "./env";
import { NexonError } from "./nexon";

async function guildSource(env: Bindings, runtime: Runtime, connection: Connection, id: string) {
  const { DB: db } = env;
  const date = rankingDate(runtime.now());
  const hero = await db
    .prepare("SELECT world FROM heroes WHERE connection_id = ? AND id = ? AND tracked = 1 AND listed = 1")
    .bind(connection.id, id)
    .first<{ world: string }>();
  if (!hero || !date) throw new Error("unavailable");
  const { world } = hero;
  let key: string | null = null;

  /** 저장된 값이 없거나 만료됐을 때만 조회한다. 조회하지 못한 이유는 NexonError로 알린다. */
  async function load<T>(
    resource: string,
    path: (ocid: string) => string,
    parse: (data: unknown) => T,
    ttl = 900000,
  ): Promise<T> {
    const now = runtime.now();
    const call: Call = { resource, cutoff: now - ttl, hero: id };
    const cachedValue = () =>
      db
        .prepare("SELECT data FROM cache WHERE connection_id = ? AND resource = ? AND fetched_at > ?")
        .bind(connection.id, resource, call.cutoff)
        .first<string>("data");
    const fresh = await cachedValue();
    if (fresh !== null) return JSON.parse(fresh) as T;
    key ??= await credentialOf(connection, env.KEY_SECRET);
    if (!key) throw new NexonError("credential");
    const slot = await reserve(db, connection.id, call, now);
    if (!slot.ocid) throw new Error("hero");
    if (slot.at === null) {
      const refused = await refusal(db, connection.id, call, now);
      if (refused) throw new NexonError(refused.code, refused.retryAt);
      return JSON.parse((await cachedValue())!) as T;
    }
    const { node, at } = await fetchNexon(db, runtime, connection, key, path(slot.ocid), slot.at);
    const data = parse(node);
    await done(db, [connection.id, resource, slot.token], JSON.stringify(data), at).run();
    return data;
  }

  return { world, date, load };
}

export async function guildRanking(
  env: Bindings,
  runtime: Runtime,
  connection: Connection,
  id: string,
  flagOnly = false,
): Promise<GuildRanking | null> {
  const { world, date, load } = await guildSource(env, runtime, connection, id);
  const name = await load(
    "membership:" + id,
    (ocid) => "character/basic?ocid=" + encodeURIComponent(ocid),
    (data) => {
      const basic = data as { character_guild_name?: string | null; world_name?: string };
      if (
        basic.world_name !== world ||
        (basic.character_guild_name !== null && typeof basic.character_guild_name !== "string")
      )
        throw new InvalidResponseError("membership");
      return basic.character_guild_name || null;
    },
  );
  if (!name) return null;
  const score = (type: number) => {
    const params = new URLSearchParams({ date, world_name: world, guild_name: name, ranking_type: String(type) });
    return load(
      "guild:" + params,
      () => "ranking/guild?" + params,
      (data) => guildScore(data, name, world, date),
    );
  };
  const flag = await score(1);
  const water = flagOnly ? null : await score(2).catch(() => null);
  return {
    name,
    world,
    date,
    rankedGuilds: null,
    flag: flag?.score ?? null,
    culvert: water?.score ?? null,
    rank: water?.rank ?? null,
  };
}

/** 요청 한 번에 랭킹 페이지를 최대 하나만 읽는다. 다른 기기가 예약한 페이지는 다음 요청에서 확인한다. */
export async function guildPopulation(
  env: Bindings,
  runtime: Runtime,
  connection: Connection,
  id: string,
  day: string,
): Promise<GuildPopulation> {
  const { world, date, load } = await guildSource(env, runtime, connection, id);
  if (day !== date) throw new Error("date");
  const prefix = (day: string) => `water:${day}:${encodeURIComponent(world)}:`;
  const today = prefix(date);
  const previous = prefix(new Date(Date.parse(date) - 86400000).toISOString().slice(0, 10));
  const cache = await env.DB.prepare(
    `SELECT resource, data, retry_at FROM cache
    WHERE connection_id = ? AND (resource GLOB ? OR resource GLOB ?)`,
  )
    .bind(connection.id, today + "*", previous + "*")
    .all<{ resource: string; data: string | null; retry_at: number }>();
  const sizes = (key: string) =>
    new Map(
      cache.results
        .filter((r) => r.resource.startsWith(key) && r.data !== null)
        .map((r) => [Number(r.resource.slice(key.length)), Number(r.data)]),
    );
  const current = sizes(today);
  const step = rankingStep(current, rankingHint(sizes(previous)));
  if (!step.page) return { total: step.total, pending: false };
  const page = step.page;
  const resource = today + page;
  const slot = cache.results.find((row) => row.resource === resource);
  if (slot && slot.retry_at > runtime.now()) return { total: null, pending: true };
  const params = new URLSearchParams({ date, world_name: world, ranking_type: "2", page: String(page) });
  try {
    const count = await load(
      resource,
      () => "ranking/guild?" + params,
      (data) => rankingPageSize(data, world, date, page),
      86400000,
    );
    current.set(page, count);
  } catch (error) {
    if (error instanceof NexonError && error.code === "waiting") return { total: null, pending: true };
    throw error;
  }
  const next = rankingStep(current);
  return { total: next.total, pending: next.page !== null };
}
