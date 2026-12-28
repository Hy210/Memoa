import { describe, expect, test } from "vitest";
import {
  accountEpic, activeEvents, boardTotals, countdown, eventTitle, formatDay, formatWeek, groupEvents, guildOf, guildTotals, InvalidResponseError, isSunday, keepPast, maxParty, noticeImage, parseEvents, parseHeroes,
  parseSchedule, pendingOf, priceOf, progressOf, recordSales, revenueOf, SALE_LIMIT, salesOf, settle, setParty, sinceUse, weekOf, weeksOf, weekState, withCommas,
  type Done, type TaskItem, type Weekly,
} from "../src/index";
import fixtures from "./fixtures/schedules.json";

const at = (iso: string) => Date.parse(iso);
const RESET = at("2026-12-24T00:00:00+09:00");
const task = (name: string, done: Done): TaskItem => ({ name, status: "", done });
const bosses = (cleared: number, total: number) =>
  Array.from({ length: total }, (_, i) => ({ ...task(`하드 보스${i}`, i < cleared), boss: `보스${i}`, difficulty: "하드" }));
const weekly = (fetchedAt: number, part: Partial<Weekly> = {}): Weekly => ({
  bosses: [], monthly: [], guild: [], quests: [], epic: [], fetchedAt, ...part,
});
const smoke = parseSchedule(fixtures.smoke);

describe("진행률", () => {
  test("12개 완료, 익스트림 몬스터파크와 월간은 주간에 섞이지 않는다", () => {
    const [boss] = fixtures.smoke.boss_contents;
    const full = parseSchedule({
      ...fixtures.smoke,
      boss_contents: [...Array(12).fill(boss), fixtures.smoke.boss_contents[3]],
    });
    expect(progressOf(full.bosses)).toEqual({ cleared: 12, total: 12, unknown: 0, complete: true });
    expect(full.monthly).toHaveLength(1);
    expect(full.quests.some((q) => q.name.includes("몬스터파"))).toBe(false);
  });

  test("접속 전의 빈 응답은 지난주 등록 목록만 남기고 완료로 세지 않는다", () => {
    const last = weekly(RESET - 1, { bosses: bosses(2, 2), guild: [task("[길드] 지하 수로", true)] });
    const blank = weekly(RESET, { epic: [task("악몽선경", false)] });
    const kept = keepPast(blank, last);
    expect(kept.past).toEqual({ week: "2026-12-17", bosses: [0, 1].map((i) => ({ name: `하드 보스${i}`, boss: `보스${i}`, difficulty: "하드" })) });
    expect(weekState(kept, RESET)).toBe("away");
    expect(boardTotals([kept, weekly(RESET, { bosses: bosses(1, 3) })], RESET)).toEqual({ cleared: 1, total: 3, outdated: 0, away: 1 });
    expect(revenueOf(recordSales({}, "a", kept, RESET), weekOf(RESET), "a")?.total).toBe(0);
    // 다시 비어 와도 목록이 이어지고, 접속하면 지난주 목록을 버린다
    expect(keepPast({ ...blank, fetchedAt: RESET + 1 }, kept).past).toEqual(kept.past);
    const played = weekly(RESET + 2, { bosses: bosses(1, 3) });
    expect(keepPast(played, kept)).toBe(played);
    // 같은 주에 받은 목록은 빈 응답으로 지우지 않는다
    expect(keepPast({ ...blank, fetchedAt: RESET + 3 }, played)).toMatchObject({ bosses: played.bosses, fetchedAt: RESET + 3, epic: blank.epic });
    const fallback = { week: "2026-12-17", bosses: [{ name: "하드 윌", boss: "윌", difficulty: "하드" }] };
    expect(keepPast(blank, blank, fallback).past).toEqual(fallback);
    expect(keepPast(blank, undefined)).toBe(blank);
  });

  test("미조회, 0개, 7/8, 8/8, 0/13을 구분한다", () => {
    const state = (c: number, t: number) => weekState(weekly(RESET, { bosses: bosses(c, t), guild: [task("[길드] 지하 수로", null)] }), RESET);
    expect(weekState(undefined, RESET)).toBe("unfetched");
    expect([state(0, 0), state(7, 8), state(8, 8), state(0, 13)]).toEqual(["empty", "partial", "complete", "partial"]);
    expect(progressOf(bosses(0, 13)).total).toBe(13);
  });

  test("true, 문자열 false, 누락은 1/3이고 미확인도 남은 항목이다", () => {
    const { bosses: list } = parseSchedule(fixtures.flags);
    expect(progressOf(list)).toEqual({ cleared: 1, total: 3, unknown: 1, complete: false });
    expect(pendingOf(list).map((b) => b.name)).toEqual(["이지 데미안", "mystery 윌"]);
  });
});

test("보스 통합 합계는 이번 주 기록만 더하고 미조회와 지난 주를 따로 센다", () => {
  const records = [
    weekly(RESET, { bosses: bosses(4, 12) }), weekly(RESET, { bosses: bosses(8, 8) }), weekly(RESET),
    weekly(RESET - 1, { bosses: bosses(6, 6) }), undefined,
  ];
  expect(boardTotals(records, RESET)).toEqual({ cleared: 12, total: 20, outdated: 2, away: 1 });
});

test("검은 마법사는 미완료, 확인 필요, 완료를 구분하고 응답에 없으면 만들지 않는다", () => {
  const mage = (key: keyof typeof fixtures) => parseSchedule(fixtures[key]).monthly.map((m) => [m.name, m.done]);
  expect(mage("mageIncomplete")).toEqual([["검은 마법사", false]]);
  expect(mage("mageUnknown")).toEqual([["검은 마법사", null]]);
  expect(mage("mageUnregisteredClear")).toEqual([["익스트림 검은 마법사", true]]);
  expect(mage("empty")).toEqual([]);
  expect(smoke.monthly[0]).toMatchObject({ difficulty: "하드", boss: "검은 마법사", done: true });
});

test("에픽은 미등록도 표시하고 5만 완료, 이번 주 최신값을 쓴다", () => {
  expect(smoke.epic.map((e) => e.done)).toEqual([true, false, false, null]);
  const epic = (time: number, count: number) => weekly(time, {
    epic: parseSchedule({ boss_contents: [], weekly_contents: [{ content_name: "에픽 던전 : 악몽선경", now_count: count }] }).epic,
  });
  const old = epic(RESET - 1, 5);
  const first = epic(RESET, 0);
  const recent = epic(RESET + 60_000, 2);
  for (const records of [[old, first, recent], [recent, first, old]])
    expect(accountEpic(records, RESET + 120_000).map((e) => e.status)).toEqual(["2/5 · 진행 중"]);
  expect(accountEpic([old], RESET)).toEqual([]);
});

test("플래그, 수로, 퀘스트 상태", () => {
  expect(smoke.guild.map((g) => [g.status, g.done])).toEqual([
    ["완주 · 1,000점", true], ["미완료", false], ["기록 없음", null], ["123,456점", true], ["확인 필요", null], ["7 / 10", false],
  ]);
  expect(smoke.quests.map((q) => [q.status, q.done])).toEqual([
    ["완료", true], ["진행 중", false], ["확인 필요", null], ["3 / 3", true], ["1,200 점/회", null],
  ]);
});

test("길드 비교는 세 콘텐츠를 이름으로 찾고 이번 주 기록만 센다", () => {
  const guild = (flag: number, culvert: number, mission: number) => parseSchedule({
    boss_contents: [],
    weekly_contents: [
      { content_name: "[길드] 지하 수로", now_count: culvert },
      { content_name: "[길드] 플래그 레이스", now_count: flag },
      { content_name: "[길드] 주간 미션 포인트", now_count: mission, max_count: 10 },
    ],
  }).guild;
  const records = [
    weekly(RESET, { guild: guild(1000, 0, 10) }), weekly(RESET, { guild: guild(0, 500, 3) }), weekly(RESET),
    weekly(RESET - 1, { guild: guild(1000, 500, 10) }), undefined,
  ];
  expect(guildOf(records[0]).flag?.status).toBe("완주 · 1,000점");
  expect(guildOf(records[2])).toEqual({ flag: undefined, culvert: undefined, mission: undefined });
  expect(guildTotals(records, RESET)).toEqual({
    // 수로 0점은 미참여로 단정하지 않으므로 pending이 아니라 unknown이다
    flag: { done: 1, pending: 1, unknown: 0 },
    culvert: { done: 1, pending: 0, unknown: 1 },
    mission: { done: 1, pending: 1, unknown: 0 },
  });
});

describe("주차 전환", () => {
  test("목요일 0시 KST가 경계다", () => {
    expect([weekOf(RESET - 1), weekOf(RESET), weekOf(RESET + 7 * 86_400_000 - 1)]).toEqual(["2026-12-17", "2026-12-24", "2026-12-24"]);
  });
  test("지난 주 완료 기록은 왕관이 되지 않고 수익도 새 주에 섞이지 않는다", () => {
    const record = weekly(RESET - 1, { bosses: bosses(8, 8) });
    expect(weekState(record, RESET - 1)).toBe("complete");
    expect(weekState(record, RESET)).toBe("stale");
    const ledger = recordSales({}, "a", record, RESET - 1);
    expect(revenueOf(ledger, weekOf(RESET), "a")).toBeNull();
    expect(recordSales({}, "a", record, RESET)).toEqual({});
  });
});

describe("결정 수익", () => {
  const hero = (id: string, world: string, account = 0) => ({ id, name: id, world, job: "팬텀", level: 260, account });
  const WEEK = weekOf(RESET);
  const clear = (...names: string[]) => names.map((n) => task(n, true));
  const save = (names: string[], time = RESET, ledger = {}, price = priceOf) =>
    recordSales(ledger, "a", { fetchedAt: time, bosses: clear(...names) }, time, price);

  test("파티 분배와 인원은 재조회와 일시 누락 뒤에도 유지되고 중복되지 않는다", () => {
    let ledger = setParty(save(["하드 스우", "하드 스우"]), WEEK, "a", "하드 스우", 2);
    expect(revenueOf(ledger, WEEK, "a")?.total).toBe(24_450_000);
    ledger = save(["하드 스우"], RESET + 1, ledger);
    expect(revenueOf(ledger, WEEK, "a")?.total).toBe(24_450_000);
    ledger = save([], RESET + 2, ledger);
    expect(revenueOf(ledger, WEEK, "a")?.total).toBe(0);
    ledger = save(["하드 스우"], RESET + 3, ledger);
    expect(revenueOf(ledger, WEEK, "a")?.total).toBe(24_450_000);
  });
  test("32비트를 넘는 가격, 미확인과 0원, 참고가를 구분한다", () => {
    const ledger = save(["익스트림 발드릭스", "노멀 모르는보스", "노멀 시즌 보스 힐데"]);
    expect(revenueOf(ledger, WEEK, "a")).toEqual({ total: 9_600_000_000, unknown: 1, reference: 1, over: 0 });
    expect([priceOf("노멀 모르는보스"), priceOf("노멀 시즌 보스 힐데")]).toEqual([null, 0]);
  });
  test("새 주는 가장 최근 기록의 인원을 이어받고 과거 주차는 그대로다", () => {
    const week = 7 * 86_400_000;
    const first = setParty(save(["하드 스우"]), WEEK, "a", "하드 스우", 2);
    // 한 주를 쉬고, 그 주에 보스를 잡지 않았어도 이어진다
    const second = save([], RESET + 2 * week, first);
    let third = save(["하드 스우"], RESET + 3 * week, second);
    const last = weekOf(RESET + 3 * week);
    expect(salesOf(third, last, "a")[0]?.party).toBe(2);
    third = save(["하드 스우"], RESET + 3 * week + 1, setParty(third, last, "a", "하드 스우", 1));
    expect(salesOf(third, last, "a")[0]?.party).toBe(1);
    expect(third[WEEK]).toBe(first[WEEK]);
    const other = recordSales(first, "b", { fetchedAt: RESET + week, bosses: clear("하드 스우") }, RESET + week);
    expect(salesOf(other, weekOf(RESET + week), "b")[0]?.party).toBe(1);
  });
  test("판매 한도를 넘으면 분배 후 금액이 큰 결정부터 세고 메이플ID와 챌린저스는 따로 센다", () => {
    const sale = (name: string, price: number | null) => ({ name, price });
    const entry = (sales: { name: string; price: number | null }[], party = {}) => ({ fetchedAt: RESET, sales, party });
    const cheap = Array.from({ length: SALE_LIMIT - 1 }, (_, i) => sale(`하드 보스${i}`, 100));
    const heroes = [hero("a", "루나"), hero("b", "스카니아"), hero("c", "챌린저스2"), hero("d", "루나", 1)];
    const records = {
      a: entry(cheap),
      b: entry([sale("하드 파티", 120), sale("하드 단독", 110), sale("노멀 모름", null), sale("노멀 시즌 보스 힐데", 0)], { "하드 파티": 2 }),
      c: entry([sale("하드 파티", 10)]),
      d: entry([sale("하드 파티", 10)]),
    };
    const result = settle({ [WEEK]: records }, WEEK, heroes);
    // 120을 2인이 나눈 60이 가장 싸므로 빠진다
    expect(result.heroes.b?.lines.map((line) => line.over)).toEqual([true, false, false, false]);
    expect(result.heroes.b?.revenue).toEqual({ total: 110, unknown: 1, reference: 0, over: 1 });
    expect(result.total).toEqual({ total: 8900 + 110 + 20, unknown: 1, reference: 0, over: 1, recorded: 4 });
    expect(result.quotas).toEqual([
      { account: 0, group: "일반", count: 91 }, { account: 0, group: "챌린저스", count: 1 }, { account: 1, group: "일반", count: 1 },
    ]);
    // 메이플ID 단위로 바뀌기 전 주차에는 적용하지 않는다
    expect(settle({ "2026-11-12": records }, "2026-11-12", heroes)).toMatchObject({ total: { over: 0 }, quotas: [] });
  });
  test("가격이 바뀌어도 과거 주차와 더 최신인 기록은 그대로다", () => {
    const before = save(["하드 스우"]);
    const next = RESET + 7 * 86_400_000;
    const after = save(["하드 스우"], next, before, () => 1);
    expect(after[WEEK]).toBe(before[WEEK]);
    expect(revenueOf(after, weekOf(next), "a")?.total).toBe(1);
    const late = recordSales(before, "a", { fetchedAt: RESET - 1, bosses: [] }, next);
    expect(late).toBe(before);
    const newer = save(["하드 스우"], RESET + 10);
    expect(recordSales(newer, "a", { fetchedAt: RESET + 5, bosses: [] }, RESET + 20)).toBe(newer);
  });
  test("보스별 내역과 합계가 일치하고 기록 없는 캐릭터는 인원에서 뺀다", () => {
    let ledger = save(["하드 스우", "익스트림 림보", "노멀 모르는보스"]);
    ledger = recordSales(ledger, "b", { fetchedAt: RESET, bosses: clear("하드 스우") }, RESET);
    ledger = setParty(setParty(ledger, WEEK, "a", "익스트림 림보", 3), WEEK, "b", "하드 스우", 2);
    expect(salesOf(ledger, WEEK, "a").map((s) => [s.difficulty, s.boss, s.party, s.maxParty, s.reference, s.share])).toEqual([
      ["하드", "스우", 1, 2, false, 48_900_000], ["익스트림", "림보", 3, 3, true, 2_500_000_000], ["노멀", "모르는보스", 1, 6, false, null],
    ]);
    expect(settle(ledger, WEEK, ["a", "b", "c"].map((id) => hero(id, "루나"))).total).toEqual({ total: 2_573_350_000, unknown: 1, reference: 1, over: 0, recorded: 2 });
    expect(salesOf(ledger, WEEK, "c")).toEqual([]);
  });
  test("주차 목록은 이번 주를 포함해 최신순이고 해를 넘긴 기간도 표시한다", () => {
    const ledger = save(["하드 스우"]);
    expect(weeksOf(ledger, RESET + 7 * 86_400_000)).toEqual(["2026-12-31", "2026-12-24"]);
    expect(weeksOf(ledger, RESET - 1)).toEqual(["2026-12-17"]);
    expect(formatWeek("2026-12-31")).toBe("2026.12.31 ~ 01.06");
  });
  test("파티 상한", () => {
    expect(["하드 스우", "노멀 찬란한 흉성", "하드 루시드"].map(maxParty)).toEqual([2, 3, 6]);
    expect(() => setParty(save(["하드 스우"]), WEEK, "a", "하드 스우", 3)).toThrow(RangeError);
  });
});

test("이벤트 표기, 정렬, 경계", () => {
  const list = parseEvents({ event_notice: [
    { notice_id: 2, title: "스페셜 썬데이 메이플", url: "", date_event_start: "2026-12-01T00:00+09:00", date_event_end: "2026-12-25T00:00+09:00" },
    { notice_id: 1, title: "선데이메이플", url: "", date_event_start: "2026-12-01T00:00+09:00", date_event_end: "2026-12-24T00:00+09:00" },
  ] });
  const [early, late] = list as [typeof list[0], typeof list[0]];
  expect(list.map((n) => n.id)).toEqual([1, 2]);
  expect(list.every(isSunday)).toBe(true);
  expect(activeEvents(list, RESET).map((n) => n.id)).toEqual([2]);
  expect(countdown(early, early.end)).toBe("종료");
  expect(countdown(late, late.end - 15 * 86_400_000)).toBe("2주 1일 남음");
  expect(countdown(late, late.end - 59_000)).toBe("1분 미만 남음");
  expect(countdown(late, late.start - 3_600_000)).toBe("1시간 0분 후 시작");
});

test("이벤트 제목을 분류와 이름으로 나누고 끝나는 시각으로 묶는다", () => {
  expect(eventTitle("[이벤트 샵] - 교역 주화 상점& 아르크스의 보안관")).toEqual({ category: "이벤트 샵", name: "교역 주화 상점 & 아르크스의 보안관" });
  expect(eventTitle("버닝 BEYOND MAX")).toEqual({ category: null, name: "버닝 BEYOND MAX" });
  const DAY = 86_400_000;
  const notice = (id: number, start: number, end: number) => ({ id, title: "", url: "", start, end });
  const list = [notice(1, 0, RESET + 9 * DAY), notice(2, 0, RESET + DAY), notice(3, 0, RESET + 9 * DAY), notice(4, RESET + DAY, RESET + 2 * DAY), notice(5, 0, RESET)];
  expect(groupEvents(list, RESET).map((g) => [g.upcoming, g.items.map((n) => n.id)])).toEqual([[false, [2]], [false, [1, 3]], [true, [4]]]);
  // 12월 24일 0시에 끝나면 23일까지다
  expect([formatDay(RESET), formatDay(RESET, true), formatDay(RESET - 60_000, true)]).toEqual(["12월 24일 (목)", "12월 23일 (수)", "12월 23일 (수)"]);
});

test("필수 배열이나 값이 없으면 빈 결과가 아니라 오류다", () => {
  expect(() => parseSchedule({ boss_contents: [] })).toThrow(InvalidResponseError);
  expect(() => parseSchedule(null)).toThrow(InvalidResponseError);
  expect(() => parseEvents({ event_notice: [{ notice_id: 1 }] })).toThrow(InvalidResponseError);
  expect(() => parseHeroes({}, String)).toThrow(InvalidResponseError);
  const roster = { account_list: [{ character_list: [
    { ocid: "x", character_name: "꽃", character_level: 200 }, { ocid: "y", character_name: "별", character_level: 280 }, { character_name: "식별자 없음" },
  ] }] };
  expect(parseHeroes(roster, (id) => `hero-${id}`).map((h) => h.id)).toEqual(["hero-y", "hero-x"]);
});

test("쉼표 표기는 toLocaleString과 같다", () => {
  for (const value of [0, 7, 999, 1000, 48_210, 123_456, 1_000_000, 9_600_000_000, -1234, -999]) expect(withCommas(value)).toBe(value.toLocaleString("en-US"));
});

test("공지 본문에서 넥슨 주소의 첫 그림만 고른다", () => {
  const image = (contents: string) => noticeImage({ contents });
  expect(image('<p>안내</p><img alt="" src="https://lwi.nexon.com/a.png?x=1&amp;y=2" style=""><img src="https://lwi.nexon.com/b.png">'))
    .toBe("https://lwi.nexon.com/a.png?x=1&y=2");
  expect(image('<img src="https://nexon.com.example.com/a.png"><img src="http://lwi.nexon.com/a.png"><img src="/a.png">')).toBeNull();
  expect(image("글자만 있는 공지")).toBeNull();
  expect(() => noticeImage({})).toThrow(InvalidResponseError);
});

test("마지막 사용은 한 시간 단위까지만 나눈다", () => {
  const HOUR = 3_600_000;
  const cases: [number, string][] = [[-5, "1시간 이내"], [HOUR - 1, "1시간 이내"], [HOUR, "1시간 전"], [24 * HOUR - 1, "23시간 전"], [24 * HOUR, "1일 전"], [29.5 * 24 * HOUR, "29일 전"]];
  for (const [passed, text] of cases) expect(sinceUse(0, passed)).toBe(text);
});
