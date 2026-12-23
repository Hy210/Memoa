import catalog from "./data/crystals.json" with { type: "json" };
import { weekOf } from "./time";
import type { TaskItem, Weekly } from "./types";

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
    party: prior?.party ?? {},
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
}

export interface SaleLine extends Sale {
  boss: string;
  difficulty: string;
  party: number;
  maxParty: number;
  reference: boolean;
  /** 파티 인원으로 나눈 금액. 가격을 모르면 null */
  share: number | null;
}

/** 한 캐릭터가 그 주에 완료한 보스별 내역 */
export function salesOf(ledger: Ledger, week: string, id: string): SaleLine[] {
  const entry = ledger[week]?.[id];
  return (entry?.sales ?? []).map(({ name, price }) => {
    const space = name.indexOf(" ");
    const party = entry?.party[name] ?? 1;
    return {
      name, price, party,
      boss: name.slice(space + 1),
      difficulty: name.slice(0, Math.max(space, 0)),
      maxParty: maxParty(name),
      reference: isReferencePrice(name),
      share: price === null ? null : Math.floor(price / party),
    };
  });
}

/** 기록이 없으면 0이 아니라 null */
export function revenueOf(ledger: Ledger, week: string, id: string): Revenue | null {
  if (!ledger[week]?.[id]) return null;
  const result: Revenue = { total: 0, unknown: 0, reference: 0 };
  for (const { share, reference } of salesOf(ledger, week, id)) {
    if (share === null) {
      result.unknown++;
      continue;
    }
    result.total += share;
    if (reference) result.reference++;
  }
  return result;
}

/** 여러 캐릭터의 합계. recorded는 그 주 기록이 있는 캐릭터 수 */
export function revenueTotal(ledger: Ledger, week: string, ids: readonly string[]): Revenue & { recorded: number } {
  const result = { total: 0, unknown: 0, reference: 0, recorded: 0 };
  for (const id of ids) {
    const revenue = revenueOf(ledger, week, id);
    if (!revenue) continue;
    result.total += revenue.total;
    result.unknown += revenue.unknown;
    result.reference += revenue.reference;
    result.recorded++;
  }
  return result;
}

/** 기록이 있는 주차와 이번 주. 최신순 */
export function weeksOf(ledger: Ledger, now: number, archive: readonly string[] = []): string[] {
  const current = weekOf(now);
  return [...new Set([current, ...Object.keys(ledger), ...archive])].filter((week) => week <= current).sort().reverse();
}
