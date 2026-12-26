import type { Hero } from "../types";
import type { RecordQuery } from "./records";

/** 질문을 어느 도구에 보낼지만 고르게 하는 지시문. 답의 숫자는 코드가 기록으로 계산한다. */
export const routerPrompt = `당신은 메이플스토리 비서 앱의 접수원이다. 질문에 답하지 말고, 어느 도구에 보낼지 골라 JSON 하나만 출력한다.
칸: {"도구","보기","캐릭터","주차","찾기"}
도구와 보기:
- 숙제: 주간 보스, 월간 보스, 길드 콘텐츠, 주간 퀘스트, 에픽 던전을 했는지. 보기는 "남은것"(무엇이 남았나), "캐릭터별"(누가 덜 했나, 누가 다 했나), "확인"(특정 보스나 콘텐츠를 했나)
- 수익: 보스 결정으로 번 메소. 보기는 "합계", "비교"(다른 주와), "캐릭터별"(누가 많이), "남은금액"(남은 보스를 잡으면 얼마, 비싼 남은 보스)
- 이벤트: 게임 이벤트 일정. 보기는 "마감"(곧 끝나는 것), "진행중", "예정"(앞으로 시작), "찾기"(특정 이벤트)
- 강화: 장비 잠재능력 옵션을 띄우는 비용이나 확률. 보기는 null
- 복합: 답하려면 위 도구가 둘 이상 필요함. 보기는 null
- 기타: 위 도구로 답할 수 없음. 스타포스, 장비 시세, 보스 공략, 직업 추천, 잡담. 보기는 null
캐릭터: 질문에 나온 "캐릭터1" 같은 이름. 없으면 null
주차: "이번주" 또는 "지난주". 말하지 않았으면 null
찾기: 질문에 나온 보스, 콘텐츠, 이벤트 이름. 없으면 null
직전 질문이 있고 새 질문이 짧게 이어지면 바뀐 칸만 고치고 나머지는 그대로 옮긴다. 주제가 바뀌면 직전은 무시한다.
예시
질문: 나 숙제 뭐뭐 남음
{"도구":"숙제","보기":"남은것","캐릭터":null,"주차":null,"찾기":null}
질문: 캐릭터2 카링 잡았던가
{"도구":"숙제","보기":"확인","캐릭터":"캐릭터2","주차":null,"찾기":"카링"}
질문: 저번주 결정 총 얼마 나왔지
{"도구":"수익","보기":"합계","캐릭터":null,"주차":"지난주","찾기":null}
질문: 다음에 열리는 이벤트 있나
{"도구":"이벤트","보기":"예정","캐릭터":null,"주차":null,"찾기":null}
질문: 트왈마 덱27 띄우려면 얼마 깨짐
{"도구":"강화","보기":null,"캐릭터":null,"주차":null,"찾기":null}`;

/** 직전 질문과 그때 고른 칸(JSON) */
export interface RouterLast {
  question: string;
  answer: string;
}
export const routerInput = (question: string, last: RouterLast | null) =>
  (last ? `직전 질문: ${last.question}\n직전 답: ${last.answer}\n` : "직전 질문: 없음\n") + "질문: " + question;

const VIEWS = {
  숙제: ["남은것", "캐릭터별", "확인"],
  수익: ["합계", "비교", "캐릭터별", "남은금액"],
} as const;

export type Route =
  | { tool: "숙제" | "수익"; query: RecordQuery; /** 내 캐릭터에서 찾지 못한 이름 */ missing?: string }
  | { tool: "이벤트" | "강화" | "복합" | "기타" };

/** 캐릭터 이름 대신 AI에 보내는 이름. 이어지는 질문에서도 같은 번호를 쓴다. */
const label = (heroes: readonly Hero[], id: string) => `캐릭터${heroes.findIndex((hero) => hero.id === id) + 1}`;
const literal = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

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

/** 이어지는 질문에서 AI에 알려 줄 직전 칸 */
export const writeRoute = (query: RecordQuery | null, heroes: readonly Hero[]): string =>
  JSON.stringify({
    도구: query?.tool ?? "강화",
    보기: query?.view ?? null,
    캐릭터: query?.hero ? label(heroes, query.hero) : null,
    주차: query?.tool === "수익" ? query.week : null,
    찾기: query?.find ?? null,
  });

/** AI가 고른 칸을 확인한다. 목록에 없는 도구나 보기는 받지 않는다. */
export function readRoute(answer: unknown, heroes: readonly Hero[]): Route | null {
  if (!answer || typeof answer !== "object") return null;
  const { 도구: tool, 보기: view, 캐릭터: name, 주차: week, 찾기: find } = answer as Record<string, unknown>;
  if (tool === "이벤트" || tool === "강화" || tool === "복합" || tool === "기타") return { tool };
  if (tool !== "숙제" && tool !== "수익") return null;
  if (!(VIEWS[tool] as readonly unknown[]).includes(view)) return null;
  const hero = typeof name === "string" ? heroes.find((_, index) => name.replace(/\s/g, "") === `캐릭터${index + 1}`) : undefined;
  const base = {
    week: week === "지난주" && view !== "비교" ? ("지난주" as const) : ("이번주" as const),
    ...(hero && { hero: hero.id }),
    ...(typeof find === "string" && find.trim() && { find: find.trim().slice(0, 30) }),
  };
  return {
    tool,
    query: { ...base, tool, view } as RecordQuery,
    ...(typeof name === "string" && name.trim() && !hero && { missing: name.trim().slice(0, 20) }),
  };
}
