import { InvalidResponseError } from "./parse";

export interface Potential {
  grade: string;
  lines: string[];
}
/** 옵션 하나의 합계와 출처. 단위는 name에 맞춰 percent로 구분한다 */
export interface GearStat {
  name: string;
  percent: boolean;
  total: number;
  base: number;
  /** 추가옵션 */
  added: number;
  /** 주문서 */
  scroll: number;
  star: number;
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
  stats: GearStat[];
  /** 주문서를 바른 횟수와 남은 횟수 */
  upgraded: number;
  upgradable: number;
  /** 가위 사용 가능 횟수. 가위를 쓸 수 없는 장비는 null */
  cuts: number | null;
  soul: { name: string; option: string } | null;
  /** 익셉셔널 강화 횟수 */
  exceptional: number;
  /** 특수 스킬 반지 레벨 */
  ring: number;
  /** 기간제 장비가 끝나는 시각 */
  expires: string | null;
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

/** 게임 툴팁에 나오는 순서. 뒤의 값은 %로 표시하는지다 */
const STATS: [key: string, name: string, percent: boolean][] = [
  ["str", "STR", false], ["dex", "DEX", false], ["int", "INT", false], ["luk", "LUK", false],
  ["max_hp", "최대 HP", false], ["max_mp", "최대 MP", false], ["max_hp_rate", "최대 HP", true], ["max_mp_rate", "최대 MP", true],
  ["attack_power", "공격력", false], ["magic_power", "마력", false], ["armor", "방어력", false], ["speed", "이동속도", false], ["jump", "점프력", false],
  ["boss_damage", "보스 몬스터 데미지", true], ["ignore_monster_armor", "몬스터 방어율 무시", true], ["damage", "데미지", true], ["all_stat", "올스탯", true],
];
const amount = (row: Row, group: string, key: string) => {
  const options = row[group];
  const value = isRow(options) ? Number(options[key] ?? 0) : 0;
  return Number.isFinite(value) ? value : 0;
};
const stats = (row: Row): GearStat[] =>
  STATS.map(([key, name, percent]) => ({
    name,
    percent,
    total: amount(row, "item_total_option", key),
    base: amount(row, "item_base_option", key),
    added: amount(row, "item_add_option", key),
    scroll: amount(row, "item_etc_option", key),
    star: amount(row, "item_starforce_option", key),
  })).filter(({ total }) => total !== 0);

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
    stats: stats(row),
    upgraded: count(row["scroll_upgrade"]),
    upgradable: count(row["scroll_upgradeable_count"]),
    // 가위와 관계없는 장비는 255로 온다
    cuts: row["cuttable_count"] == null || count(row["cuttable_count"]) >= 255 ? null : count(row["cuttable_count"]),
    soul: word(row, "soul_name") ? { name: word(row, "soul_name"), option: word(row, "soul_option") } : null,
    exceptional: isRow(row["item_exceptional_option"]) ? count(row["item_exceptional_option"]["exceptional_upgrade"]) : 0,
    ring: count(row["special_ring_level"]),
    expires: word(row, "date_expire") || null,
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
