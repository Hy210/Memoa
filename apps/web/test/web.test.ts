import { readdirSync, readFileSync } from "node:fs";
import { parseHeroes, RECORD_TTL } from "@memoa/core";
import { expect, test } from "vitest";
import catalog from "../../../packages/core/src/data/crystals.json";
import { art, bossIcon, bossNames, contentArt, difficultyArt, eventIcon, gearOf, itemArt, jobArt, worldNames, worldArt } from "../src/artwork";
import sources from "../src/assets/sources.json";
import contentRules from "../src/data/contents.json";
import eventRules from "../src/data/event-icons.json";
import jobs from "../src/data/jobs.json";
import { cubes, customItem, items, parts } from "@memoa/core/assistant";
import demo from "@memoa/demo";
import type { RefreshOutcome } from "@memoa/contracts";
import { mergePatch, type Snapshot } from "../src/provider";
import { refreshAll } from "../src/refresh";
import { filterHeroes, leadHero, NO_FILTER, optionsOf, trackedFirst } from "../src/tracking";

const heroes = parseHeroes(demo.roster, String);
const ids = (list: { id: string }[]) => list.map((hero) => hero.id);

test("가격표의 모든 보스와 난이도에 게임 아이콘이 있다", () => {
  for (const name of Object.keys(catalog.prices)) {
    const [difficulty = "", ...boss] = name.split(" ");
    expect(bossIcon(boss.join(" ")), name).toMatch(/Bosses\/boss\d+/);
    expect(difficultyArt(difficulty), name).not.toBeNull();
  }
  expect(bossIcon("진 힐라")).not.toBe(bossIcon("힐라"));
  expect(bossIcon("처음 보는 보스")).toBe(art("leaf"));
});

test("직업과 이벤트 규칙이 가리키는 파일이 모두 있다", () => {
  for (const job of Object.keys(jobs)) {
    expect(jobArt(job).role, job).toBeGreaterThan(0);
    expect(jobArt(job).face === null, job).toBe(jobArt(job).portrait === null);
  }
  expect(jobArt("듀얼블레이드").portrait).toBe(art("Portraits/430"));
  expect(jobArt("새 직업")).toEqual({ role: 0, icon: art("leaf"), portrait: null, face: null });
  for (const { icon } of eventRules) art(`Events/${icon}`);
  expect(eventIcon("하이퍼 버닝")).toBe(art("Events/hyper"));
  expect(eventIcon("처음 보는 이벤트")).toBe(art("Events/present"));
});

test("리소스 출처 목록의 파일이 모두 있다", () => {
  const expected = new Set<string>();
  for (const { file, path } of sources) {
    expect(path, file).toBeTruthy();
    expect(expected.has(file), file).toBe(false);
    expected.add(file);
    art(file.replace(/\.(png|webp)$/, ""));
    // illustrations.py가 같은 원본에서 얼굴을 잘라낸다.
    if (file.startsWith("Portraits/")) expected.add(file.replace("Portraits/", "Faces/"));
  }
  const files = readdirSync(new URL("../src/assets/",import.meta.url), { recursive: true, encoding: "utf8" })
    .filter(file => /\.(png|webp)$/.test(file)).map(file => file.replaceAll("\\","/"));
  expect(files.sort()).toEqual([...expected].sort());
});

test("화면과 매핑에서 사용하지 않는 게임 리소스가 늘지 않는다", () => {
  // 문자열로 지정한 경로와 동적으로 만드는 경로를 모두 확인한다.
  const source = Object.values(import.meta.glob<string>("../src/**/*.{ts,tsx,css}", {
    eager: true, query: "?raw", import: "default",
  })).join("\n");
  const used = new Set<string | null>();
  // 가격표 밖의 월간·일반 보스도 캐릭터 현황에서 사용한다.
  for (const name of bossNames) used.add(bossIcon(name));
  for (const world of worldNames) used.add(worldArt(world));
  for (const job of Object.keys(jobs)) {
    const { portrait, icon, face } = jobArt(job);
    for (const url of [portrait, icon, face]) used.add(url);
  }
  for (const name of Object.keys(catalog.prices)) {
    const [difficulty, ...boss] = name.split(" ");
    used.add(difficultyArt(difficulty!));
    used.add(bossIcon(boss.join(" ")));
  }
  for (const { icon } of eventRules) used.add(art("Events/" + icon));
  for (const rule of contentRules) used.add(art("Contents/" + rule.art));
  for (const item of items) {
    for (const line of [0, 1, 2, 3, 4]) {
      expect(itemArt(item, line), item.name).toMatch(/Equip\/\d+/);
      used.add(itemArt(item, line));
    }
  }
  for (const { id } of cubes) used.add(art("Cubes/" + id));
  for (const { id } of parts) for (const lv of [120, 160, 200, 250]) used.add(itemArt(customItem(id, lv)!));
  used.add(eventIcon(""));
  // 장비 툴팁은 부분과 등급으로 경로를 만든다.
  for (const part of ["title", "detail"]) for (const grade of ["rare", "epic", "unique", "legendary"]) used.add(art(`Tooltip/${part}-${grade}`));
  for (const name of ["top", "mid", "btm", "line", "star-star", "star-empty", "star-blue", "category-c", "icon"]) used.add(art("Tooltip/" + name));
  const unused = sources.filter(({file}) => {
    const key = file.replace(/\.(png|webp)$/, "");
    return !used.has(art(key)) && !source.includes('"' + key + '"') && !source.includes("/assets/" + file);
  });
  // 예비 이미지 원본은 보존하고 새로 추가된 미사용 파일만 검출한다.
  const reserved = new Set(["Bosses/boss10.png","Events/desert.png","World/57.png","crystal.png"]);
  expect(unused.map(entry => entry.file).filter(file => !reserved.has(file))).toEqual([]);
});

test("이름, 월드, 직업 필터를 함께 적용하고 이름 검색은 직업에 걸리지 않는다", () => {
  const none = new Set<string>();
  expect(filterHeroes(heroes, none, { ...NO_FILTER, query: "레테" })).toEqual([]);
  expect(ids(filterHeroes(heroes, none, { ...NO_FILTER, query: " 새벽 " }))).toEqual(["demo-2", "demo-11"]);
  expect(ids(filterHeroes(heroes, none, { ...NO_FILTER, query: "새벽", world: "스카니아", job: "팔라딘" }))).toEqual(["demo-11"]);
  expect(ids(filterHeroes(heroes, new Set(["demo-3"]), { ...NO_FILTER, onlyTracked: true }))).toEqual(["demo-3"]);
  expect(optionsOf(heroes, "world")).toEqual(["루나", "스카니아", "엘리시움", "챌린저스2"]);
});

test("대표 캐릭터는 관리 중인 캐릭터 가운데 레벨이 가장 높고 직업에 맞는 장비를 쓴다", () => {
  const managed = heroes.filter((h) => ["demo-12", "demo-9"].includes(h.id));
  expect(leadHero(managed)?.level).toBe(Math.max(...managed.map((h) => h.level)));
  expect(leadHero([])).toBeUndefined();
  const hat = items.find((x) => x.name === "에테르넬 모자")!;
  const lines = ["아델", "비숍", "신궁", "팬텀", "은월"].map((job) => gearOf(job)!);
  expect(lines.map((g) => g.stat)).toEqual(["힘", "인", "덱", "럭", "힘"]);
  expect(new Set(lines.map((g) => itemArt(hat, g.line))).size).toBe(5);
  expect(gearOf("제논")).toEqual({ line: 3, stat: "올" });
  expect(gearOf("데몬어벤져")?.stat).toBe("HP");
  expect(gearOf("처음 보는 직업")).toBeNull();
});

test("목록에 없는 장비는 레벨대와 종류에 맞는 상자로 보여 준다", () => {
  const box = (part: number, lv: number) => itemArt(customItem(part, lv)!).match(/Boxes\/(\w+)\.png/)?.[1];
  expect([120, 159, 160, 199, 200, 249, 250, 300].map((lv) => box(6, lv))).toEqual([
    "armor120", "armor120", "armor160", "armor160", "armor200", "armor200", "armor250", "armor250",
  ]);
  expect([1, 2, 3, 4, 5].map((part) => box(part, 200))).toEqual(Array(5).fill("weapon200"));
  // 어깨장식은 방어구, 벨트와 기계 심장은 장신구
  expect([14, 13, 20].map((part) => box(part, 200))).toEqual(["armor200", "accessory200", "accessory200"]);
  expect([box(19, 160), box(18, 250)]).toEqual(["accessory120", "accessory200"]);
});

test("추적 중인 캐릭터를 앞에, 그 안에서는 레벨순으로 둔다", () => {
  expect(ids(trackedFirst(heroes, new Set(["demo-12", "demo-9"]))).slice(0, 3)).toEqual(["demo-9", "demo-12", "demo-1"]);
});

test("도트 이미지는 원본의 4배 크기다", () => {
  const size = (file: string) => {
    const png = readFileSync(new URL(`../src/assets/${file}.png`, import.meta.url));
    return [png.readUInt32BE(16), png.readUInt32BE(20)];
  };
  for (const { file } of sources.filter((s) => s.file.startsWith("Bosses/"))) expect(size(file.slice(0, -4)), file).toEqual([100, 100]);
  expect(size("Jobs/job1")).toEqual([64, 60]);
  expect(size("Scheduler/hard")).toEqual([240, 72]);
  expect(size("Scheduler/completeBoss")).toEqual([1404, 144]);
  expect(size("meso")).toEqual([128, 128]);
});

test("일괄 조회는 개별 실패를 건너뛰고 전체 실패에서 멈춘다", async () => {
  const fail = (code: "not_found" | "rate_limited", stop: boolean): RefreshOutcome => ({ status: "failed", code, retryAt: 0, stop });
  const answers: Record<string, RefreshOutcome> = { b: fail("not_found", false), d: fail("rate_limited", true) };
  const run = async (ids: string) => {
    const asked: string[] = [];
    const message = await refreshAll([...ids].map((id) => ({ kind: "hero", id })), async (target) => {
      const id = target.kind === "hero" ? target.id : "";
      asked.push(id);
      return answers[id] ?? { status: "updated" };
    });
    return [asked.join(""), message];
  };
  expect(await run("abcde")).toEqual(["abcd", expect.stringContaining("남은 항목은 조회하지 않았습니다")]);
  expect(await run("abc")).toEqual(["abc", expect.stringContaining("1개 항목")]);
  expect(await run("ac")).toEqual(["ac", ""]);
});

test("에픽 던전과 주간 콘텐츠 이름에 맞는 배너 그림을 쓴다", () => {
  for (const { art: key } of contentRules) art(`Contents/${key}`);
  expect(contentArt("앵글러 컴퍼니")).toBe(art("Contents/angler"));
  expect(contentArt("프로텍트 에스페라")).toBe(art("Contents/esfera"));
  expect(contentArt("[주간 퀘스트] 성실한 조사에 대한 보답")).toBeNull();
});

test("바뀐 부분만 온 응답은 다른 캐릭터와 지난 주 기록을 건드리지 않는다", () => {
  const entry = (fetchedAt: number) => ({ fetchedAt, sales: [], party: {} });
  const week = (fetchedAt: number) => ({ fetchedAt, bosses: [], monthly: [], guild: [], quests: [], epic: [] });
  const shown: Snapshot = {
    now: 10, source: "nexon", connected: true, deviceRegistered: true, heroes: [], tracked: ["a", "b"], events: [], eventsAt: 5,
    weeks: { a: week(1), b: week(2) }, ledger: { "2026-12-10": { a: entry(1) }, "2026-12-17": { a: entry(2), b: entry(3) } },
  };
  const expired = mergePatch(shown,{ now: RECORD_TTL + 5 });
  expect(expired).toMatchObject({ eventsAt: null, weeks: {}, ledger: shown.ledger });
  expect(Object.keys(expired.weeks)).toHaveLength(0);
  const merged = mergePatch(shown, { now: 11, weeks: { a: week(9) }, ledger: { "2026-12-17": { a: entry(9) } } });
  expect(merged).toEqual({
    ...shown, now: 11, weeks: { a: week(9), b: week(2) }, ledger: { "2026-12-10": { a: entry(1) }, "2026-12-17": { a: entry(9), b: entry(3) } },
  });
  expect(mergePatch(shown, { now: 12, tracked: ["b"] })).toEqual({ ...shown, now: 12, tracked: ["b"] });
});
