import { expect, test } from "vitest";
import type { Hero, Ledger, TaskItem, Weekly } from "../src";
import { priceOf, remainingSales } from "../src";
import { answerRevenue, answerTasks, hasClues, maskNames, readRoute, weeksFor, writeRoute, type RecordQuery, type Records, type RevenueQuery, type TaskQuery } from "../src/assistant";

const now = Date.parse("2026-12-26T12:00:00+09:00");
const before = Date.parse("2026-12-22T12:00:00+09:00");
const hero = (id: string, name: string, job: string, level = 280): Hero => ({ id, name, world: "루나", job, level, account: 0 });
const heroes = [hero("a", "별빛산책", "팬텀", 290), hero("b", "아침이슬", "아델"), hero("c", "밤하늘", "아델"), hero("d", "새벽달", "비숍")];
const boss = (name: string, done: boolean | null) => ({ name, boss: name.slice(name.indexOf(" ") + 1), difficulty: name.split(" ")[0]!, status: "", done });
const item = (name: string, done: boolean | null): TaskItem => ({ name, status: "", done });
const week = (change: Partial<Weekly>): Weekly => ({ fetchedAt: now - 60_000, bosses: [], monthly: [], guild: [item("지하 수로", true)], quests: [], epic: [], ...change });
const weeks: Record<string, Weekly> = {
  a: week({
    bosses: [boss("하드 루시드", true), boss("하드 윌", false), boss("노멀 선택받은 세렌", null)],
    monthly: [boss("하드 검은 마법사", false)],
    epic: [item("하이마운틴", false), item("앵글러 컴퍼니", true)],
  }),
  b: week({ bosses: [boss("하드 루시드", true)], epic: [item("하이마운틴", false)], fetchedAt: now - 3_600_000 }),
  c: week({ guild: [] }),
  d: week({ bosses: [boss("하드 루시드", true)], fetchedAt: before }),
};
const sale = (name: string) => ({ name, price: priceOf(name) });
const ledger: Ledger = {
  "2026-12-17": { a: { fetchedAt: before, sales: [sale("하드 루시드"), sale("하드 윌")], party: { "하드 윌": 2 } } },
  "2026-12-24": {
    a: { fetchedAt: now - 60_000, sales: [sale("하드 루시드")], party: { "하드 윌": 2 } },
    b: { fetchedAt: now - 3_600_000, sales: [sale("하드 루시드")], party: {} },
  },
};
const data: Records = { heroes, weeks, ledger, now };
const tasks = (query: Partial<TaskQuery>) => answerTasks({ tool: "숙제", view: "남은것", week: "이번주", ...query }, data);
const revenue = (query: Partial<RevenueQuery>) => answerRevenue({ tool: "수익", view: "합계", week: "이번주", ...query }, data);
const ids = (list: readonly Hero[]) => list.map(({ id }) => id);

test("남은 숙제는 접속 전과 미조회를 끝난 것으로 세지 않고 에픽은 한 번만 센다", () => {
  const answer = tasks({});
  expect(answer.rows.map((row) => [row.hero.id, row.groups.flatMap((group) => group.items.map((x) => x.name))])).toEqual([
    ["a", ["하드 윌", "노멀 선택받은 세렌", "하드 검은 마법사"]],
  ]);
  expect(answer.epic.map((x) => x.name)).toEqual(["하이마운틴"]);
  expect([ids(answer.finished), ids(answer.away), ids(answer.outdated)]).toEqual([["b"], ["c"], ["d"]]);
  expect(answer.asOf).toBe(now - 3_600_000);
  const board = tasks({ view: "캐릭터별" });
  expect(board.rows.map((row) => [row.hero.id, row.progress.cleared, row.progress.total])).toEqual([["a", 1, 3]]);
  expect([ids(board.finished), ids(board.away), ids(board.outdated)]).toEqual([["b"], ["c"], ["d"]]);
});

test("줄인 이름과 묶음 이름으로 찾고 없으면 없다고 한다", () => {
  const found = (find: string, view: TaskQuery["view"] = "확인") => {
    const { rows, epic, unmatched } = tasks({ view, find });
    return unmatched ? null : [...rows.flatMap((row) => row.groups.flatMap((group) => group.items)), ...epic].map((x) => x.name);
  };
  expect(found("검마")).toEqual(["하드 검은 마법사"]);
  expect(found("세렌")).toEqual(["노멀 선택받은 세렌"]);
  expect(found("하드 루시드")).toEqual(["하드 루시드", "하드 루시드"]);
  expect(found("에픽던전", "남은것")).toEqual(["하이마운틴"]);
  expect(found("길드")).toEqual(["지하 수로", "지하 수로"]);
  expect(found("카링")).toBeNull();
  // 달이 바뀐 뒤의 월간 기록은 이번 달 결과가 아니다
  const turn = { ...data, now: Date.parse("2027-01-02T12:00:00+09:00") };
  const late = { ...turn, weeks: { a: { ...weeks["a"]!, fetchedAt: Date.parse("2026-12-31T12:00:00+09:00") } } };
  expect(answerTasks({ tool: "숙제", view: "확인", week: "이번주", find: "검마" }, late).rows).toEqual([]);
});

test("수익은 화면과 같은 규칙으로 더하고 지난주와 비교한다", () => {
  const lucid = priceOf("하드 루시드")!;
  const will = priceOf("하드 윌")!;
  expect(revenue({})).toMatchObject({ week: "2026-12-24", total: { total: lucid * 2 }, recorded: 2, missing: 2 });
  expect(revenue({ hero: "d" })).toMatchObject({ total: null, missing: 1, asOf: null });
  expect(revenue({ week: "지난주" })).toMatchObject({ week: "2026-12-17", total: { total: lucid + Math.floor(will / 2) } });
  expect(revenue({ view: "비교" }).before).toMatchObject({ week: "2026-12-17", missing: 3 });
  expect(weeksFor({ tool: "수익", view: "비교", week: "이번주" }, now)).toEqual(["2026-12-24", "2026-12-17"]);
  expect(revenue({ find: "세렌" }).ignored).toBe("세렌");
  expect(revenue({ find: "보스" }).ignored).toBeUndefined();
});

test("남은 보스 수익은 파티 인원과 판매 한도를 반영한다", () => {
  const { remaining } = revenue({ view: "남은금액" });
  const share = Math.floor(priceOf("하드 윌")! / 2);
  expect(remaining!.lines.map((line) => [line.name, line.party])).toEqual(
    expect.arrayContaining([["하드 윌", 2], ["노멀 선택받은 세렌", 1]]),
  );
  expect(remaining!.gain).toBe(share + priceOf("노멀 선택받은 세렌")!);
  expect([ids(remaining!.away), ids(remaining!.outdated)]).toEqual([["c"], ["d"]]);
  expect(revenue({ view: "남은금액", hero: "b" }).remaining).toMatchObject({ lines: [], gain: 0 });

  // 이미 90개를 팔았으면 싼 결정 하나를 밀어낸 차액만 늘어난다
  const cheap = { name: "합성 보스", price: 1000 };
  const full: Ledger = { "2026-12-24": { b: { fetchedAt: now, sales: Array.from({ length: 90 }, () => cheap), party: {} } } };
  const one = { a: week({ bosses: [boss("하드 윌", false)] }) };
  expect(remainingSales(full, one, heroes, now).gain).toBe(priceOf("하드 윌")! - 1000);
});

test("AI에는 캐릭터 이름을 번호로 보내고 받은 칸은 목록에 있을 때만 쓴다", () => {
  expect(maskNames("별빛산책이랑 비숍 뭐 남았어", heroes, heroes[0])).toBe("캐릭터1이랑 캐릭터4 뭐 남았어");
  expect(maskNames("본캐 얼마 벌었어", heroes, heroes[0])).toBe("캐릭터1 얼마 벌었어");
  // 같은 직업이 둘이면 누구인지 정하지 않는다
  expect(maskNames("아델 뭐 남았어", heroes)).toBe("아델 뭐 남았어");
  const read = (answer: object) => readRoute({ 도구: "수익", 보기: "합계", 캐릭터: null, 주차: null, 찾기: null, ...answer }, heroes);
  expect(read({})).toEqual({ tool: "수익", query: { tool: "수익", view: "합계", week: "이번주" } });
  expect(read({ 캐릭터: "캐릭터2", 주차: "지난주" })).toEqual({ tool: "수익", query: { tool: "수익", view: "합계", week: "지난주", hero: "b" } });
  expect(read({ 캐릭터: "캐릭터9" })).toMatchObject({ missing: "캐릭터9" });
  expect(read({ 도구: "강화", 보기: null })).toEqual({ tool: "강화" });
  for (const answer of [{ 도구: "삭제" }, { 보기: "전부" }, { 도구: "숙제" }]) expect(read(answer)).toBeNull();
  expect(readRoute(null, heroes)).toBeNull();
  const query: RecordQuery = { tool: "숙제", view: "남은것", week: "이번주", hero: "b" };
  expect(readRoute(JSON.parse(writeRoute(query, heroes)), heroes)).toEqual({ tool: "숙제", query });
  expect(writeRoute(null, heroes)).toContain('"도구":"강화"');
});

test("기록 질문을 잠재능력 단서로 읽지 않는다", () => {
  for (const q of ["이번주 누구누구 아직 안 돌았어?", "나 이번주 얼마 벌었냐", "검마 돌았나?", "지난주는?"]) expect(hasClues(q), q).toBe(false);
  for (const q of ["미트라 얼마", "나 럭30 갈래", "스타포스 얼마"]) expect(hasClues(q), q).toBe(true);
});
