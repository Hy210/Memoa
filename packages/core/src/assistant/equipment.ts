import list from "./items.json";

export interface Equipment {
  name: string;
  /** 좁은 자리에 쓰는 이름 */
  short: string;
  aliases: string[];
  /** 공식 확률 검색의 부위 번호-착용 레벨 */
  table: string;
  /** 방어구가 아닌 장비의 세트 */
  set?: string;
}
export const items: Equipment[] = list;
/** 공식 확률 검색의 부위. words는 ‘160제 모자’처럼 레벨 뒤에 붙는 말이다. */
export const parts = [
  { id: 1, name: "무기", words: ["무기"] },
  { id: 3, name: "보조무기", words: ["보조무기", "보조"] },
  { id: 4, name: "포스실드·소울링", words: ["포스실드·소울링", "포스실드", "소울링"] },
  { id: 5, name: "방패", words: ["방패"] },
  { id: 2, name: "엠블렘", words: ["엠블렘", "엠블"] },
  { id: 6, name: "모자", words: ["모자", "뚝배기", "뚝"] },
  { id: 7, name: "상의", words: ["상의"] },
  { id: 8, name: "한벌옷", words: ["한벌옷"] },
  { id: 9, name: "하의", words: ["하의"] },
  { id: 14, name: "어깨장식", words: ["어깨장식", "어깨", "견장"] },
  { id: 11, name: "장갑", words: ["장갑"] },
  { id: 10, name: "신발", words: ["신발"] },
  { id: 12, name: "망토", words: ["망토"] },
  { id: 15, name: "얼굴장식", words: ["얼굴장식", "얼장"] },
  { id: 16, name: "눈장식", words: ["눈장식", "눈장"] },
  { id: 17, name: "귀고리", words: ["귀고리", "귀걸이", "이어링"] },
  { id: 18, name: "반지", words: ["반지"] },
  { id: 19, name: "펜던트", words: ["펜던트", "목걸이"] },
  { id: 13, name: "벨트", words: ["벨트"] },
  { id: 20, name: "기계 심장", words: ["기계심장", "하트"] },
];
export const partOf = (item: Equipment) => Number(item.table.split("-")[0]);
export const level = (item: Equipment) => Number(item.table.split("-")[1]);
/** 공격력·마력과 보공이 함께 나오는 부위 */
export const hasMainAttack = (item: Equipment) => [1, 3, 4, 5].includes(partOf(item));

/** 옵션 이름 없이 ‘3줄’이라고 할 때 세는 것. 보공이 없는 엠블렘은 공격력(마력)만 센다. 다른 부위는 null */
export const attackLines = (item: Equipment, magic: boolean): string | null =>
  hasMainAttack(item) ? (magic ? "마보" : "공보") : partOf(item) === 2 ? (magic ? "마" : "공") : null;

export const customLevels = { min: 120, max: 300 };
const made = new Map<string, Equipment>();
/** 목록에 없는 장비. 같은 부위와 레벨은 같은 객체를 돌려준다. */
export function customItem(part: number, lv: number): Equipment | null {
  const found = parts.find((p) => p.id === part);
  if (!found || !Number.isInteger(lv) || lv < customLevels.min || lv > customLevels.max) return null;
  const table = part + "-" + lv;
  const item = made.get(table) ?? { name: lv + "제 " + found.name, short: found.name, aliases: [], table };
  made.set(table, item);
  return item;
}
export const isCustom = (item: Equipment) => made.get(item.table) === item;

const words = parts
  .flatMap(({ id, words }) => words.map((word) => ({ id, word })))
  .sort((a, b) => b.word.length - a.word.length);
const pattern = new RegExp("(\\d{3})(?:제|렙|레벨)(" + words.map((w) => w.word).join("|") + ")");
/** 공백을 뺀 질문에서 ‘160제모자’ 같은 말을 찾는다. */
export function customIn(text: string): { item: Equipment; word: string } | null {
  const m = text.match(pattern);
  const item = m && customItem(words.find((w) => w.word === m[2])!.id, Number(m[1]));
  return item ? { item, word: m[0] } : null;
}
export const findItem = (name: string): Equipment | null =>
  items.find((x) => x.name === name) ?? customIn(name.replace(/\s/g, ""))?.item ?? null;
