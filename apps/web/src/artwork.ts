import contentRules from "./data/contents.json";
import equipment from "./data/equipment.json";
import eventRules from "./data/event-icons.json";
import jobs from "./data/jobs.json";

/** 게임 원본 PNG. WZ 경로는 assets/sources.json에 있다. */
const files = import.meta.glob<string>("./assets/**/*.{png,webp}", { eager: true, query: "?url", import: "default" });

export function art(key: string): string {
  const url = files[`./assets/${key}.png`] ?? files[`./assets/${key}.webp`];
  if (!url) throw new Error(`없는 리소스: ${key}`);
  return url;
}

// Login.img의 월드 선택 아이콘 번호. 테스트 월드는 사용하지 않는다.
const worldIds: Record<string, number> = {
  스카니아: 0, 베라: 1, 루나: 3, 제니스: 4, 크로아: 5, 유니온: 10, 엘리시움: 16, 이노시스: 29,
  레드: 43, 오로라: 44, 에오스: 45, 헬리오스: 46, 예티X핑크빈: 47, 챌린저스2: 48, 챌린저스: 49,
  아케인: 50, 노바: 51, 챌린저스3: 52, 예티X핑크빈2: 53, 챌린저스4: 54, 스페셜: 55, 스페셜2: 56,
};
export const worldNames = Object.keys(worldIds);
export function worldArt(world: string) {
  const id = worldIds[world.replaceAll(" ", "")];
  return typeof id === "number" ? art("World/" + id) : null;
}

const ALIASES: Record<string, string> = {
  듀얼블레이드: "듀얼블레이더",
  "아크메이지(불독)": "아크메이지(불,독)",
  "아크메이지(썬콜)": "아크메이지(썬,콜)",
  캐논슈터: "캐논마스터",
};

/** 목록에 없는 장비를 나타내는 상자. 부위 번호와 레벨에 맞는 세트의 상자를 고른다. */
export function boxArt(part: number, level: number): string {
  const tier = level >= 250 ? 250 : level >= 200 ? 200 : level >= 160 ? 160 : 120;
  if (part <= 5) return art("Boxes/weapon" + tier);
  if (part <= 12 || part === 14) return art("Boxes/armor" + tier);
  return art("Boxes/accessory" + (tier >= 200 ? 200 : 120));
}
/** 직업군 방어구 그림의 순서: 전사 마법사 궁수 도적 해적 */
export interface Gear {
  line: number;
  /** 잠재에서 주로 찾는 스탯 */
  stat: string;
}
const STATS: Record<string, string> = {
  데몬어벤져: "HP", 제논: "올", 캡틴: "덱", 메카닉: "덱", 엔젤릭버스터: "덱",
};
/** 직업의 방어구 계열과 주스탯. 모르는 직업은 null. 제논은 도적 방어구로 보여 준다. */
export function gearOf(job: string): Gear | null {
  const name = job.replace(/\s/g, "");
  const { role } = jobArt(job);
  if (!role) return null;
  return { line: role === 5 ? 3 : role === 6 ? 4 : role - 1, stat: STATS[name] ?? ["힘", "인", "덱", "럭", "힘", "힘"][role - 1]! };
}
/** 장비 아이콘. 직업군마다 다른 장비는 line에 맞추고, 목록에 없는 장비는 상자로 보여 준다. */
export function itemArt(item: { name: string; table: string }, line = 0): string {
  const entry = (equipment as Record<string, string | string[]>)[item.name];
  const id = Array.isArray(entry) ? entry[line] : entry;
  const [part = 0, level = 0] = item.table.split("-").map(Number);
  return id ? art("Equip/" + id) : boxArt(part, level);
}

export interface JobArt {
  /** 1 전사, 2 마법사, 3 궁수, 4 도적, 5 하이브리드, 6 해적, 0 모름 */
  role: number;
  icon: string;
  portrait: string | null;
  /** 캐릭터 목록에 쓰는 얼굴 그림 */
  face: string | null;
}

export function jobArt(job: string): JobArt {
  const name = job.replace(/\s/g, "");
  const [role = 0, id = 0] = (jobs as Record<string, number[]>)[ALIASES[name] ?? name] ?? [];
  return {
    role,
    icon: art(role ? `Jobs/job${role}` : "leaf"),
    portrait: id ? art(`Portraits/${id}`) : null,
    face: id ? art(`Faces/${id}`) : null,
  };
}

const BOSSES: Record<string, number> = {
  자쿰: 2, 힐라: 4, 피에르: 5, 반반: 6, 블러디퀸: 7, 벨룸: 8, 레온: 9, 매그너스: 11, 핑크빈: 12, 시그너스: 13,
  스우: 14, 데미안: 15, 루시드: 16, 파풀라투스: 18, 윌: 19, 마법사: 21, 검은마법사: 21, 더스크: 22, 듄켈: 23,
  세렌: 24, 슬라임: 25, 칼로스: 26, 카링: 27, 림보: 28, 발드릭스: 29, 대적자: 30, 카이: 31, 흉성: 32,
  유피테르: 33, 메이린: 34, 벨로나: 35, 힐데: 36,
};

export const bossNames = Object.keys(BOSSES);

/** 난이도를 뺀 보스 이름의 아이콘. 모르는 보스는 단풍잎 */
export function bossIcon(boss: string): string {
  const id = boss.includes("진 힐라") ? 20 : BOSSES[boss.split(" ").at(-1) ?? ""];
  return art(id ? `Bosses/boss${id}` : "leaf");
}

const DIFFICULTY: Record<string, string> = {
  이지: "easy", 노멀: "normal", 하드: "hard", 카오스: "chaos", 익스트림: "extreme",
};

export function difficultyArt(difficulty: string): string | null {
  const key = DIFFICULTY[difficulty];
  return key ? art(`Scheduler/${key}`) : null;
}

/** 게임 콘텐츠 가이드의 배너 그림. 없으면 null */
export function contentArt(content: string): string | null {
  const name = content.replace(/\s/g, "");
  const rule = contentRules.find(({ match }) => name.includes(match));
  return rule ? art(`Contents/${rule.art}`) : null;
}

/** 위에서 처음 일치하는 규칙을 쓴다. 맞는 규칙이 없으면 선물 상자 */
export function eventIcon(title: string): string {
  const name = title.toLowerCase();
  const rule = eventRules.find(({ match }) => name.includes(match.toLowerCase()));
  return art(`Events/${rule?.icon ?? "present"}`);
}
