import type { Hero } from "@memoa/core";

export interface HeroFilter {
  query: string;
  /** 빈 문자열은 전체 */
  world: string;
  job: string;
  onlyTracked: boolean;
}

export const NO_FILTER: HeroFilter = { query: "", world: "", job: "", onlyTracked: false };

/** 이름, 월드, 직업 조건을 모두 만족하는 캐릭터. 선택 상태는 바꾸지 않는다. */
export function filterHeroes(heroes: readonly Hero[], chosen: ReadonlySet<string>, filter: HeroFilter): Hero[] {
  const query = filter.query.trim().toLowerCase();
  return heroes.filter(
    (hero) =>
      hero.name.toLowerCase().includes(query) &&
      (!filter.world || hero.world === filter.world) &&
      (!filter.job || hero.job === filter.job) &&
      (!filter.onlyTracked || chosen.has(hero.id)),
  );
}

/** 대표 캐릭터. 관리 중인 캐릭터 가운데 레벨이 가장 높은 하나 */
export const leadHero = (heroes: readonly Hero[]): Hero | undefined =>
  heroes.reduce<Hero | undefined>((top, hero) => (top && top.level >= hero.level ? top : hero), undefined);

export const optionsOf = (heroes: readonly Hero[], key: "world" | "job"): string[] =>
  [...new Set(heroes.map((hero) => hero[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ko"));

/** 고른 캐릭터를 앞에 둔다. 화면을 연 시점의 순서라 토글해도 행이 움직이지 않는다. */
export const trackedFirst = (heroes: readonly Hero[], tracked: ReadonlySet<string>): Hero[] =>
  [...heroes].sort((a, b) => Number(tracked.has(b.id)) - Number(tracked.has(a.id)) || b.level - a.level);
