import { attackLines, customIn, items } from "./equipment";
import { LEGEND_LINES } from "./grades";
import type { Goal, Plan } from "./potential";
import terms from "./vocabulary.json";

export type Relation = "비교" | "대안" | "동시" | "변경";
export type Reply =
  | { kind: "plans"; plans: Plan[] }
  /** final이면 규칙이 지원 범위 밖이라고 확정한 답이라 AI에 다시 묻지 않는다 */
  | { kind: "ask"; message: string; choices: string[]; final?: true }
  | { kind: "relation"; phrase: string; options: Relation[] };
const aliases = items
  .flatMap((item) => [item.name, ...item.aliases].map((word) => ({ item, word: word.replaceAll(" ", "") })))
  .sort((a, b) => b.word.length - a.word.length);
const vocabulary = Object.entries(terms).sort(([a], [b]) => b.length - a.length);
const ask = (message: string, choices: string[] = []): Reply => ({ kind: "ask", message, choices });
const examples = ["미트라 윗잠 공30%", "앜장 쌍크", "거공 드메", "에테뚝 쿨4초"];
export const unsupported: Extract<Reply, { kind: "ask" }> = {
  kind: "ask",
  message: "지금은 잠재능력 목표만 계산해요. 할인과 다른 큐브는 지원하지 않아요.",
  choices: examples,
  final: true,
};
const relationWords = /아니면|혹은|또는|이거나|이든|거나|vs|이랑|랑|하고|에서|대신|말고|아니고|아니라|이나|나|,|\/|\+/;
function parseGroup(text: string, prev?: Goal): Goal[] | null {
  const result: Goal[] = [];
  const exact = /정확히|딱/.test(text);
  const q = text.replace(/정확히|딱|이상|씩|만|에/g, "");
  if (!q) return null;
  const tokens = q.match(/(?:HP|[공마힘덱인럭크보드메올쿨방])?\d+(?:%|초|줄)?|[공마힘덱인럭크보드메올방]/g);
  if (!tokens || tokens.join("") !== q) return null;
  for (const token of tokens) {
    const stat = token.match(/^[^\d]+/)?.[0] ?? (tokens.length === 1 ? prev?.stat : undefined);
    if ((stat === "공보" || stat === "마보") && !token.endsWith("줄")) return null;
    if (!stat) return null;
    const digits = token.match(/\d+/)?.[0];
    const lines = !digits || token.endsWith("줄");
    if ((stat === "쿨" && (lines || token.endsWith("%"))) || (stat !== "쿨" && token.endsWith("초"))) return null;
    const value = digits ? Number(digits) : 1;
    if (!value || value > 999) return null;
    const existing = result.find((g) => g.stat === stat);
    if (existing) {
      if (!existing.lines || !lines) return null;
      existing.value += value;
    } else result.push({ stat, value, lines, exact });
  }
  if (tokens.length === 1 && !/\d/.test(q) && prev && !prev.lines && !prev.exact && /^[공마]$/.test(q))
    return [{ ...prev, stat: q }];
  if (tokens.length === 1 && !/\d/.test(q) && !/^[메드크]$/.test(q)) return null;
  return result;
}

const SIDES = /윗잠|에디셔널|에디|아랫잠|밑잠/g;
/** ‘윗잠 4초 에디 1초’를 윗잠 질문과 에디 질문으로 나눈다. 하나만 말했거나 고르는 말이면 null */
export function splitSides(question: string): [string, string] | null {
  const found = [...question.matchAll(SIDES)];
  if (found.length !== 2 || (found[0]![0] === "윗잠") === (found[1]![0] === "윗잠")) return null;
  const [first, second] = found as [RegExpExecArray, RegExpExecArray];
  const between = question.slice(first.index + first[0].length, second.index);
  // ‘에디 말고 윗잠’은 하나를 고른 것이고, ‘윗잠 에디’처럼 사이에 목표가 없으면 나눌 수 없다
  if (/말고|대신/.test(between) || !/\d|쌍|드메|보보/.test(between)) return null;
  const head = question.slice(0, first.index);
  const clean = between.replace(/[\s,+/]*(?:이랑|랑|하고|그리고|에)?[\s,+/]*$/, "");
  return [`${head}${first[0]} ${clean}`, `${head}${question.slice(second.index)}`];
}

/** 잠재능력에서 줄여 쓴 말을 규칙이 읽는 말로 바꾼다. ‘4초’만 적으면 쿨감이다. */
export function tidy(question: string): string {
  const text = question
    .replace(/^\s*(?:저거|그거|이거|그러면|그럼|아니)[\s,]+/, "")
    // ‘공30 500억’이 붙어 30500억이 되지 않게 한다
    .replace(/([공마보힘덱인럭올트스]\s*\d{2})\s+(?=\d)/g, "$1% ")
    .replace(LEGEND_LINES, "");
  return /쿨/.test(text) ? text : text.replace(/(?<![\d.])([1-6])\s*초(?![가-힣]*(?:기|월|반))/g, " 쿨$1초");
}

/** 윗잠과 에디를 함께 물었으면 각각 읽어 합친다. 하나라도 못 읽으면 그 이유를 돌려준다. */
export function interpretAll(raw: string, last?: Plan, relation?: Relation): Reply {
  const sides = splitSides(raw);
  if (!sides) return interpret(raw, last, relation);
  const replies = sides.map((side) => interpret(side, last));
  const failed = replies.find((reply) => reply.kind !== "plans");
  return failed ?? { kind: "plans", plans: replies.flatMap((reply) => (reply.kind === "plans" ? reply.plans : [])) };
}

export function interpret(raw: string, last?: Plan, relation?: Relation): Reply {
  let q = raw
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s/g, "")
    .replace(/[?!？。]/g, "");
  if (!q || q.length > 160) return ask("160자 안으로 장비와 목표를 적어 주세요.", examples);
  if (/유니크|레어|에픽|등업|미라클|할인|큐브|스타포스|프라임|천장|이탈|내본캐|내장비/.test(q)) return unsupported;
  q = q
    .replace(/에디말고윗잠|에디대신윗잠/g, "윗잠")
    .replace(/윗잠말고에디|윗잠대신에디/g, "에디")
    .replace(/(?<!\d)천억/g, "1천억")
    .replace(/가격얼마나벌어져/g, "뭐가더싸")
    .replace(/(\d+)(?:퍼|%)?쓰(?:고있)?는데/g, "$1에서")
    .replace(/(\d+)억말고(\d+)억/g, "$2억")
    .replace(/(\d+)(?:퍼|%)?가아니라/g, "$1아니라")
    .replace(/(공|마)말고(마|공)력?으로/g, "$2")

    .replace(/예산만/g, "예산");
  const found = aliases.find(({ word }) => q.includes(word));
  const custom = found ? null : customIn(q);
  const item = found?.item ?? custom?.item ?? last?.item;
  const word = found?.word ?? custom?.word;
  if (word) q = q.replace(word, "");
  if (!item || /보조|모자|장갑|엠블|무기|반지/.test(q)) {
    const parts = /보조/.test(q)
      ? ["100제보조무기"]
      : /모자|쿨/.test(q)
        ? ["에테뚝", "아케인모자", "카루타뚝"]
        : /장갑|크/.test(q)
          ? ["앜장", "에테장갑", "앱솔장갑"]
          : /반지|드메/.test(q)
            ? ["거공", "가엔링"]
            : ["미트라", "제네시스", "100제보조무기"];
    const rest = q.replace(/보조무기|보조|모자|장갑|엠블렘|엠블|무기|반지/, "");
    return ask(
      "장비에 따라 비용과 옵션이 달라요. 어느 장비인가요?",
      parts.map((x) => x + " " + rest),
    );
  }
  q = q.replace(/(\d),(?=\d{3}(?:억|만|조))/g, "$1");
  const clear = q === "예산초기화" || q === "예산없이";
  if (clear) q = "";
  const money = q.match(/(?:(\d+)조)?(?:(\d+)천)?(\d*)억|(\d+)조/);
  let budget = clear ? undefined : last?.budget;
  if (money) {
    if (!money.slice(1).some(Boolean)) return ask("예산을 억 단위로 입력해 주세요.");
    budget = (Number(money[1] || money[4] || 0) * 10000 + Number(money[2] || 0) * 1000 + Number(money[3] || 0)) * 1e8;
    if (!Number.isSafeInteger(budget) || budget < 1) return ask("예산을 다시 확인해 주세요.");
    q = q.replace(money[0], "");
  }
  // ‘보공 40%’의 보공은 보공 1줄과 공 40%가 아니다. ‘보보공’은 줄 조합이라 그대로 둔다
  q = q.replace(/쌍보공/g, "보2줄").replace(/(?<!보)보공(?:은|는|이|가|을|를|만|도)?(?=\d|[한두세]줄)/g, "보");
  for (const [word, to] of vocabulary) q = q.replaceAll(word, to);
  if (q.includes("에디") && q.includes("윗잠")) return ask("윗잠과 에디 중 하나를 골라 주세요.", ["윗잠", "에디"]);
  const side = q.includes("에디") || q.includes("윗잠");
  const additional = side ? q.includes("에디") : (last?.additional ?? false);
  const compare = /비교|차이|각각|vs/.test(q);
  const either = /초나|아니면|혹은|또는|먼저|아무거나|둘중하나|이거나/.test(q);
  const both = /동시에|같이|둘다/.test(q);
  const change = /인데|말고|아니고|대신|아니라|에서/.test(q);
  const previous = last?.goals.length === 1 && last.goals[0]?.length === 1 ? last.goals[0][0] : undefined;
  q = q
    .replace(
      /성공할확률|성공확률|달성확률|확률|평균|기댓값|기대값|재설정|레전드리|메소로|메소|얼마들까|얼마들어|얼마정도|얼마나|얼마야|얼마|비용|예산|기준|계산해줘|알려줘|가능해|가능|그럼|그대로|다시|아까|말한거야|목표는|좀|현재|지금|얼마임|임$|안에|이내|나올|뜨면|뜰|띄우려면|하려면|띄우고싶은데|뽑으려면|돌리면|깨져|들어|계산|될까|돼$|하려고|하면|가려면|올리면|올리려면|바꿔줘|바꾸면|해줘|해봐|줘|윗잠|에디|비교|차이|각각|아무거나|둘중하나|같이|동시에|둘다|먼저|멈출래|까지|한줄씩/g,
      "",
    )
    .replace(/크크잡/g, "크크")
    .replace(/(드메|드드|크크)띄울때/g, "$1")

    .replace(/아니(\d+)아니고/g, "$1아니고")
    .replace(/드메1줄씩/g, "드메")
    .replace(/(공|마|크|쿨|힘|럭|인|덱)(\d+)(%|초|줄)?일$/, "$1$2$3")
    .replace(/(\d+)에서(\d+)가면/, "$1에서$2")
    .replace(/인데/g, "에서")
    .replace(/으로|로|은$|는$|야$|이면$|면$|^의/g, "")
    .replace(/^에/, "")
    .replace(/(공|마)말고(마|공)(\d+)/, "$2$3");
  const plan = { item, additional, budget };
  // 무기·일반 보조에서 방무를 뺀 유효 줄은 보공과 한 종류의 공/마 %만 센다.
  if (attackLines(item, false) && !compare && !either && !change) {
    const target =
      q.match(/^(공|마|물리|마법사)?(?:방무(?:를)?(?:빼고|뺀|제외하고|제외한|제외|없이|없는)|노방무)(?:유효)?([123])줄$/) ??
      q.match(/^(공|마|물리|마법사)?(?:유효)?([123])줄(?:방무(?:를)?(?:빼고|제외하고|제외|없이)|노방무)$/) ??
      q.match(/^(공|마|물리|마법사)?유효([123])줄$/) ??
      // 옵션을 말하지 않은 ‘3줄’. 직전에 다른 옵션을 물었으면 그 옵션의 줄 수다
      (!previous || item !== last?.item || /^[공마]보$/.test(previous.stat) ? q.match(/^()([23])줄$/) : null);
    if (target) {
      const magic = (target[1] || undefined)?.startsWith("마") ?? (previous?.stat === "마" || previous?.stat === "마보");
      const goal = { stat: attackLines(item, magic)!, value: Number(target[2]), lines: true, exact: false };
      return { kind: "plans", plans: [{ ...plan, goals: [[goal]] }] };
    }
  }
  if (!q || /^(은|는|도|만|에)$/.test(q)) {
    if (last && (clear || money || side || word)) return { kind: "plans", plans: [{ ...plan, goals: last.goals }] };
    return ask("목표 옵션을 입력해 주세요.", examples);
  }
  const nuance =
    q.match(/(상관없음|상관없어|뭐가더싸|어떻게돼|면충분해|뭐가나아|둘중뭐가나아|든상관없어|든상관없음)$/)?.[0] ?? "";
  if (nuance) q = q.slice(0, -nuance.length);
  const parts = q.split(relationWords);
  const first = parseGroup(parts[0]!, previous);
  const second = parts[1] && parseGroup(parts[1], first?.[0] ?? previous);
  if (parts.length > 2 || !first || (parts.length === 2 && !second))
    return ask("조건을 정확히 읽지 못했어요. 장비와 목표 옵션을 짧게 적어 주세요.", examples);
  if (!second && (compare || either))
    return ask("비교하거나 대안으로 삼을 두 목표를 입력해 주세요.", [
      "미트라 공30이랑 공33 비교",
      "거공 쌍드 아니면 드메",
    ]);
  if (!second) return { kind: "plans", plans: [{ ...plan, goals: [first] }] };
  const mode =
    relation ?? (compare ? "비교" : either ? "대안" : both || q.includes("+") ? "동시" : change ? "변경" : undefined);
  if (!mode) {
    const join = q.match(relationWords)?.[0] ?? "";
    return {
      kind: "relation",
      phrase: "조건 A" + join + " 조건 B" + nuance,
      options: ["비교", "대안", "동시", "변경"],
    };
  }
  if (mode === "비교") return { kind: "plans", plans: [first, second].map((g) => ({ ...plan, goals: [g] })) };
  if (mode === "동시" && first.some((g) => second.some((h) => g.stat === h.stat)))
    return ask("같은 옵션은 목표 합계나 줄 수로 입력해 주세요.");
  return {
    kind: "plans",
    plans: [
      { ...plan, goals: mode === "변경" ? [second] : mode === "동시" ? [first.concat(second)] : [first, second] },
    ],
  };
}
