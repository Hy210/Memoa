import type { BossItem, Done, Hero, Notice, Schedule, TaskItem } from "./types";

/** 필수 배열이나 값이 없는 응답. 빈 배열과 다르며 저장된 정상 기록을 덮어쓰면 안 된다. */
export class InvalidResponseError extends Error {
  override name = "InvalidResponseError";
}

type Row = Record<string, unknown>;

const isRow = (value: unknown): value is Row =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function rows(node: unknown, key: string): Row[] {
  const value = isRow(node) ? node[key] : undefined;
  if (!Array.isArray(value)) throw new InvalidResponseError(`${key} 배열이 없습니다`);
  return value.filter(isRow);
}

function text(row: Row, key: string): string {
  const value = row[key];
  return value === undefined || value === null ? "" : String(value);
}

function flag(row: Row, key: string): Done {
  const value = text(row, key).trim().toLowerCase();
  return value === "true" ? true : value === "false" ? false : null;
}

function integer(row: Row, key: string): number | null {
  const value = text(row, key).trim();
  if (!/^[+-]?\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

/** 12,345. toLocaleString은 처음 쓸 때 언어 데이터를 준비하느라 10ms 넘게 걸려 무료 플랜의 요청당 CPU를 다 쓴다. */
export const withCommas = (value: number): string => String(value).replace(/\B(?=(\d{3})+$)/g, ",");

const compact = (value: string) => value.replace(/\s/g, "");

const DIFFICULTY: Record<string, string> = {
  easy: "이지",
  normal: "노멀",
  hard: "하드",
  chaos: "카오스",
  extreme: "익스트림",
};

function bossItem(row: Row): BossItem {
  const done = flag(row, "complete_flag");
  const raw = text(row, "difficulty").toLowerCase();
  const difficulty = DIFFICULTY[raw] ?? raw;
  const boss = text(row, "content_name").trim();
  return {
    name: `${difficulty} ${boss}`.trim(),
    boss,
    difficulty,
    status: done === null ? "확인 필요" : done ? "클리어" : "미완료",
    done,
  };
}

function epicItem(title: string, count: string): TaskItem {
  const name = title.slice(title.lastIndexOf(":") + 1).trim();
  if (count === "0") return { name, status: "0/5 · 미완료", done: false };
  if (count === "5") return { name, status: "5/5 · 완료", done: true };
  if (/^[1-4]$/.test(count)) return { name, status: `${count}/5 · 진행 중`, done: false };
  return { name, status: "확인 필요", done: null };
}

function contentItem(row: Row, name: string): TaskItem {
  const unknown: TaskItem = { name, status: "확인 필요", done: null };
  if (text(row, "type") === "quest") {
    const state = text(row, "quest_state");
    if (state === "2") return { name, status: "완료", done: true };
    if (state === "1") return { name, status: "진행 중", done: false };
    return unknown;
  }
  const count = integer(row, "now_count");
  if (count === null) return unknown;
  const shown = withCommas(count);
  if (name.includes("플래그 레이스"))
    return { name, status: count > 0 ? `완주 · ${shown}점` : "미완료", done: count > 0 };
  // 수로 0점은 미참여인지 알 수 없어 미완료로 단정하지 않는다.
  if (name.includes("지하 수로"))
    return count > 0
      ? { name, status: `${shown}점`, done: true }
      : { name, status: "기록 없음", done: null };
  const max = integer(row, "max_count");
  if (max === null || max <= 0) return { name, status: `${shown} 점/회`, done: null };
  return { name, status: `${shown} / ${withCommas(max)}`, done: count >= max };
}

export function parseSchedule(node: unknown): Schedule {
  const bosses: BossItem[] = [];
  const monthly: BossItem[] = [];
  let hasMage = false;
  let mageKnownIncomplete = true;

  for (const row of rows(node, "boss_contents")) {
    const cycle = text(row, "cycle").toLowerCase();
    const registered = flag(row, "registration_flag") === true;
    if (cycle === "bossmonthly" && compact(text(row, "content_name")) === "검은마법사") {
      const done = flag(row, "complete_flag");
      hasMage = true;
      mageKnownIncomplete &&= done === false;
      if (registered || done === true) monthly.push(bossItem(row));
    } else if (registered && ["bossweekly", "weekly", "주간"].includes(cycle)) {
      bosses.push(bossItem(row));
    }
  }
  if (hasMage && monthly.length === 0)
    monthly.push({
      name: "검은 마법사",
      boss: "검은 마법사",
      difficulty: "",
      status: mageKnownIncomplete ? "미완료" : "확인 필요",
      done: mageKnownIncomplete ? false : null,
    });

  const quests: TaskItem[] = [];
  const guild: TaskItem[] = [];
  const epic: TaskItem[] = [];
  for (const row of rows(node, "weekly_contents")) {
    const name = text(row, "content_name");
    const key = compact(name);
    if (key.includes("익스트림몬스터파크") || key.includes("익스트림몬스터파커")) continue;
    if (key.startsWith("에픽던전")) epic.push(epicItem(name, text(row, "now_count")));
    else if (name.startsWith("[길드]") || name.includes("플래그 레이스") || name.includes("지하 수로"))
      guild.push(contentItem(row, name));
    else if (flag(row, "registration_flag") === true) quests.push(contentItem(row, name));
  }
  return { bosses, monthly, guild, quests, epic };
}

/** identify는 원본 ocid를 외부에 노출하지 않을 내부 ID로 바꾼다. */
export function parseHeroes(node: unknown, identify: (ocid: string) => string): Hero[] {
  return rows(node, "account_list")
    .flatMap((list, account) => rows(list, "character_list").map((row) => ({ row, account })))
    .filter(({ row }) => text(row, "ocid") !== "")
    .map(({ row, account }) => {
      const level = integer(row, "character_level");
      if (level === null) throw new InvalidResponseError("character_level이 없습니다");
      return {
        id: identify(text(row, "ocid")),
        name: text(row, "character_name"),
        world: text(row, "world_name"),
        job: text(row, "character_class"),
        level,
        account,
      };
    })
    .sort((a, b) => b.level - a.level);
}

export function parseEvents(node: unknown): Notice[] {
  return rows(node, "event_notice")
    .map((row) => {
      const id = integer(row, "notice_id");
      const start = Date.parse(text(row, "date_event_start"));
      const end = Date.parse(text(row, "date_event_end"));
      if (id === null || Number.isNaN(start) || Number.isNaN(end))
        throw new InvalidResponseError("이벤트 ID나 기간이 올바르지 않습니다");
      return { id, title: text(row, "title"), url: text(row, "url"), start, end };
    })
    .sort((a, b) => a.end - b.end);
}

/** 캐릭터 기본 정보에서 코디를 반영한 모습의 주소. 넥슨 그림 주소가 아니면 쓰지 않는다. */
export function lookImage(node: unknown): string {
  const url = isRow(node) ? node["character_image"] : undefined;
  if (typeof url !== "string" || !url.startsWith("https://open.api.nexon.com/static/maplestory/"))
    throw new InvalidResponseError("캐릭터 그림 주소가 없습니다");
  return url;
}

/** 공지 본문에서 첫 그림의 주소. 넥슨이 아닌 곳의 그림은 쓰지 않는다. 그림이 없으면 null */
export function noticeImage(node: unknown): string | null {
  const contents = isRow(node) ? node["contents"] : undefined;
  if (typeof contents !== "string") throw new InvalidResponseError("공지 본문이 없습니다");
  for (const [, quoted = ""] of contents.matchAll(/<img\b[^>]*?\ssrc\s*=\s*["']([^"']+)["']/gi)) {
    const url = quoted.trim().replaceAll("&amp;", "&");
    if (/^https:\/\/([a-z0-9-]+\.)+nexon\.com\//i.test(url)) return url;
  }
  return null;
}
