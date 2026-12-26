import type { Person } from "@memoa/contracts";
import { isNickname, parseGear, parsePower, parseProfile, InvalidResponseError } from "@memoa/core";
import { lookups } from "./calls";
import type { Bindings, Connection, Runtime } from "./env";
import { PATHS } from "./nexon";

const MINUTE = 60_000;
/** 게임에서 장비를 바꾸고 다시 물어볼 수 있게 짧게 둔다 */
const TTL = 10 * MINUTE;
const DAY = 24 * 60 * MINUTE;

export type Need = "power" | "gear" | "profile";

function parseId(node: unknown): string {
  const ocid = (node as { ocid?: unknown } | null)?.ocid;
  if (typeof ocid !== "string" || !ocid) throw new InvalidResponseError("ocid가 없습니다");
  return ocid;
}

/** 내 캐릭터나 닉네임으로 찾은 캐릭터의 공개 정보. 필요한 것만 조회한다. ocid는 돌려주지 않는다. */
export async function findPerson(env: Bindings, runtime: Runtime, connection: Connection, who: { id: string } | { name: string }, need: Need): Promise<Person> {
  const load = lookups(env, runtime, connection);
  const hero = "id" in who ? who.id : null;
  if ("name" in who && !isNickname(who.name)) throw new InvalidResponseError("닉네임이 올바르지 않습니다");
  const key = "id" in who ? `mine:${who.id}` : `person:${who.name.toLowerCase()}`;
  const ocid = "name" in who ? await load({ resource: `${key}:id`, hero: null, path: () => PATHS.person(who.name), parse: parseId, ttl: DAY }) : "";
  const read = <T>(part: string, path: (ocid: string) => string, parse: (node: unknown) => T) =>
    load({ resource: `${key}:${part}`, hero, path: (mine) => path(hero ? mine : ocid), parse, ttl: TTL });
  const profile = await read("basic", PATHS.basic, parseProfile);
  if (need === "power") return { profile, power: await read("stat", PATHS.stat, parsePower) };
  if (need === "gear") return { profile, gear: await read("gear", PATHS.gear, parseGear) };
  return { profile };
}
