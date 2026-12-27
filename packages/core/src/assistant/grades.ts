import { findClues } from "./clues";
import { cubeOf, type CubeId } from "./cubes";
import { attackLines, customIn, level, type Equipment } from "./equipment";
import { phrase } from "./options";
import type { Plan } from "./potential";

export const grades = ["레어", "에픽", "유니크", "레전드리"] as const;
export type Grade = (typeof grades)[number];
export const rankOf = (grade: Grade) => grades.indexOf(grade);

/** 1회 재설정 비용(만 메소). 줄은 1~159, 160~199, 200~249, 250~300레벨, 칸은 레어부터 */
const prices = {
  main: [
    [400, 1600, 3400, 4000],
    [425, 1700, 3612.5, 4250],
    [450, 1800, 3825, 4500],
    [500, 2000, 4250, 5000],
  ],
  additional: [
    [975, 2730, 6630, 7800],
    [1037.5, 2905, 7055, 8300],
    [1100, 3080, 7480, 8800],
    [1225, 3430, 8330, 9800],
  ],
};
export function resetPrice(item: Equipment, additional: boolean, grade: Grade): number {
  const l = level(item);
  return prices[additional ? "additional" : "main"][l < 160 ? 0 : l < 200 ? 1 : l < 250 ? 2 : 3]![rankOf(grade)]! * 10000;
}

/** 다음 등급으로 오를 확률(%)과 보장 횟수. 보장이 없는 큐브는 limits가 없다 */
interface Rise {
  odds: number[];
  limits?: number[];
}
const rises: Record<"meso" | "mesoAddi" | "black" | "addi" | "gold" | "silver" | "bronze", Rise> = {
  meso: { odds: [15.0000001275, 3.5, 1.4], limits: [10, 42, 107] },
  black: { odds: [15.0000001275, 3.5, 1.4], limits: [10, 42, 107] },
  mesoAddi: { odds: [2.381, 0.9804, 0.7], limits: [62, 152, 214] },
  addi: { odds: [4.7619, 1.9608, 0.7], limits: [31, 76, 214] },
  gold: { odds: [7.9994, 1.6959, 0.1996] },
  silver: { odds: [4.7619, 1.1858] },
  bronze: { odds: [0.4] },
};

export interface RankStep {
  from: Grade;
  to: Grade;
  p: number;
  /** 연달아 실패한 횟수가 이만큼 쌓이면 다음은 반드시 오른다. 보장이 없으면 없다 */
  limit?: number;
  cost: number;
  /** 지금까지 쌓인 연속 실패. 시작 등급에만 있다 */
  stack?: number;
  /** 늦어도 이 횟수 안에 오른다. 보장이 없으면 없다 */
  most?: number;
  /** 평균 횟수 */
  tries: number;
}

const riseOf = (additional: boolean, cube?: CubeId) => rises[cubeOf(cube)?.table ?? (additional ? "mesoAddi" : "meso")];
/** 그 등급의 등급 상승 보장 횟수. 보장이 없거나 더 오를 수 없으면 없다 */
export const guarantee = (additional: boolean, grade: Grade, cube?: CubeId): number | undefined => riseOf(additional, cube).limits?.[rankOf(grade)];

/** 시작 등급에서 목표 등급까지의 등업 단계. 그 큐브로 오를 수 없으면 null */
export function rankSteps(item: Equipment, additional: boolean, start: Grade, end: Grade, cube?: CubeId, miracle = false, stack = 0): RankStep[] | null {
  const by = cubeOf(cube);
  const top = by?.grade ?? "레전드리";
  if (rankOf(start) >= rankOf(end) || rankOf(end) > rankOf(top as Grade)) return null;
  const { odds, limits } = riseOf(additional, cube);
  return grades.slice(rankOf(start), rankOf(end)).map((from, index) => {
    const at = rankOf(start) + index;
    const p = (odds[at]! / 100) * (miracle ? 2 : 1);
    const limit = limits?.[at];
    const piled = limit !== undefined && index === 0 && stack > 0 ? Math.min(stack, limit) : undefined;
    const most = limit === undefined ? undefined : limit + 1 - (piled ?? 0);
    return {
      from,
      to: grades[at + 1]!,
      p,
      limit,
      stack: piled,
      most,
      cost: by ? 1 : resetPrice(item, additional, from),
      tries: (most === undefined ? 1 : 1 - (1 - p) ** most) / p,
    };
  });
}

const names: Record<string, Grade> = { 레어: "레어", 에픽: "에픽", 유니크: "유니크", 유닉: "유니크", 레전드리: "레전드리", 레전더리: "레전드리", 레전: "레전드리" };
const low = "레어|에픽|유니크|유닉";
const legend = "레전드리|레전더리|레전";
const from = "\\s*(?:등급)?\\s*(?:에서는|에서|부터|인데|짜리|템인데|템|상태인데|상태)\\s*(?:시작하면|시작해서|시작)?";
const START = new RegExp(`(${low})${from}`);
const TOP = new RegExp(`(?:${legend})\\s*(?:등급)?\\s*(?:기준으로|기준|에서는|에서|부터|인데|상태인데|상태)`);
const go = "가는데|가는거|가는|가려면|가면|가고\\s*싶은데|올리는데|올리는|올리려면|올리면|만드는|만들려면|찍는|찍으려면|찍으면|띄우는|띄우려면|하는|하려면|하면|등업|승급";
const END = new RegExp(`(${low}|${legend})\\s*(?:등급)?\\s*(?:(?:까지|으로|로)\\s*(?:${go})?|${go}|가(?=\\s|$))`);
/** ‘레전 3줄’의 레전. 옵션은 늘 레전드리에서 계산하므로 뺀다 */
export const LEGEND_LINES = /레전(?:드리|더리)?\s*(?:등급)?\s*(?=유효|방무|노방무|(?:[123]|한|두|세)\s*줄|[공마보]{2,3}(?![가-힣]))/g;
const RISE = /(?:등급\s*업|등업|승급|등급\s*상승)\s*(?:비용|비|값)?\s*(?:도|까지|은|는|을|를)?\s*(?:포함된\s*거야|포함된\s*거|포함하면|포함해서|포함해줘|포함한|포함|합쳐서|합치면|더하면|더해서)?(?:(?:과|와|이랑|랑|하고)(?=[\s,]|$))?/;
const MIRACLE = /미라클\s*(?:타임)?\s*(?:때는|때|에는|에|이면|면|기준으로|기준|적용하면|적용)?/;

const tail = "(?:쌓였을\\s*때|쌓였으면|쌓였는데|쌓였어|쌓였고|쌓였|쌓인\\s*상태|쌓인|쌓임|쌓았는데|쌓았어|쌓아둠|쌓고|찼는데|찼어|있는데|있으면|있어|인데|이면|이야|임)?";
const unit = "\\s*(?:회|번|스택|스텍|개)?\\s*(?:정도|쯤)?\\s*";
// 앞에 한글이 붙으면 캐릭터 이름 같은 다른 말이다
const LEFT = /(?<![가-힣])(?:천장|보장|스택)\s*(?:까지|횟수)?\s*(?:이|은|는)?\s*(\d{1,3})\s*(?:회|번|스택|개)?\s*(?:정도|쯤)?\s*(?:밖에\s*안\s*)?남(?:았는데|았어|았으면|았을\s*때|았|은\s*상태|음)/;
const STACK = new RegExp(`(?<![가-힣])(?:천장|보장|스택)\\s*(?:횟수|스택)?\\s*(?:이|은|는|을|가)?\\s*(?:지금|현재)?\\s*(\\d{1,3})${unit}${tail}|(\\d{1,3})\\s*(?:스택|스텍)\\s*${tail}|(\\d{1,3})\\s*(?:회|번)?\\s*쌓(?:였을\\s*때|였으면|였는데|였어|였|인\\s*상태|인|임)`);

/** 지금 등급을 말했는가. 말했으면 착용 장비의 등급으로 채우지 않는다 */
export const saysGrade = (question: string): boolean => START.test(question) || TOP.test(question);
export const asksRise = (question: string): boolean => RISE.test(question) || END.test(question);

const FILLER =
  /잠재능력|윗잠재?|에디셔널|에디|아랫잠|밑잠|잠재|예산|평균|기댓값|기대값|기대치|비용|가격|메소|얼마|확률|성공|레전드리|레전더리|레전|등급|계산|기준|시작|알려|궁금|보여|필요|가능|대략|정도|이내|안에|이하|올리|올릴|띄우|띄울|찍을|찍는|찍으|하려|들까|들어|드나|드는|될까|되나|할까|해줘|해봐|하면|하는|뜰|돼|줘|돈|값|쯤|총|좀|때|지금|현재|오늘|내일|그럼|그러면|이면|인데|까지|에서|부터|으로|면|데|고|나|지|려|로|[은는이가을를의에도만요야임해]/g;
/** 등업 비용만 답할 질문에서 이해하지 못하고 남은 말. 없으면 빈 글자다 */
function leftover(text: string, item: Equipment): string {
  let q = text.toLowerCase().replace(/\s+/g, " ");
  const loose = (word: string) => new RegExp([...word.replace(/\s/g, "").toLowerCase()].map((c) => c.replace(/[^\p{L}\p{N}]/u, "\\$&")).join("\\s*"));
  for (const word of [item.name, ...item.aliases].sort((a, b) => b.length - a.length))
    if (loose(word).test(q)) {
      q = q.replace(loose(word), " ");
      break;
    }
  const custom = customIn(q.replace(/\s/g, ""));
  if (custom) q = q.replace(loose(custom.word), " ");
  q = q.replace(/(?:\d+(?:\.\d+)?\s*조)?\s*(?:\d*\s*천)?\s*(?:\d+(?:\.\d+)?)?\s*(?:억|조)/g, " ");
  // 낱말마다 아는 말을 빼고, 다 빠지지 않은 낱말은 그대로 보여 준다
  return q.split(/[\s,.?!~]+/).filter((word) => word.replace(FILLER, "")).join(" ");
}

export type GradeReading =
  /** 등급 말이 없다 */
  | { kind: "none" }
  | { kind: "plans"; plans: Plan[]; stack?: number }
  | { kind: "ask"; message: string; choices: string[] }
  /** 등급 말을 떼어 낸 나머지 질문. 조건은 이 질문에서 읽는다 */
  | { kind: "rest"; text: string; start?: Grade; miracle?: boolean; /** 쌓인 천장 횟수 */ stack?: number; /** 레전드리에서 시작한다고 말했다 */ reset?: boolean };

/** 이해하지 못한 말을 빼고 답하지 않고, 빼도 되는지 묻는다 */
const misread = (unknown: string, plan: Plan): GradeReading => ({
  kind: "ask",
  message: `‘${unknown}’ 부분을 이해하지 못했어요. 이 부분을 빼고 계산할까요?`,
  choices: [[plan.miracle && "미라클", phrase(plan), plan.budget && `${plan.budget / 1e8}억 안에`].filter(Boolean).join(" ")],
});

/**
 * 질문에서 등업에 관한 말을 떼어 낸다. AI에 보내기 전에 코드가 읽으므로 잠재능력 해석은 그대로 쓴다.
 * last는 직전 계산 조건, cube는 질문에 적은 큐브다.
 */
export function takeGrade(question: string, last?: Plan, cube?: CubeId): GradeReading {
  let text = question.normalize("NFKC").replace(LEGEND_LINES, "");
  const take = (pattern: RegExp) => {
    const found = text.match(pattern);
    if (found) text = text.replace(found[0], " ");
    return found;
  };
  const miracle = take(MIRACLE) ? true : undefined;
  const left = take(LEFT)?.[1];
  const piled = left === undefined ? take(STACK)?.slice(1).find(Boolean) : undefined;
  const counted = left ?? piled;
  const start = names[take(START)?.[1] ?? ""];
  const reset = !start && !!take(TOP);
  const end = names[take(END)?.[1] ?? ""];
  const rise = !!take(RISE);
  // 등급 말을 떼어 낸 자리에 남은 쉼표도 뺀다
  text = text.replace(/\s+,\s*|\s+/g, " ").replace(/^[\s,.]+|[\s,]+$/g, "").trim();
  if (!start && !reset && !end && !rise && counted === undefined && !(miracle && last?.start)) return { kind: "none" };

  const clues = findClues(text, last);
  const item = clues.items[0] ?? last?.item;
  const moved = clues.items.length > 0 && clues.items[0] !== last?.item;
  const begin = start ?? (reset || moved ? undefined : last?.start);
  if (start && end && rankOf(start) >= rankOf(end))
    return { kind: "ask", message: "시작 등급이 목표 등급보다 낮아야 해요.", choices: ["에픽에서 레전드리까지", "유니크에서 레전드리까지"] };
  if ((end || rise || counted !== undefined) && !begin && !reset) {
    const until = end ?? "레전드리";
    const lower = grades.slice(0, rankOf(until)).toReversed();
    const about = !text || (last && !clues.items.length && !clues.goals.length);
    return {
      kind: "ask",
      message:
        counted !== undefined
          ? "천장은 등급마다 따로 쌓여요. 지금 등급이 무엇인가요?"
          : about && last && !end
          ? "직전 답은 이미 레전드리 등급일 때 옵션만 띄우는 비용이에요. 등업 비용은 들어 있지 않아요. 지금 등급을 고르면 등업까지 더해 드릴게요."
          : "등업 비용은 지금 등급에 따라 달라요. 지금 등급이 무엇인가요?",
      choices: lower.length ? lower.map((grade) => `${about && last && !end ? `${grade}에서 시작` : `${grade}에서 ${clues.goals.length ? "" : `${until}까지`} ${text}`.replace(/\s+/g, " ").trim()}${counted === undefined ? "" : `, 천장 ${counted}${left === undefined ? "" : " 남음"}`}`) : [],
    };
  }
  if (reset && rise && item && !clues.goals.length) {
    const lines = attackLines(item, false);
    return { kind: "ask", message: "이미 레전드리라 더 올릴 등급이 없어요. 옵션 목표를 알려 주시면 비용을 계산해 드려요.", choices: lines ? [`${item.name} 유효 3줄`] : [] };
  }
  const side = clues.side ? clues.side === "에디" : !moved && (last?.additional ?? false);
  const limit = begin && guarantee(side, begin, cube ?? (moved ? undefined : last?.cube));
  // 남은 횟수로 말하면 쌓인 횟수로 바꾼다. 보장이 없는 큐브면 그대로 넘겨 계산에서 빠지게 한다.
  const stack = counted === undefined ? undefined : left === undefined || !limit ? Number(counted) : Math.max(0, limit - Number(counted));
  if (clues.goals.length) {
    if (end && end !== "레전드리")
      return { kind: "ask", message: "옵션 목표는 레전드리 등급에서만 계산해요. 등업만 계산하거나 레전드리까지 올려 주세요.", choices: [`${begin ?? "에픽"}에서 ${end}까지 ${item?.name ?? ""}`.trim(), `${begin ?? "에픽"}에서 ${text}`] };
    return { kind: "rest", text, start: begin, miracle, reset, stack };
  }
  // 목표를 새로 말하지 않고 등급만 바꾸면 직전 목표에 등업을 더한다.
  if (last && !moved && !end && (begin || reset) && (last.goals.length > 0 || begin)) {
    if (reset && !last.goals.length) return { kind: "rest", text, reset };
    const plan: Plan = { ...last, additional: side, budget: clues.dropBudget ? undefined : (clues.budget ?? last.budget), start: begin, miracle: miracle ?? last.miracle };
    const unknown = leftover(text, last.item);
    if (unknown) return misread(unknown, { ...plan, stack });
    return { kind: "plans", stack, plans: [plan] };
  }
  if (!begin) return { kind: "rest", text, miracle, reset };
  const until = end ?? "레전드리";
  if (!item)
    return {
      kind: "ask",
      message: "등업 비용은 장비 레벨에 따라 달라요. 어느 장비인가요?",
      choices: ["160제 모자", "200제 모자", "250제 모자"].map((name) => `${begin}에서 ${until}까지 ${name}${clues.side === "에디" ? " 에디" : ""}${counted === undefined ? "" : `, 천장 ${counted}${left === undefined ? "" : " 남음"}`}`),
    };
  // 읽지 못한 목표를 빼고 등업 비용만 답하지 않는다
  if (/\d\s*(?:줄|%|퍼|초)|(?:한|두|세)\s*줄|유효|쌍|[공마보]{2}/.test(text))
    return {
      kind: "ask",
      message: "등업과 함께 물은 옵션 목표를 읽지 못했어요. 옵션 이름과 수치를 함께 적어 주세요.",
      choices: [`${begin}에서 ${until}까지 ${item.name}${side ? " 에디" : ""}`],
    };
  const plan: Plan = { item, additional: side, goals: [], start: begin, end: until, budget: clues.budget, miracle };
  const unknown = leftover(text, item);
  if (unknown) return misread(unknown, { ...plan, stack });
  return { kind: "plans", stack, plans: [plan] };
}
