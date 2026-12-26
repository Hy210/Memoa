import catalog from "./data/crystals.json" with { type: "json" };
import { weekOf } from "./time";
import type { Hero, TaskItem, Weekly } from "./types";

const prices = new Map<string, number>(Object.entries(catalog.prices));

export const priceDate: string = catalog.date;

/** 난이도 포함 이름의 1인 기준 가격. 모르는 보스는 0이 아니라 null */
export function priceOf(name: string): number | null {
  return prices.get(name) ?? (name.includes("시즌 보스 힐데") ? 0 : null);
}

/** 공식 공지로 확정하지 못한 참고가인지 */
export const isReferencePrice = (name: string): boolean => catalog.reference.includes(name);

const PARTY_OF_THREE = ["림보", "발드릭스", "벨로나", "유피테르", "찬란한 흉성", "최초의 대적자"];

export function maxParty(name: string): number {
  const boss = name.slice(name.indexOf(" ") + 1);
  return boss === "스우" ? 2 : PARTY_OF_THREE.includes(boss) ? 3 : 6;
}

export interface Sale {
  name: string;
  /** 기록 당시의 1인 기준 가격 */
  price: number | null;
}

export interface CharacterWeek {
  fetchedAt: number;
  sales: Sale[];
  /** 완료 목록과 따로 둬서 보스가 응답에서 잠시 빠져도 설정한 인원이 남는다. */
  party: Record<string, number>;
}

/** 주차 → 캐릭터 ID → 기록 */
export type Ledger = Readonly<Record<string, Readonly<Record<string, CharacterWeek>>>>;

function put(ledger: Ledger, week: string, id: string, entry: CharacterWeek): Ledger {
  return { ...ledger, [week]: { ...ledger[week], [id]: entry } };
}

/** 새 주의 기본 인원. 그 캐릭터의 가장 최근 지난 기록에서 이어받고 과거 주차는 바꾸지 않는다. */
function inheritedParty(ledger: Ledger, week: string, id: string): Record<string, number> {
  const last = Object.keys(ledger).filter((key) => key < week && ledger[key]?.[id]).sort().at(-1);
  return { ...(last && ledger[last]?.[id]?.party) };
}

/** 이번 주 조회 결과로 해당 캐릭터의 기록을 교체한다. 지난 주차와 더 오래된 응답은 반영하지 않는다. */
export function recordSales(
  ledger: Ledger,
  id: string,
  weekly: Pick<Weekly, "fetchedAt"> & { bosses: readonly TaskItem[] },
  now: number,
  price: (name: string) => number | null = priceOf,
): Ledger {
  const week = weekOf(weekly.fetchedAt);
  const prior = ledger[week]?.[id];
  if (week !== weekOf(now) || (prior && prior.fetchedAt > weekly.fetchedAt)) return ledger;
  const names = new Set(weekly.bosses.filter((boss) => boss.done === true).map((boss) => boss.name));
  return put(ledger, week, id, {
    fetchedAt: weekly.fetchedAt,
    sales: [...names].map((name) => ({ name, price: price(name) })),
    party: prior?.party ?? inheritedParty(ledger, week, id),
  });
}

export function setParty(ledger: Ledger, week: string, id: string, name: string, size: number): Ledger {
  const entry = ledger[week]?.[id];
  if (!entry) return ledger;
  if (!Number.isInteger(size) || size < 1 || size > maxParty(name))
    throw new RangeError(`${name} 파티 인원은 1~${maxParty(name)}명입니다`);
  return put(ledger, week, id, { ...entry, party: { ...entry.party, [name]: size } });
}

export interface Revenue {
  total: number;
  /** 가격을 몰라 합계에서 뺀 보스 수 */
  unknown: number;
  /** 합계에 포함된 참고가 보스 수 */
  reference: number;
  /** 판매 한도를 넘어 합계에서 뺀 보스 수 */
  over: number;
}

export interface SaleLine extends Sale {
  boss: string;
  difficulty: string;
  party: number;
  maxParty: number;
  reference: boolean;
  /** 파티 인원으로 나눈 금액. 가격을 모르면 null */
  share: number | null;
  /** 판매 한도를 넘어 합계에서 뺐는지 */
  over: boolean;
}

/** 저장한 "하드 루시드"를 난이도와 보스로 나눈다. */
export function splitName(name: string): { boss: string; difficulty: string } {
  const space = name.indexOf(" ");
  return { boss: name.slice(space + 1), difficulty: name.slice(0, Math.max(space, 0)) };
}

/** 한 캐릭터가 그 주에 완료한 보스별 내역 */
export function salesOf(ledger: Ledger, week: string, id: string): SaleLine[] {
  const entry = ledger[week]?.[id];
  return (entry?.sales ?? []).map(({ name, price }) => {
    const party = entry?.party[name] ?? 1;
    return {
      name, price, party,
      ...splitName(name),
      maxParty: maxParty(name),
      reference: isReferencePrice(name),
      share: price === null ? null : Math.floor(price / party),
      over: false,
    };
  });
}

function sum(lines: readonly SaleLine[]): Revenue {
  const result: Revenue = { total: 0, unknown: 0, reference: 0, over: 0 };
  for (const { share, reference, over } of lines) {
    if (share === null) result.unknown++;
    else if (over) result.over++;
    else {
      result.total += share;
      if (reference) result.reference++;
    }
  }
  return result;
}

/** 판매 한도를 적용하기 전 한 캐릭터의 합계. 기록이 없으면 0이 아니라 null */
export const revenueOf = (ledger: Ledger, week: string, id: string): Revenue | null =>
  ledger[week]?.[id] ? sum(salesOf(ledger, week, id)) : null;

/** 메이플ID당 일주일에 팔 수 있는 결정 수. 2026-11-19부터 월드 단위에서 바뀌었다. https://maplestory.nexon.com/news/update/816 */
export const SALE_LIMIT = 90;
const LIMIT_SINCE = "2026-11-19";

/** 챌린저스와 스페셜 월드는 일반 월드와 따로 센다. */
const worldGroup = (world: string) => ["챌린저스", "스페셜"].find((name) => world.startsWith(name)) ?? "일반";

export interface SaleQuota {
  account: number;
  group: string;
  /** 판매할 수 있는 결정 수. 한도를 넘을 수 있다 */
  count: number;
}

export interface Settlement {
  /** 기록이 있는 캐릭터만 들어 있다 */
  heroes: Readonly<Record<string, { lines: SaleLine[]; revenue: Revenue }>>;
  total: Revenue & { recorded: number };
  quotas: SaleQuota[];
}

/** 여러 캐릭터의 한 주 수익. 한도를 넘으면 분배 후 금액이 큰 결정부터 센다. 가격을 모르거나 0원인 결정은 한도에 넣지 않는다. */
export function settle(ledger: Ledger, week: string, heroes: readonly Hero[]): Settlement {
  const recorded = heroes.filter((hero) => ledger[week]?.[hero.id]).map((hero) => ({ hero, lines: salesOf(ledger, week, hero.id) }));
  const pools = new Map<string, SaleQuota & { lines: SaleLine[] }>();
  if (week >= LIMIT_SINCE) {
    for (const { hero, lines } of recorded) {
      const priced = lines.filter((line) => line.share);
      if (priced.length === 0) continue;
      const group = worldGroup(hero.world);
      const key = `${hero.account}:${group}`;
      const pool = pools.get(key) ?? { account: hero.account, group, count: 0, lines: [] };
      pool.lines.push(...priced);
      pools.set(key, pool);
    }
  }
  const quotas = [...pools.values()].map(({ account, group, lines }) => {
    for (const line of lines.toSorted((a, b) => b.share! - a.share!).slice(SALE_LIMIT)) line.over = true;
    return { account, group, count: lines.length };
  });
  return {
    heroes: Object.fromEntries(recorded.map(({ hero, lines }) => [hero.id, { lines, revenue: sum(lines) }])),
    total: { ...sum(recorded.flatMap(({ lines }) => lines)), recorded: recorded.length },
    quotas,
  };
}

export interface Remaining {
  /** 분배 후 금액이 큰 순. 가격을 모르면 뒤에 둔다 */
  lines: (SaleLine & { hero: Hero })[];
  /** 모두 잡았을 때 늘어나는 금액. 한도를 넘어 밀려나는 결정까지 반영한다 */
  gain: number;
}

/** 이번 주에 등록하고 아직 완료하지 않은 주간 보스의 예상 수익. id를 주면 그 캐릭터의 남은 보스만 더한다. */
export function remainingSales(
  ledger: Ledger,
  weeks: Readonly<Record<string, Weekly>>,
  heroes: readonly Hero[],
  now: number,
  id?: string,
): Remaining {
  const week = weekOf(now);
  const added = new Map<string, Set<string>>();
  let next = ledger;
  for (const hero of heroes) {
    const weekly = weeks[hero.id];
    if ((id && hero.id !== id) || !weekly || weekOf(weekly.fetchedAt) !== week) continue;
    const entry = ledger[week]?.[hero.id];
    const sold = new Set(entry?.sales.map((sale) => sale.name));
    const names = new Set(weekly.bosses.filter((boss) => boss.done !== true && !sold.has(boss.name)).map((boss) => boss.name));
    added.set(hero.id, names);
    next = put(next, week, hero.id, {
      fetchedAt: weekly.fetchedAt,
      sales: [...(entry?.sales ?? []), ...[...names].map((name) => ({ name, price: priceOf(name) }))],
      party: entry?.party ?? inheritedParty(ledger, week, hero.id),
    });
  }
  const after = settle(next, week, heroes);
  const lines = heroes.flatMap((hero) =>
    (after.heroes[hero.id]?.lines ?? []).filter((line) => added.get(hero.id)?.has(line.name) && line.share !== 0).map((line) => ({ ...line, hero })),
  );
  return {
    lines: lines.sort((a, b) => (b.share ?? -1) - (a.share ?? -1)),
    gain: after.total.total - settle(ledger, week, heroes).total.total,
  };
}

/** 기록이 있는 주차와 이번 주. 최신순 */
export function weeksOf(ledger: Ledger, now: number, archive: readonly string[] = []): string[] {
  const current = weekOf(now);
  return [...new Set([current, ...Object.keys(ledger), ...archive])].filter((week) => week <= current).sort().reverse();
}
