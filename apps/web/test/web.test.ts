import { readFileSync } from "node:fs";
import { parseHeroes } from "@memoa/core";
import { expect, test } from "vitest";
import catalog from "../../../packages/core/src/data/crystals.json";
import { art, bossIcon, contentArt, difficultyArt, eventIcon, jobArt } from "../src/artwork";
import sources from "../src/assets/sources.json";
import contentRules from "../src/data/contents.json";
import eventRules from "../src/data/event-icons.json";
import jobs from "../src/data/jobs.json";
import demo from "@memoa/demo";
import type { RefreshOutcome } from "@memoa/contracts";
import { mergePatch, type Snapshot } from "../src/provider";
import { refreshAll } from "../src/refresh";
import { filterHeroes, NO_FILTER, optionsOf, trackedFirst } from "../src/tracking";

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
  for (const { file } of sources) art(file.replace(/\.(png|webp)$/, ""));
});

test("이름, 월드, 직업 필터를 함께 적용하고 이름 검색은 직업에 걸리지 않는다", () => {
  const none = new Set<string>();
  expect(filterHeroes(heroes, none, { ...NO_FILTER, query: "레테" })).toEqual([]);
  expect(ids(filterHeroes(heroes, none, { ...NO_FILTER, query: " 새벽 " }))).toEqual(["demo-2", "demo-11"]);
  expect(ids(filterHeroes(heroes, none, { ...NO_FILTER, query: "새벽", world: "스카니아", job: "팔라딘" }))).toEqual(["demo-11"]);
  expect(ids(filterHeroes(heroes, new Set(["demo-3"]), { ...NO_FILTER, onlyTracked: true }))).toEqual(["demo-3"]);
  expect(optionsOf(heroes, "world")).toEqual(["루나", "스카니아", "엘리시움", "챌린저스2"]);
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
  expect(await run("ac")).toEqual(["ac", "모두 새로 조회했습니다."]);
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
  const merged = mergePatch(shown, { now: 11, weeks: { a: week(9) }, ledger: { "2026-12-17": { a: entry(9) } } });
  expect(merged).toEqual({
    ...shown, now: 11, weeks: { a: week(9), b: week(2) }, ledger: { "2026-12-10": { a: entry(1) }, "2026-12-17": { a: entry(9), b: entry(3) } },
  });
  expect(mergePatch(shown, { now: 12, tracked: ["b"] })).toEqual({ ...shown, now: 12, tracked: ["b"] });
});
