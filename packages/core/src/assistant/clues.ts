import { attackLines, customIn, items, type Equipment } from "./equipment";
import type { Goal, Plan } from "./potential";

type Clue = Goal & { at: number };
export interface Clues {
  /** 공백을 뺀 질문 */
  text: string;
  items: Equipment[];
  goals: Clue[];
  side?: "윗잠" | "에디";
  budget?: number;
  dropBudget: boolean;
  /** 잠재 재설정 계산으로 답할 수 없는 말이 있다 */
  outside: boolean;
  compare: boolean;
  either: boolean;
  both: boolean;
  /** 두 목표를 이었지만 어떤 관계인지 말하지 않았다 */
  unclear: boolean;
  exact: boolean;
}
export const unitOf = (g: Goal) => (g.lines ? "줄" : g.stat === "쿨" ? "초" : "%");
export const single = (plan?: Plan) =>
  plan?.goals.length === 1 && plan.goals[0]!.length === 1 ? plan.goals[0]![0] : undefined;

const aliases = items
  .flatMap((item) => [item.name, ...item.aliases].map((w) => ({ item, word: w.replace(/\s/g, "").toLowerCase() })))
  .sort((a, b) => b.word.length - a.word.length);
const digits: Record<string, number> = { 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9 };
const synonyms: [RegExp, string][] = [
  [/글러브/g, "장갑"],
  [/모자|뚝배기|투구/g, "뚝"],
  [/귀걸이|귀고리/g, "이어링"],
  [/크리티컬데미지|크리데미지|크리뎀|크뎀/g, "크"],
  [/아이템드[롭랍]률?|아이템획득확률|아획|드[롭랍]률?/g, "드"],
  [/메소획득량?|메획/g, "메"],
  [/보스데미지|보스뎀|보뎀/g, "보"],
  [/방어율무시|방무/g, "방"],
  [/공격력|물공/g, "공"],
  [/마력|마공/g, "마"],
  [/재사용대기시간(감소)?|쿨타임(감소)?|쿨감|쿨뚝/g, "쿨"],
  [/올스탯|올스텟/g, "올"],
  [/str/g, "힘"],
  [/덱스|dex|민첩/g, "덱"],
  [/인트|int|지력/g, "인"],
  [/luk/g, "럭"],
  [/퍼센트|프로|퍼/g, "%"],
  [/한줄/g, "1줄"],
  [/두줄/g, "2줄"],
  [/세줄|석줄/g, "3줄"],
];
const outside =
  /스타포스|스포|\d+성|등업|유니크|에픽|레어|미라클|큐브|블큐|레큐|에디큐|주문서|주흔|놀긍|추옵|환불|경매|시세|팔리|팔아|팔려|파는|판매|사는|매물|환산|연속|\d+개|두개|세개|할인|교불|어디서/;
/** 뒤에 오면 앞의 값은 지금 가진 값이거나 버린 값이다. */
const dropped = /^(인데|에서|말고|빼고|은빼|은됐|아니고|아니라|쓰는데|쓰고있|있는데|이었는데|였는데|대신|보다)/;

/** 잠재능력 질문으로 볼 말이 있는가 */
export function hasClues(raw: string): boolean {
  const { items: found, goals, outside: other } = findClues(raw);
  return found.length > 0 || goals.length > 0 || other;
}

export function findClues(raw: string, last?: Plan): Clues {
  const text = raw.normalize("NFKC").toLowerCase().replace(/\s/g, "");
  let q = text;
  const found: Equipment[] = [];
  const takeItems = () => {
    for (const { item, word } of aliases)
      while (q.includes(word)) {
        if (!found.includes(item)) found.push(item);
        q = q.replace(word, "◆");
      }
  };
  takeItems();
  const custom = found.length ? null : customIn(q);
  if (custom) {
    found.push(custom.item);
    q = q.replace(custom.word, "◆");
  }
  // ‘얼마’의 마를 마력으로 읽지 않는다.
  q = q.replace(/얼마/g, "○");
  q = q.replace(
    /([이삼사오육칠팔구]?)십([일이삼사오육칠팔구]?)(?=%|퍼|프로|줄|초|성|억|조)|([이삼사오육칠팔구])십([일이삼사오육칠팔구]?)/g,
    (_m, a, b, c, d) => String((digits[a || c] ?? 1) * 10 + (digits[b || d] ?? 0)),
  );
  for (const [from, to] of synonyms) q = q.replace(from, to);
  takeItems();

  // ‘에디 말고 윗잠’은 뒤에 말한 쪽만 남긴다.
  q = q.replace(/(에디셔널|에디|에딧|밑잠|아랫잠|윗잠)(말고|대신)(?=에디|에딧|밑잠|아랫잠|윗잠)/g, "◇");
  const hasAdditional = /에디|에딧|밑잠|아랫잠/.test(q);
  const hasMain = /윗잠/.test(q);
  q = q.replace(/에디셔널|에디|에딧|밑잠재?|아랫잠재?|윗잠재?|잠재/g, "◇");

  const clues: Clues = {
    text,
    items: found,
    goals: [],
    side: hasAdditional === hasMain ? undefined : hasAdditional ? "에디" : "윗잠",
    dropBudget: /예산(은|을)?(빼|없이|초기화|상관|생각|신경|무시|말고)/.test(q),
    outside: outside.test(text),
    compare: /비교|차이|각각|vs|뭐가|어느게|어느쪽|어떤게|더싸|더비싸/.test(q),
    either: /아니면|아님|또는|혹은|이나|거나|든|먼저|아무거나|하나만|둘중|중하나/.test(q),
    both: /같이|까지|둘다|동시|추가|붙|\+|포함|에다/.test(q),
    unclear: false,
    exact: /딱|정확히/.test(q),
  };
  const money = q.match(/(\d+(?:\.\d+)?)조(?:(\d*)천)?(?:(\d+)억)?|(?:(\d*)천)?(\d+(?:\.\d+)?)?억/);
  if (money) {
    const [, trillion, thousand, rest, onlyThousand, only] = money;
    const amount = trillion
      ? Number(trillion) * 10000 + (thousand === undefined ? 0 : Number(thousand || 1) * 1000) + Number(rest ?? 0)
      : (onlyThousand === undefined ? 0 : Number(onlyThousand || 1) * 1000) + Number(only ?? 0);
    if (amount) {
      clues.budget = Math.round(amount * 1e8);
      q = q.replace(money[0], "□");
    }
  }

  const before = single(last);
  const used: [number, number][] = [];
  let stat = before?.stat ?? "";
  const each = (pattern: RegExp, read: (m: RegExpExecArray) => Goal[] | null) => {
    for (const m of q.matchAll(pattern)) {
      const from = m.index;
      const to = from + m[0].length;
      if (used.some(([a, b]) => from < b && to > a)) continue;
      const goals = read(m);
      if (!goals) continue;
      used.push([from, to]);
      if (!dropped.test(q.slice(to))) clues.goals.push(...goals.map((g) => ({ ...g, at: from })));
      else droppedAny = true;
    }
  };
  let droppedAny = false;
  const goal = (name: string, value: number, unit: string): Goal => ({
    stat: name,
    value,
    lines: unit === "줄",
    exact: clues.exact,
  });
  const lineOnly = /[크드메]/;
  const attack = found[0] ?? last?.item;
  /** 다른 장비를 말했으면 옵션 이름 없는 ‘3줄’을 직전 옵션으로 읽지 않는다 */
  const linked = attack === last?.item ? before : undefined;
  // 무기·보조·엠블렘의 ‘방무 없는 3줄’, ‘유효 3줄’은 보공과 공격력(마력)의 합계다. 앞에서 방무는 ‘방’으로 바뀌었다
  if (attack && attackLines(attack, false))
    each(
      /(공|마법사|마|물리)?(?:(?:방(?:를)?(?:빼고|뺀|제외하고|제외한|제외|없이|없는)|노방)(?:유효)?([123])줄|유효([123])줄(?:방(?:를)?(?:빼고|제외하고|제외|없이)|노방)?|(?<![가-힣])([123])줄(?:방(?:를)?(?:빼고|제외하고|제외|없이)|노방))/g,
      (m) => [goal(attackLines(attack, !!m[1]?.startsWith("마"))!, Number(m[2] ?? m[3] ?? m[4]), "줄")],
    );
  each(/쌍(보공|[크드메보공마])/g, (m) => [goal(m[1] === "보공" ? "보" : m[1]!, 2, "줄")]);
  each(/보공?(\d+)(줄)?%?/g, (m) => [goal("보", Number(m[1]), m[2] || Number(m[1]) <= 3 ? "줄" : "%")]);
  each(/(?<![가-힣])([보공마방]{3}|크크[힘덱인럭올크]?|드드[메드]?|메메[드메]?|드메|메드)/g, (m) => {
    const count = new Map<string, number>();
    for (const c of m[1]!) count.set(c, (count.get(c) ?? 0) + 1);
    return [...count].map(([name, n]) => goal(name, n, "줄"));
  });
  each(/([공마보방힘덱인럭올크드메쿨])(?:으로|로|은|는|이|가|을|를|도|만)?(\d+)(%|줄|초)?/g, (m) => {
    const name = m[1]!;
    const value = Number(m[2]);
    const unit = m[3] ?? (name === "쿨" ? "초" : lineOnly.test(name) || value <= 3 ? "줄" : "%");
    if ((unit === "초") !== (name === "쿨")) return null;
    stat = name;
    return [goal(name, value, unit)];
  });
  // ‘공30이랑 33’처럼 옵션을 줄인 숫자는 앞의 옵션을 잇는다.
  each(/(?<![\d.])(\d+)(%|초|줄)?(?![\d제렙레성억조천만개번])/g, (m) => {
    const value = Number(m[1]);
    if (!stat || lineOnly.test(stat) || m[2] === "줄") return null;
    if (stat === "쿨" ? value > 6 || m[2] === "%" : value < 9 || m[2] === "초") return null;
    return [goal(stat, value, stat === "쿨" ? "초" : "%")];
  });
  // 옵션을 말하지 않은 ‘3줄’도 같은 뜻이다
  if (attack && attackLines(attack, false) && !clues.goals.length && !droppedAny && (!linked || /^[공마]보$/.test(linked.stat)))
    each(/(?<!\d)([23])줄/g, (m) => [goal(linked?.stat ?? attackLines(attack, false)!, Number(m[1]), "줄")]);
  // ‘마력이면?’, ‘인트 말고 덱스면’은 직전 목표의 옵션만 바꾼다.
  if (before && !clues.goals.length && !droppedAny)
    for (const m of q.matchAll(
      /(?<![가-힣])(?:[공마힘덱인럭](?:말고|대신))?([공마힘덱인럭])(?=이면|으로|로|은|는|이|면|도|\?|$)/g,
    ))
      if (m[1] !== before.stat) clues.goals.push({ ...before, stat: m[1]!, at: m.index });
  clues.goals.sort((a, b) => a.at - b.at);
  const places = new Set(clues.goals.map((g) => g.at)).size;
  clues.unclear = places > 1 && !clues.compare && !clues.either && !clues.both && /랑|하고|와|과|,|\//.test(q);
  // 값을 버리기만 하고 새 목표가 없으면 직전 목표로 채우지 않도록 알린다.
  if (droppedAny && !clues.goals.length) clues.unclear = true;
  if (hasAdditional && hasMain) clues.unclear = true;
  return clues;
}
