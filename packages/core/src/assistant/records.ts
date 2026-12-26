import { remainingSales, settle, type Ledger, type Remaining, type Revenue } from "../crystals";
import { accountEpic, pendingOf, progressOf, weekState, type Progress } from "../progress";
import { kstDayStart, weekOf } from "../time";
import type { Hero, TaskItem, Weekly } from "../types";

interface Scope {
  /** 없으면 추적 중인 캐릭터 전체 */
  hero?: string;
  week: "이번주" | "지난주";
  /** 질문에 나온 보스나 콘텐츠 이름 */
  find?: string;
}
export type TaskQuery = Scope & { tool: "숙제"; view: "남은것" | "캐릭터별" | "확인" };
export type RevenueQuery = Scope & { tool: "수익"; view: "합계" | "비교" | "캐릭터별" | "남은금액" };
export type RecordQuery = TaskQuery | RevenueQuery;

export interface Records {
  heroes: readonly Hero[];
  weeks: Readonly<Record<string, Weekly>>;
  ledger: Ledger;
  now: number;
}

const DAY = 86_400_000;
const squash = (text: string) => text.normalize("NFKC").replace(/\s/g, "").toLowerCase();

/** 이름에 그대로 들어 있으면 2, ‘검마’처럼 글자를 줄인 말이면 1 */
function closeness(name: string, word: string): number {
  if (name.includes(word)) return 2;
  if (word.length < 2 || name[0] !== word[0]) return 0;
  let at = 0;
  for (const char of name) if (char === word[at]) at++;
  return at === word.length ? 1 : 0;
}

/** 찾는 말에 가장 가까운 이름만 고른다. 없으면 빈 집합 */
function nearest(names: Iterable<string>, find: string): Set<string> {
  const full = squash(find);
  const short = full.replace(/^(이지|노멀|노말|하드|카오스|익스트림)(?=.)/, "");
  const all = [...new Set(names)];
  const best = (words: (name: string) => string[], word: string) => {
    const scored = all.map((name) => [name, Math.max(...words(name).map((x) => closeness(squash(x), word)))] as const);
    const top = Math.max(0, ...scored.map(([, score]) => score));
    return new Set(top ? scored.filter(([, score]) => score === top).map(([name]) => name) : []);
  };
  // 난이도를 말했으면 난이도까지 맞는 이름을 먼저 찾는다.
  const exact = best((name) => [name], full);
  if (exact.size) return exact;
  return best((name) => [name, name.slice(name.indexOf(" ") + 1)], short);
}

export interface TaskGroup {
  name: string;
  items: TaskItem[];
}
export interface TaskRow {
  hero: Hero;
  /** 주간 보스 */
  progress: Progress;
  groups: TaskGroup[];
}
export interface TaskAnswer {
  rows: TaskRow[];
  /** 넥슨 ID 공통이라 캐릭터와 따로 센다 */
  epic: TaskItem[];
  /** 남은 것이 없다고 확인한 캐릭터 */
  finished: Hero[];
  /** 등록한 주간 보스가 없는 캐릭터. 캐릭터별 보기에서만 센다 */
  empty: Hero[];
  /** 이번 주 접속 전 */
  away: Hero[];
  /** 이번 주에 조회한 기록이 없다 */
  outdated: Hero[];
  /** 가장 오래된 조회 시각 */
  asOf: number | null;
  /** 찾는 이름이 이번 주 기록에 없다 */
  unmatched: boolean;
}

const EPIC = "에픽 던전";
const month = (at: number) => new Date(kstDayStart(at) + DAY / 2).toISOString().slice(0, 7);

/** 이번 주 숙제. 조회하지 않았거나 접속 전인 캐릭터는 끝났다고 하지 않고 따로 알린다. */
export function answerTasks(query: TaskQuery, { heroes, weeks, now }: Records): TaskAnswer {
  const scope = heroes.filter((hero) => !query.hero || hero.id === query.hero);
  const answer: TaskAnswer = { rows: [], epic: [], finished: [], empty: [], away: [], outdated: [], asOf: null, unmatched: false };
  const current: { hero: Hero; weekly: Weekly; away: boolean; groups: TaskGroup[] }[] = [];
  for (const hero of scope) {
    const weekly = weeks[hero.id];
    const state = weekState(weekly, now);
    if (!weekly || state === "stale") {
      answer.outdated.push(hero);
      continue;
    }
    const away = state === "away";
    if (away) answer.away.push(hero);
    answer.asOf = Math.min(answer.asOf ?? Infinity, weekly.fetchedAt);
    current.push({
      hero,
      weekly,
      away,
      groups: [
        { name: "주간 보스", items: weekly.bosses },
        // 주차 중간에 달이 바뀌면 지난달 결과다.
        { name: "월간 보스", items: month(weekly.fetchedAt) === month(now) ? weekly.monthly : [] },
        { name: "길드", items: weekly.guild },
        { name: "주간 콘텐츠", items: weekly.quests },
      ],
    });
  }
  if (query.view === "캐릭터별") {
    for (const { hero, weekly, away } of current) {
      const progress = progressOf(weekly.bosses);
      if (away) continue;
      if (progress.total === 0) answer.empty.push(hero);
      else if (progress.complete) answer.finished.push(hero);
      else answer.rows.push({ hero, progress, groups: [] });
    }
    const left = ({ progress }: TaskRow) => progress.total - progress.cleared;
    answer.rows.sort((a, b) => left(b) - left(a));
    return answer;
  }

  const epic = accountEpic(heroes.flatMap((hero) => weeks[hero.id] ?? []), now);
  let wanted = (_group: string, _item: string) => true;
  if (query.find) {
    const groups = nearest(["주간 보스", "월간 보스", "길드", "주간 콘텐츠", EPIC], query.find);
    const items = nearest([...epic, ...current.flatMap((x) => x.groups.flatMap((group) => group.items))].map((item) => item.name), query.find);
    const byGroup = groups.size > 0 && !items.size;
    // ‘에픽 던전’처럼 항목 이름에도 있는 말은 묶음 전체로 읽는다.
    const named = [...groups].filter((name) => squash(name).includes(squash(query.find!)));
    wanted = (group, item) => (named.length ? named.includes(group) : byGroup ? groups.has(group) : items.has(item));
    answer.unmatched = !groups.size && !items.size;
    if (answer.unmatched) return answer;
  }
  const pick = (group: string, items: readonly TaskItem[]) =>
    (query.view === "확인" ? [...items] : pendingOf(items)).filter((item) => wanted(group, item.name));
  answer.epic = pick(EPIC, epic);
  for (const { hero, weekly, away, groups } of current) {
    const picked = groups.map(({ name, items }) => ({ name, items: pick(name, items) })).filter(({ items }) => items.length);
    if (picked.length) answer.rows.push({ hero, progress: progressOf(weekly.bosses), groups: picked });
    else if (!away && query.view === "남은것" && groups.some(({ name, items }) => items.some((item) => wanted(name, item.name))))
      answer.finished.push(hero);
  }
  return answer;
}

export interface RevenueAnswer {
  week: string;
  /** 기록이 없으면 0이 아니라 null */
  total: Revenue | null;
  /** 기록이 있는 캐릭터 수와 없는 캐릭터 수 */
  recorded: number;
  missing: number;
  asOf: number | null;
  before?: { week: string; total: Revenue | null; missing: number };
  /** 금액이 큰 순 */
  heroes: { hero: Hero; revenue: Revenue }[];
  remaining?: Remaining & Pick<TaskAnswer, "away" | "outdated">;
  /** 보스 하나의 금액은 따로 답하지 않는다 */
  ignored?: string;
}

const lastWeek = (now: number) => weekOf(now - 7 * DAY);
/** 답에 필요한 주차. 화면은 아직 받지 않은 주차를 먼저 읽는다. */
export const weeksFor = (query: RecordQuery, now: number): string[] =>
  query.tool === "숙제" ? [] : query.view === "비교" ? [weekOf(now), lastWeek(now)] : [query.view !== "남은금액" && query.week === "지난주" ? lastWeek(now) : weekOf(now)];

/** 보스 결정 수익. 한도는 언제나 추적 중인 캐릭터 전체로 계산한다. */
export function answerRevenue(query: RevenueQuery, { heroes, weeks, ledger, now }: Records): RevenueAnswer {
  const scope = heroes.filter((hero) => !query.hero || hero.id === query.hero);
  const read = (week: string) => {
    const settled = settle(ledger, week, heroes);
    const rows = scope.flatMap((hero) => {
      const revenue = settled.heroes[hero.id]?.revenue;
      return revenue ? [{ hero, revenue }] : [];
    });
    const total = rows.reduce<Revenue | null>(
      (sum, { revenue }) => ({
        total: (sum?.total ?? 0) + revenue.total,
        unknown: (sum?.unknown ?? 0) + revenue.unknown,
        reference: (sum?.reference ?? 0) + revenue.reference,
        over: (sum?.over ?? 0) + revenue.over,
      }),
      null,
    );
    return { week, total, missing: scope.length - rows.length, rows };
  };
  const [week, previous] = weeksFor(query, now) as [string, string?];
  const { total, missing, rows } = read(week);
  const times = scope.flatMap((hero) => ledger[week]?.[hero.id]?.fetchedAt ?? []);
  const answer: RevenueAnswer = {
    week,
    total,
    recorded: rows.length,
    missing,
    asOf: times.length ? Math.min(...times) : null,
    heroes: rows.sort((a, b) => b.revenue.total - a.revenue.total),
  };
  if (previous) {
    const before = read(previous);
    answer.before = { week: previous, total: before.total, missing: before.missing };
  }
  if (query.view === "남은금액") {
    const { away, outdated, asOf } = answerTasks({ tool: "숙제", view: "캐릭터별", week: "이번주", hero: query.hero }, { heroes, weeks, ledger, now });
    answer.remaining = { ...remainingSales(ledger, weeks, heroes, now, query.hero), away, outdated };
    answer.asOf = asOf;
  }
  if (query.find && !/^(주간)?(보스|결정|결정석|보스결정)$/.test(squash(query.find))) answer.ignored = query.find;
  return answer;
}
