import { isNickname } from "../gear";
import type { Hero } from "../types";
import type { EventQuery } from "./events";
import { meso } from "./reader";
import type { RecordQuery } from "./records";

const VIEWS = {
  숙제: ["남은것", "캐릭터별", "확인"],
  수익: ["합계", "비교", "캐릭터별", "남은금액"],
  이벤트: ["마감", "진행중", "예정", "찾기"],
  정보: ["전투력", "장비", "요약"],
  스타포스: ["비용", "복구"],
} as const;

export interface StarQuery {
  tool: "스타포스";
  view: "비용" | "복구";
  /** 내 캐릭터. 없으면 도우미에서 고른 캐릭터 */
  hero?: string;
  /** 다른 사람의 닉네임 */
  name?: string;
  /** 질문에 나온 장비 */
  item?: string;
  from?: number;
  to?: number;
  spare?: number;
  budget?: number;
}
export interface PersonQuery {
  tool: "정보";
  view: "전투력" | "장비" | "요약";
  hero?: string;
  name?: string;
  find?: string;
}
export type AssistantQuery = RecordQuery | EventQuery | StarQuery | PersonQuery;

export type Route =
  | { tool: AssistantQuery["tool"]; query: AssistantQuery; /** 내 캐릭터에서 찾지 못한 이름 */ missing?: string }
  | { tool: "함께"; query: StarQuery; missing?: string }
  | { tool: "강화" | "복합" | "기타" };

/** 캐릭터 이름 대신 AI에 보내는 이름. 이어지는 질문에서도 같은 번호를 쓴다. */
const label = (heroes: readonly Hero[], id: string) => `캐릭터${heroes.findIndex((hero) => hero.id === id) + 1}`;
const literal = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 질문에서 내 캐릭터 이름을 떼어 낸다. 그 캐릭터의 착용 장비로 계산하기 위해서다. */
export function takeHero(question: string, heroes: readonly Hero[], lead?: Hero): { text: string; hero?: Hero } {
  const names = [...heroes.map((hero) => [hero.name, hero] as const), ...(lead ? [["본캐", lead] as const] : [])]
    .filter(([name]) => name.length > 1)
    .sort(([a], [b]) => b.length - a.length);
  const text = question.normalize("NFKC");
  for (const [name, hero] of names) {
    const found = new RegExp(`(?<![가-힣a-z0-9])(?:내\\s*)?${literal(name)}(?:의|이|가|은|는)?(?![가-힣a-z0-9])`, "i");
    if (found.test(text)) return { text: text.replace(found, " ").replace(/\s+/g, " ").trim(), hero };
  }
  return { text: question };
}

/** 캐릭터 이름을 번호로 가린다. 한 명뿐인 직업과 ‘본캐’도 그 캐릭터로 읽는다. */
export function maskNames(question: string, heroes: readonly Hero[], lead?: Hero): string {
  const jobs = heroes.filter((hero) => hero.job && heroes.filter((other) => other.job === hero.job).length === 1);
  const words = [
    ...heroes.filter((hero) => hero.name.length > 1).map((hero) => [hero.name, hero.id] as const),
    ...jobs.map((hero) => [hero.job, hero.id] as const),
    ...(lead ? [["본캐", lead.id] as const] : []),
  ].sort(([a], [b]) => b.length - a.length);
  if (!words.length) return question;
  const ids = new Map(words.toReversed().map(([word, id]) => [word.toLowerCase(), id]));
  return question
    .normalize("NFKC")
    .replace(new RegExp(words.map(([word]) => literal(word)).join("|"), "gi"), (word) =>
      label(heroes, ids.get(word.toLowerCase())!),
    );
}

const won = (value: number | undefined) => (value === undefined ? null : value / 1e8 + "억");

/** 이어지는 질문에서 AI에 알려 줄 직전 칸 */
export function writeRoute(query: AssistantQuery | null, heroes: readonly Hero[]): string {
  const hero = query && "hero" in query && query.hero ? label(heroes, query.hero) : null;
  return JSON.stringify({
    도구: query?.tool ?? "강화",
    보기: query?.view ?? null,
    캐릭터: hero ?? (query && "name" in query ? (query.name ?? null) : null),
    주차: query?.tool === "수익" ? query.week : null,
    찾기: query && "find" in query ? (query.find ?? null) : null,
    ...(query?.tool === "스타포스" && {
      장비: query.item ?? null,
      시작: query.from ?? null,
      목표: query.to ?? null,
      노작: won(query.spare),
      예산: won(query.budget),
    }),
  });
}

const star = (value: unknown) => (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 30 ? value : undefined);
const short = (value: unknown, max: number) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined);

/** AI가 고른 칸을 확인한다. 목록에 없는 도구나 보기는 받지 않는다. */
export function readRoute(answer: unknown, heroes: readonly Hero[]): Route | null {
  if (!answer || typeof answer !== "object") return null;
  const row = answer as Record<string, unknown>;
  const { 도구: tool, 주차: week } = row;
  if (tool === "강화" || tool === "복합" || tool === "기타") return { tool };
  const both = tool === "함께";
  const view = both ? "비용" : row["보기"];
  const views = (VIEWS as Record<string, readonly unknown[]>)[both ? "스타포스" : String(tool)];
  if (!views?.includes(view)) return null;

  // ‘닉네임 모아’처럼 앞말까지 적을 때가 있다
  const said = short(row["캐릭터"], 20)?.replace(/^(?:닉네임|닉|유저|캐릭터)\s+(?=\S)/, "");
  const hero = said && heroes.find((_, index) => said.replace(/\s/g, "") === `캐릭터${index + 1}`);
  const find = short(row["찾기"], 30);
  if (tool === "이벤트") return { tool, query: { tool, view, ...(find && { find }) } as EventQuery };
  // 내 캐릭터가 아니면 닉네임으로 조회할 수 있는 도구에서만 이름을 넘긴다.
  const who = hero ? { hero: hero.id } : said && isNickname(said) && !/^캐릭터\d+$/.test(said) ? { name: said } : {};
  const missing = said && !hero && !("name" in who) ? { missing: said } : {};
  if (tool === "정보") {
    // 보여 달라는 장비를 장비 칸에 적을 때가 있다
    const item = find ?? (view === "장비" ? short(row["장비"], 30) : undefined);
    return { tool, query: { tool, view, ...who, ...(item && { find: item }) } as PersonQuery, ...missing };
  }
  if (tool === "스타포스" || both) {
    const values = {
      item: short(row["장비"], 30) ?? find,
      from: star(row["시작"]),
      to: star(row["목표"]),
      spare: meso(row["노작"]) ?? undefined,
      budget: meso(row["예산"]) ?? undefined,
    };
    const query = { tool: "스타포스", view, ...who, ...Object.fromEntries(Object.entries(values).filter(([, x]) => x !== undefined)) } as StarQuery;
    return both ? { tool: "함께", query, ...missing } : { tool: "스타포스", query, ...missing };
  }
  return {
    tool: tool as "숙제" | "수익",
    query: {
      week: week === "지난주" && view !== "비교" ? "지난주" : "이번주",
      ...(hero && { hero: hero.id }),
      ...(find && { find }),
      tool,
      view,
    } as RecordQuery,
    ...(said && !hero && { missing: said }),
  };
}

/** ‘모아야, 이번 주 뭐 남았어?’에서 부르는 말을 뺀다. ‘모아야 할 돈’처럼 모은다는 말은 그대로 둔다. */
export const withoutCall = (question: string): string =>
  question.replace(/^\s*(?:안녕[,!~\s]*)?모아(?:야|님|씨)?(?:[,!~]+\s*|\s+)(?!하|할|한|돼|되|될|됨|된|둔|놓|서\s)(?=\S)/, "");

const CALL = "모아";
/** ‘내 모자’, ‘나 전투력’처럼 내 캐릭터를 가리키는 말. ‘내일’, ‘나머지’는 아니다 */
const SELF = /(?:^|\s)(?:내가|내(?!일|년|려|용)|나(?!머지|중|온|올|가는)|제(?!네|일|로|논|발)|본캐)/;
/** 도우미가 아니라 이름이 ‘모아’인 유저를 찾는 말 */
const PLAYER = /(?:닉네임|닉|유저|캐릭터)(?:이|가|은|는)?\s*['"‘“]?모아|모아['"’”]?\s*(?:라는|이라는|란|닉네임|유저|캐릭터)/;

/**
 * AI가 고른 닉네임을 질문에서 확인한다. 질문에 적혀 있거나, 나를 가리키지 않는 이어진 질문에서 직전과 같은 이름일 때만 쓴다.
 * 근거가 없으면 이름을 빼서 내 캐릭터로 답하게 한다. before는 직전 답의 조건이다.
 */
export function checkName<T extends AssistantQuery>(query: T, question: string, before?: AssistantQuery | null): T {
  if (!("name" in query) || !query.name) return query;
  const { name, ...mine } = query;
  const text = question.normalize("NFKC");
  const said = text.replace(/\s/g, "").toLowerCase().includes(name.toLowerCase());
  const carried = !!before && "name" in before && before.name === name && !SELF.test(text);
  const trusted = name === CALL ? PLAYER.test(text) || (carried && !said) : said || carried;
  return trusted ? query : (mine as T);
}

/** 잠재능력 규칙이 읽을 수 있게 스타포스 부분을 뺀다. */
export const withoutStars = (question: string): string =>
  question.replace(/((이랑|랑|하고|에다가?|에|과|와|,|\+)\s*)?(\d+\s*(에서|부터)\s*)?\d+\s*성\s*(까지|이랑|하고|이면|으로|에다|에|도|을)?|스타포스|노작\s*(값)?\s*[\d.]+\s*(천)?\s*(억|조)/g, " ").replace(/\s+/g, " ").trim();
