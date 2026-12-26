import { InvalidResponseError } from "./parse";

export interface Potential {
  grade: string;
  lines: string[];
}
/** 착용 중인 장비 하나 */
export interface GearItem {
  /** 모자, 반지1, 무기 */
  slot: string;
  /** 한벌옷, 케인처럼 더 자세한 종류 */
  kind: string;
  name: string;
  icon: string | null;
  level: number;
  star: number;
  /** 놀라운 장비강화 주문서를 쓴 장비 */
  scroll: boolean;
  potential: Potential | null;
  additional: Potential | null;
}
export interface Profile {
  name: string;
  world: string;
  job: string;
  level: number;
  guild: string | null;
}

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const word = (row: Row, key: string) => (typeof row[key] === "string" ? row[key].trim() : "");
const count = (value: unknown) => {
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 ? number : 0;
};

function potential(row: Row, prefix: string): Potential | null {
  const grade = word(row, prefix + "potential_option_grade");
  const lines = [1, 2, 3].map((index) => word(row, `${prefix}potential_option_${index}`)).filter(Boolean);
  return grade && lines.length ? { grade, lines } : null;
}

/** 넥슨 주소의 그림만 쓴다. */
const picture = (url: string) => (url.startsWith("https://open.api.nexon.com/static/") ? url : null);

export function parseGear(node: unknown): GearItem[] {
  const list = isRow(node) ? node["item_equipment"] : undefined;
  if (!Array.isArray(list)) throw new InvalidResponseError("item_equipment 배열이 없습니다");
  return list.filter(isRow).map((row) => ({
    slot: word(row, "item_equipment_slot"),
    kind: word(row, "item_equipment_part"),
    name: word(row, "item_name"),
    icon: picture(word(row, "item_icon")),
    level: count(isRow(row["item_base_option"]) ? row["item_base_option"]["base_equipment_level"] : 0),
    star: count(row["starforce"]),
    scroll: word(row, "starforce_scroll_flag") === "사용",
    potential: potential(row, ""),
    additional: potential(row, "additional_"),
  }));
}

export function parseProfile(node: unknown): Profile {
  if (!isRow(node) || !word(node, "character_name")) throw new InvalidResponseError("캐릭터 기본 정보가 없습니다");
  return {
    name: word(node, "character_name"),
    world: word(node, "world_name"),
    job: word(node, "character_class"),
    level: count(node["character_level"]),
    guild: word(node, "character_guild_name") || null,
  };
}

/** 전투력. 응답에 없으면 0이 아니라 null */
export function parsePower(node: unknown): number | null {
  const list = isRow(node) ? node["final_stat"] : undefined;
  if (!Array.isArray(list)) throw new InvalidResponseError("final_stat 배열이 없습니다");
  const found = list.filter(isRow).find((row) => word(row, "stat_name") === "전투력");
  const value = Number(found?.["stat_value"] ?? NaN);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/** 넥슨이 받는 캐릭터 이름 */
export const isNickname = (name: string): boolean => /^[가-힣A-Za-z0-9]{2,12}$/.test(name);
