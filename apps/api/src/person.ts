import type { Person } from "@memoa/contracts";
import { parseGear, parsePower } from "@memoa/core";
import { lookups } from "./calls";
import type { Bindings, Connection, Runtime } from "./env";
import { basicOf, type Who } from "./look";
import { PATHS } from "./nexon";

/** 게임에서 장비를 바꾸고 다시 물어볼 수 있게 짧게 둔다 */
const TTL = 10 * 60_000;

export type Need = "power" | "gear" | "profile";

/** 내 캐릭터나 닉네임으로 찾은 캐릭터의 공개 정보. 필요한 것만 조회한다. ocid는 돌려주지 않는다. */
export async function findPerson(env: Bindings, runtime: Runtime, connection: Connection, who: Who, need: Need): Promise<Person> {
  const load = lookups(env, runtime, connection);
  const { key, ocid, profile } = await basicOf(load, who);
  const read = <T>(part: string, path: (ocid: string) => string, parse: (node: unknown) => T) =>
    load({ resource: `${key}:${part}`, hero: "id" in who ? who.id : null, path: (mine) => path(ocid ?? mine), parse, ttl: TTL });
  if (need === "power") return { profile, power: await read("stat", PATHS.stat, parsePower) };
  if (need === "gear") return { profile, gear: await read("equipment", PATHS.gear, parseGear) };
  return { profile };
}
