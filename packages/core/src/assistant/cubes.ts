import type { Equipment } from "./equipment";

export type CubeId = "black" | "adversary" | "gold" | "silver" | "white" | "adversaryAddi" | "bronze";
export interface Cube {
  id: CubeId;
  name: string;
  /** 에디셔널 잠재능력용 */
  additional: boolean;
  /** rates.json의 확률표 종류 */
  table: "black" | "addi" | "gold" | "silver" | "bronze";
  /** 나올 수 있는 가장 높은 등급. 목표도 이 등급의 세 줄로 계산한다 */
  grade: "레전드리" | "유니크" | "에픽";
  /** 제네시스·데스티니 무기에만 쓴다 */
  liberated?: true;
}
/** 블랙과 화이트 에디셔널 계열은 메소 재설정과 확률이 같다. */
export const cubes: Cube[] = [
  { id: "black", name: "블랙 큐브", additional: false, table: "black", grade: "레전드리" },
  {
    id: "adversary",
    name: "대적자의 블랙 큐브",
    additional: false,
    table: "black",
    grade: "레전드리",
    liberated: true,
  },
  { id: "gold", name: "골드 큐브", additional: false, table: "gold", grade: "레전드리" },
  { id: "silver", name: "실버 큐브", additional: false, table: "silver", grade: "유니크" },
  { id: "white", name: "화이트 에디셔널 큐브", additional: true, table: "addi", grade: "레전드리" },
  {
    id: "adversaryAddi",
    name: "대적자의 화이트 에디셔널 큐브",
    additional: true,
    table: "addi",
    grade: "레전드리",
    liberated: true,
  },
  { id: "bronze", name: "브론즈 에디셔널 큐브", additional: true, table: "bronze", grade: "에픽" },
];
export const cubeOf = (id?: CubeId) => cubes.find((c) => c.id === id);
export const gradeOf = (id?: CubeId) => cubeOf(id)?.grade ?? "레전드리";
export const fits = (item: Equipment, id?: CubeId) =>
  !cubeOf(id)?.liberated || item.name === "제네시스 무기" || item.name === "데스티니 무기";

// 앞에서부터 맞춘다. 대적자 큐브는 에디라고 하지 않으면 윗잠용으로 읽는다.
const words: [CubeId, RegExp][] = [
  ["adversaryAddi", /대적자(?:의)?\s*(?:화이트\s*)?(?:에디(?:셔널)?)\s*큐브|대적자(?:의)?\s*화이트\s*큐브/],
  ["adversary", /대적자(?:의)?\s*(?:블랙\s*)?큐브/],
  ["bronze", /브론즈\s*(?:에디(?:셔널)?\s*)?큐브|에디(?:셔널)?\s*브론즈\s*큐브|브에큐/],
  ["white", /화이트\s*(?:에디(?:셔널)?\s*)?큐브|에디(?:셔널)?\s*화이트\s*큐브|화에큐/],
  ["black", /블랙\s*큐브|블큐/],
  ["gold", /골드\s*큐브|골큐/],
  ["silver", /실버\s*큐브|실큐/],
];
/** 질문에서 큐브 이름을 떼어 낸다. ‘몇 개’는 비용을 묻는 말로 바꾼다. */
export function takeCube(question: string): { text: string; cube?: Cube } {
  for (const [id, pattern] of words) {
    const m = question.match(pattern);
    if (!m) continue;
    const rest = question
      .replace(new RegExp("(?:" + pattern.source + ")(?:으로는|로는|으로|로|은|는)?"), " ")
      .replace(/몇\s*개(?:나|정도|쯤)?\s*(?:들어|들까|드나|듬|필요해|써야\s*돼|까야\s*돼)?/, "얼마")
      .trim();
    const cube = cubeOf(id)!;
    const text = rest && !/에디|밑잠|아랫잠|윗잠/.test(rest) ? (cube.additional ? "에디 " : "윗잠 ") + rest : rest;
    return { text: /^(?:하면|면|요|얼마(?:야|임)?)?[?!.]*$/.test(rest) ? "" : text, cube };
  }
  return { text: question };
}
