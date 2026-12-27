import type { GearItem } from "../gear";
import { findClues } from "./clues";
import { customItem, items, level, partOf, parts, type Equipment } from "./equipment";
import { asksRise, grades, saysGrade } from "./grades";
import { starBlock } from "./starforce";

const squash = (text: string) => text.normalize("NFKC").replace(/\s/g, "").toLowerCase();
const series: [RegExp, string, number][] = [
  [/^(앱솔랩스|앱솔|앱)/, "앱솔랩스", 160],
  [/^(아케인셰이드|아케인|앜)/, "아케인셰이드", 200],
  [/^(에테르넬|에테)/, "에테르넬", 250],
  [/^(카루타|파프니르)/, "카루타", 150],
];
/** ‘앜신’, ‘에테모’처럼 부위를 한 글자로 줄인 말 */
const initials: Record<string, number> = { 모: 6, 뚝: 6, 상: 7, 하: 9, 신: 10, 장: 11, 망: 12, 견: 14, 어: 14, 무: 1 };
const words = parts.flatMap(({ id, words }) => words.map((word) => ({ id, word }))).sort((a, b) => b.word.length - a.word.length);
const partIn = (text: string) => words.find(({ word }) => text.includes(word))?.id;

/** 공식 확률표의 부위 번호. 잠재능력이나 스타포스와 관계없는 자리는 null */
export function gearPart({ slot, kind }: GearItem): number | null {
  if (slot === "무기") return 1;
  if (slot === "보조무기") return /포스실드|소울링/.test(kind) ? 4 : kind.includes("방패") ? 5 : 3;
  if (kind.includes("한벌옷")) return 8;
  const name = slot.replace(/\d+$/, "");
  return parts.find((part) => part.name === name)?.id ?? null;
}

/** 착용 장비를 계산기의 장비로 바꾼다. 목록에 없으면 부위와 레벨로 만든다. */
export function toEquipment(gear: GearItem): Equipment | null {
  const part = gearPart(gear);
  if (part === null) return null;
  const name = squash(gear.name);
  return (
    items.find((item) => squash(item.name) === name) ??
    items.find((item) => partOf(item) === part && level(item) === gear.level && name.startsWith(squash(item.name).slice(0, 4))) ??
    // ‘100제 보조무기’처럼 이름 대신 레벨로 적어 둔 장비
    items.find((item) => partOf(item) === part && level(item) === gear.level && /^\d+제 /.test(item.name)) ??
    customItem(part, gear.level)
  );
}

/** 스타포스를 계산할 수 없는 이유. 계산할 수 있으면 null */
export function gearBlock(gear: GearItem): string | null {
  const part = gearPart(gear);
  if (part === null || part === 2) return "스타포스를 강화할 수 없는 장비예요.";
  if (part === 3 && !/아스트라|블레이드/.test(gear.name)) return "이 보조무기는 스타포스를 강화할 수 없어요.";
  if (gear.scroll) return "놀라운 장비강화 주문서를 쓴 장비는 스타포스를 더 올릴 수 없어요.";
  return starBlock(gear.name);
}

/** 말한 장비를 목록에서 찾는다. 착용하지 않은 장비도 부위와 세트로 찾는다. */
export function namedEquipment(raw: string): Equipment | null {
  const text = squash(raw);
  const alias = items
    .flatMap((item) => [item.name, ...item.aliases].map((word) => ({ item, word: squash(word) })))
    .filter(({ word }) => text.includes(word))
    .sort((a, b) => b.word.length - a.word.length)[0];
  if (alias) return alias.item;
  const leveled = text.match(/(\d{3})(?:제|렙|레벨)/);
  const part = partIn(text);
  if (leveled && part) return customItem(part, Number(leveled[1]));
  for (const [pattern, name, lv] of series) {
    const rest = text.replace(pattern, "");
    if (rest === text) continue;
    const id = partIn(rest) ?? initials[rest[0] ?? ""];
    if (!id) continue;
    const item = items.find((x) => partOf(x) === id && level(x) === lv && x.name.startsWith(name)) ?? customItem(id, lv);
    return item && { ...item, name: item.name.startsWith(name) ? item.name : `${name} ${parts.find((x) => x.id === id)!.name}` };
  }
  return null;
}

/** 착용 장비 가운데 말한 것. 반지처럼 여러 개면 모두 돌려준다. */
export function wornItems(gear: readonly GearItem[], raw: string): GearItem[] {
  const text = squash(raw).replace(/^(지금|현재|내가|내)?(낀|끼고있는|착용중인|착용한|장착한|장착중인)?/, "");
  if (!text) return [];
  const named = namedEquipment(text);
  const same = named ? gear.filter((item) => toEquipment(item) === items.find((x) => x.name === named.name) || (gearPart(item) === partOf(named) && item.level === level(named))) : [];
  if (same.length) return same;
  const exact = gear.filter((item) => squash(item.name).includes(text));
  if (exact.length) return exact;
  const part = named ? undefined : partIn(text);
  return part ? gear.filter((item) => gearPart(item) === part) : [];
}

/** ‘지금 낀’, ‘내’. ‘내일’처럼 다른 말의 앞부분은 아니다 */
const WORN =
  /(?:(?:지금|현재)\s*)?(?:내가\s*|내\s*)?(?:끼고\s*있는|낀|착용\s*중인|착용한|장착\s*중인|장착한)\s*(?:장비\s*중에\s*)?|(?<![가-힣])내(?!일|년|려|용|가)\s*/;
/** 착용 장비를 가리키는 말이 있는가 */
export const mentionsWorn = (question: string): boolean => WORN.test(question);

/** 스타포스 질문에 적은 장비를 계산기의 장비로 바꾼다. @는 착용 자리, #는 끼지 않은 장비다. */
export function starEquipment(said: string, gear: readonly GearItem[]): Equipment | null {
  if (said.startsWith("@")) {
    const item = gear.find(({ slot }) => slot === said.slice(1));
    return item ? toEquipment(item) : null;
  }
  const [worn] = said.startsWith("#") ? [] : wornItems(gear, said);
  return (worn && toEquipment(worn)) ?? namedEquipment(said.replace(/^#/, ""));
}

/** 장비 이름 없이 말한 부위. 직전 답의 장비를 이을지 정하는 데 쓴다 */
export const saidPart = (question: string): number | undefined =>
  findClues(question).items.length ? undefined : words.find(({ word }) => question.includes(word))?.id;

export interface Filled {
  text: string;
  /** 질문의 빈칸을 채운 착용 장비 */
  worn?: GearItem;
}
/** 착용 장비의 지금 등급을 질문 앞에 적는다. 등급을 이미 말했거나 윗잠과 에디의 등급이 다르면 두지 않는다. */
function withGrade(text: string, worn: GearItem): string {
  if (saysGrade(text)) return text;
  const additional = /에디|아랫잠|밑잠/.test(text);
  const found = [...(additional ? [worn.additional] : []), ...(!additional || /윗잠/.test(text) ? [worn.potential] : [])].map((x) => x?.grade);
  const grade = grades.find((x) => found.every((y) => y === x));
  return grade && (grade !== "레전드리" || asksRise(text)) ? `${grade}에서 ${text}` : text;
}

/**
 * 장비가 빠진 잠재능력 질문을 채운다. ‘내’라고 하거나 부위만 말하면 착용 장비와 그 등급을, 아니면 직전 스타포스 답의 장비를 쓴다.
 * 착용한 것이 여러 개인 부위는 ‘내’라고 했을 때만 첫 번째를 쓴다. magic이면 ‘3줄’의 공격력을 마력으로 바꾼다.
 */
export function fillItem(question: string, gear: readonly GearItem[], before: Equipment | null, magic = false): Filled {
  const own = mentionsWorn(question);
  const rest = own ? question.replace(WORN, "") : question;
  const [named] = findClues(rest).items;
  const part = named ? undefined : words.find(({ word }) => rest.includes(word));
  const alike = gear.filter((x) => (named ? toEquipment(x)?.name === named.name : !!part && gearPart(x) === part.id));
  const same = part && before && part.id === partOf(before);
  const worn = own || (part && !same && alike.length === 1) ? alike[0] : undefined;
  const item = worn ? toEquipment(worn) : before && (!part || same) ? before : null;
  // 착용 장비를 찾지 못했으면 말한 그대로 둔다
  if (!named && !item) return { text: question };
  const name = item?.name.replace(/\s/g, "");
  let text = named || !name ? rest : part ? rest.replace(part.word, name) : `${name} ${rest}`;
  if (magic && findClues(text).goals.some(({ stat, lines }) => lines && (stat === "공보" || (stat === "공" && !/공/.test(rest)))))
    text = text.replace(/(?:방무|노방무|유효|(?:[123]|한|두|세)\s*줄)/, (word) => (/줄/.test(word) ? "마법사 유효 " : "마법사 ") + word);
  return worn ? { text: withGrade(text, worn), worn } : { text };
}

const gradeWords = /(레어|에픽|유니크|유닉|레전드리|레전더리|레전)(?:\s*등급)?/;
/** 되물은 말에 장비나 등급만 짧게 답했으면 앞 질문에 이어 붙인다. 새 질문이면 null */
export function joinAnswer(asked: string, answer: string): string | null {
  const own = mentionsWorn(answer);
  let left = own ? answer.replace(WORN, " ") : answer;
  const grade = left.match(gradeWords)?.[1];
  left = left.replace(gradeWords, " ");
  const [item] = findClues(left).items;
  const part = item ? undefined : words.find(({ word }) => left.includes(word))?.word;
  if (!own && !grade && !item && !part) return null;
  const known = item ? [item.name, ...item.aliases].sort((a, b) => b.length - a.length) : part ? [part] : [];
  left = squash(left);
  const said = known.find((word) => left.includes(squash(word)));
  if (said) left = left.replace(squash(said), "");
  else if (item) left = left.replace(/\d{3}(?:제|렙|레벨)/, "").replace(words.find(({ word }) => left.includes(word))?.word ?? "", "");
  if (left.replace(/아니|지금|현재|장비|등급|이거|그거|[거것꺼걸껄]|에서|인데|이야|기준|으로|이요|[은는이가을를로야요임.,?!~]/g, "")) return null;
  // 장비를 새로 말했으면 앞 질문의 부위 이름을 바꾼다
  let text = asked;
  if (item || part) {
    const name = item ? item.name.replace(/\s/g, "") : part!;
    const old = words.find(({ word }) => text.includes(word))?.word;
    text = old && !findClues(text).items.length ? text.replace(old, name) : `${name} ${text}`;
  }
  return `${grade ? `${grade}에서 ` : ""}${own ? "내 " : ""}${text}`;
}
