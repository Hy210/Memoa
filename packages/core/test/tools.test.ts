import { expect, test } from "vitest";
import { eventsReady, isNickname, parseGear, parsePower, parseProfile, type Hero, type Notice } from "../src";
import { answerEvents, checkName, fillItem, interpretAll, joinAnswer, splitSides, starEquipment, takeCube, takeGrade, tidy, gearBlock, interpret, mentionsWorn, namedEquipment, readRoute, toEquipment, withoutCall, withoutStars, wornItems, writeRoute, type StarQuery } from "../src/assistant";

const row = (slot: string, name: string, level: number, star: number, more = {}) => ({
  item_equipment_slot: slot, item_equipment_part: slot, item_name: name, item_icon: "https://open.api.nexon.com/static/maplestory/item/icon/A",
  item_base_option: { base_equipment_level: level }, starforce: String(star), starforce_scroll_flag: "미사용",
  potential_option_grade: "레전드리", potential_option_1: "공격력 +12%", potential_option_2: "공격력 +9%", potential_option_3: null, ...more,
});
const gear = parseGear({
  item_equipment: [
    row("무기", "제네시스 카드", 200, 22, { item_equipment_part: "카드" }),
    row("모자", "에테르넬 시프반다나", 250, 17),
    row("신발", "아케인셰이드 시프슈즈", 200, 18, { item_icon: "https://example.com/x.png" }),
    row("반지1", "거대한 공포", 200, 17),
    row("반지2", "가디언 엔젤 링", 160, 12),
    row("보조무기", "헤르메스 카르트", 100, 0, { item_equipment_part: "카르트" }),
    row("훈장", "합성 훈장", 0, 0, { potential_option_grade: null }),
    row("망토", "합성 망토", 150, 12, { starforce_scroll_flag: "사용" }),
  ],
});
const slots = (list: { slot: string }[]) => list.map(({ slot }) => slot);

test("착용 장비 응답을 읽고 넥슨이 아닌 그림은 버린다", () => {
  expect(gear[0]).toMatchObject({ slot: "무기", level: 200, star: 22, scroll: false, potential: { grade: "레전드리", lines: ["공격력 +12%", "공격력 +9%"] }, additional: null });
  expect(gear[2]!.icon).toBeNull();
  expect(gear[6]!.potential).toBeNull();
  expect(() => parseGear({})).toThrow();
  expect(parsePower({ final_stat: [{ stat_name: "전투력", stat_value: "123456789" }] })).toBe(123456789);
  expect(parsePower({ final_stat: [] })).toBeNull();
  expect(parseProfile({ character_name: "예시", world_name: "루나", character_class: "팬텀", character_level: 280, character_guild_name: null })).toEqual({ name: "예시", world: "루나", job: "팬텀", level: 280, guild: null });
  expect(["푸른노을", "AbC12", "a", "이름 띄움", "<b>"].map(isNickname)).toEqual([true, true, false, false, false]);
});

test("장비 옵션을 출처별로 나누고 없는 값은 만들지 않는다", () => {
  const [item] = parseGear({
    item_equipment: [
      row("신발", "합성 신발", 200, 17, {
        item_total_option: { str: "0", luk: "213", attack_power: "41", all_stat: "6", max_hp: "없음" },
        item_base_option: { base_equipment_level: 200, luk: "40", attack_power: "9", all_stat: "0" },
        item_add_option: { luk: "60", all_stat: "6" },
        item_etc_option: { luk: "57" },
        item_starforce_option: { luk: "56", attack_power: "32" },
        scroll_upgrade: "8", scroll_upgradeable_count: "0", cuttable_count: "5", soul_name: null,
        item_exceptional_option: { exceptional_upgrade: 1 }, special_ring_level: 0, date_expire: null,
      }),
    ],
  });
  expect(item!.stats).toEqual([
    { name: "LUK", percent: false, total: 213, base: 40, added: 60, scroll: 57, star: 56 },
    { name: "공격력", percent: false, total: 41, base: 9, added: 0, scroll: 0, star: 32 },
    { name: "올스탯", percent: true, total: 6, base: 0, added: 6, scroll: 0, star: 0 },
  ]);
  expect(item).toMatchObject({ upgraded: 8, upgradable: 0, cuts: 5, soul: null, exceptional: 1, ring: 0, expires: null });
  const [bare] = parseGear({ item_equipment: [row("훈장", "합성 훈장", 0, 0, { cuttable_count: "255", soul_name: "위대한 합성의 소울", soul_option: "공격력 +3%" })] });
  expect(bare).toMatchObject({ stats: [], cuts: null, soul: { name: "위대한 합성의 소울", option: "공격력 +3%" } });
});

test("말한 장비를 착용 장비와 목록에서 찾는다", () => {
  expect(slots(wornItems(gear, "지금 낀 무기"))).toEqual(["무기"]);
  expect(slots(wornItems(gear, "거공"))).toEqual(["반지1"]);
  expect(slots(wornItems(gear, "반지"))).toEqual(["반지1", "반지2"]);
  expect(slots(wornItems(gear, "앜신"))).toEqual(["신발"]);
  expect(slots(wornItems(gear, "에테 모자"))).toEqual(["모자"]);
  expect(wornItems(gear, "앜장")).toEqual([]);
  expect(namedEquipment("앜모")).toMatchObject({ name: "아케인셰이드 모자", table: "6-200" });
  expect(namedEquipment("앱솔 신발")).toMatchObject({ name: "앱솔랩스 신발", table: "10-160" });
  expect(namedEquipment("160제 벨트")!.table).toBe("13-160");
  expect(namedEquipment("아무거나")).toBeNull();
  expect(toEquipment(gear[1]!)!.name).toBe("에테르넬 모자");
  expect(toEquipment(gear[6]!)).toBeNull();
  expect(gear.map((x) => gearBlock(x) === null)).toEqual([false, true, true, true, true, false, false, false]);
});

test("낀 장비로 물은 잠재능력은 실제 장비로 바꿔 읽는다", () => {
  expect(mentionsWorn("지금 낀 무기 공30 얼마")).toBe(true);
  expect(mentionsWorn("미트라 공30")).toBe(false);
  const reply = interpret(fillItem("지금 낀 모자 쿨4초", gear, null).text);
  expect(reply.kind === "plans" && reply.plans[0]!.item.name).toBe("에테르넬 모자");
  expect(fillItem("지금 낀 벨트 힘30", gear, null).text).toBe("지금 낀 벨트 힘30");
  expect(withoutStars("에테 장갑 쌍크에 18성이면 총 얼마")).toBe("에테 장갑 쌍크 총 얼마");
  expect(withoutStars("에테 모자 쿨4초랑 22성 다 하면 얼마")).toBe("에테 모자 쿨4초 다 하면 얼마");
  expect(withoutStars("앜장 쌍크 17에서 22성까지 노작 5억")).toBe("앜장 쌍크");
  const both = interpret(withoutStars("앜장 22성이랑 쌍크 얼마"));
  expect(both.kind === "plans" && both.plans[0]!.goals[0]![0]).toMatchObject({ stat: "크", value: 2 });
});

test("이벤트는 기간으로 나누고 썬데이는 가장 가까운 것을 고른다", () => {
  const now = Date.parse("2026-12-27T12:00:00+09:00");
  const DAY = 86_400_000;
  const notice = (id: number, title: string, start: number, end: number): Notice => ({ id, title, url: "", start: now + start * DAY, end: now + end * DAY });
  const list = [notice(1, "[출석] - 가까운 마감", -5, 3), notice(2, "먼 마감", -5, 30), notice(3, "시작 전", 2, 5), notice(4, "썬데이 메이플", 6.5, 7.4), notice(5, "스페셜 썬데이 메이플", -0.5, 0.4), notice(6, "끝남", -9, -1)];
  const got = (view: "마감" | "진행중" | "예정" | "찾기", find?: string) => answerEvents({ tool: "이벤트", view, find }, list, now).groups.flatMap((g) => g.items.map((x) => x.id));
  expect(got("마감")).toEqual([5, 1]);
  expect(got("진행중")).toEqual([5, 1, 2]);
  expect(got("예정")).toEqual([3, 4]);
  expect(got("찾기", "먼 마감")).toEqual([2]);
  expect(answerEvents({ tool: "이벤트", view: "찾기", find: "선데이" }, list, now).sunday!.id).toBe(5);
  expect([null, now - 3_600_000, now - 7 * 3_600_000, now - DAY].map((at) => eventsReady(at, now))).toEqual([false, true, false, false]);
});

test("확장한 도구의 칸도 정해진 값만 받는다", () => {
  const heroes: Hero[] = [{ id: "a", name: "별빛산책", world: "루나", job: "팬텀", level: 280, account: 0 }];
  const read = (answer: object) => readRoute(answer, heroes);
  expect(read({ 도구: "정보", 보기: "전투력", 캐릭터: "푸른노을" })).toEqual({ tool: "정보", query: { tool: "정보", view: "전투력", name: "푸른노을" } });
  expect(read({ 도구: "정보", 보기: "전투력", 캐릭터: "캐릭터1" })).toMatchObject({ query: { hero: "a" } });
  expect(read({ 도구: "정보", 보기: "전투력", 캐릭터: "닉네임 모아" })).toMatchObject({ query: { name: "모아" } });
  expect(read({ 도구: "정보", 보기: "장비", 캐릭터: "푸른노을", 찾기: null, 장비: "무기" })).toEqual({ tool: "정보", query: { tool: "정보", view: "장비", name: "푸른노을", find: "무기" } });
  expect(read({ 도구: "정보", 보기: "전투력", 캐릭터: "이름 띄움" })).toMatchObject({ missing: "이름 띄움" });
  const star: StarQuery = { tool: "스타포스", view: "비용", item: "앜망토", from: 18, to: 21, spare: 7e8 };
  expect(read({ 도구: "스타포스", 보기: "비용", 장비: "앜망토", 시작: 18, 목표: 21, 노작: "7억", 예산: null })).toEqual({ tool: "스타포스", query: star });
  expect(read({ 도구: "스타포스", 보기: "비용", 장비: "앜망토", 시작: -1, 목표: 99, 노작: "많이" })).toEqual({ tool: "스타포스", query: { tool: "스타포스", view: "비용", item: "앜망토" } });
  expect(read({ 도구: "함께", 장비: "에테 장갑", 목표: 18 })).toEqual({ tool: "함께", query: { tool: "스타포스", view: "비용", item: "에테 장갑", to: 18 } });
  expect(read(JSON.parse(writeRoute(star, heroes)))).toEqual({ tool: "스타포스", query: star });
  expect(read({ 도구: "이벤트", 보기: "찾기", 찾기: "썬데이" })).toEqual({ tool: "이벤트", query: { tool: "이벤트", view: "찾기", find: "썬데이" } });
  expect(read({ 도구: "이벤트", 보기: "전부" })).toBeNull();
});

test("이름을 부르는 말만 빼고 질문을 읽는다", () => {
  for (const call of ["모아야, ", "모아야 ", "모아 ", "안녕 모아야! ", "모아님~ "]) expect(withoutCall(call + "이번 주 뭐 남았어?"), call).toBe("이번 주 뭐 남았어?");
  for (const question of ["모아야 할 돈이 얼마야", "모아야 돼?", "모아둔 메소로 미트라 공30", "미트라 공30 얼마 모아야됨?", "모아야"]) expect(withoutCall(question), question).toBe(question);
});

test("닉네임은 질문에 근거가 있을 때만 쓰고 도우미 이름과 구분한다", () => {
  const star = (name?: string): StarQuery => ({ tool: "스타포스", view: "비용", item: "뚝배기", to: 25, ...(name && { name }) });
  const name = (said: string, question: string, before?: StarQuery) => checkName(star(said), question, before).name;
  // 앞에서 도우미를 불렀어도 내 장비를 물으면 내 캐릭터다
  expect(checkName(star("모아"), "내 뚝배기 25성 기댓값좀", star("모아"))).toEqual(star());
  for (const question of ["모아 전투력", "모아야 뚝배기 25성", "모아 뚝배기 25성 얼마", "뚝배기 얼마야 모아야"]) expect(name("모아", question), question).toBeUndefined();
  for (const question of ["닉네임 모아 전투력", "닉네임이 모아인 사람 무기", "모아라는 유저 장비", "캐릭터 모아 뚝배기 25성", "‘모아’ 유저 전투력"]) expect(name("모아", question), question).toBe("모아");
  // 다른 닉네임은 질문에 적혀 있거나 이어진 질문일 때만 쓴다
  expect(name("푸른노을", "푸른 노을 무기 보여줘")).toBe("푸른노을");
  expect(name("푸른노을", "장비는?", star("푸른노을"))).toBe("푸른노을");
  expect(name("푸른노을", "내 장비는?", star("푸른노을"))).toBeUndefined();
  expect(name("푸른노을", "내일 끝나는 거 말고 무기는?", star("푸른노을"))).toBe("푸른노을");
  expect(name("지어낸이름", "신발 22성 얼마")).toBeUndefined();
  expect(checkName({ tool: "숙제", view: "남은것", week: "이번주" }, "뭐 남았어")).toEqual({ tool: "숙제", view: "남은것", week: "이번주" });
});

test("스타포스 다음에 장비 없이 물은 잠재능력도 읽는다", () => {
  const hat = starEquipment("뚝배기", gear);
  expect(hat!.name).toBe("에테르넬 모자");
  expect(starEquipment("@신발", gear)!.name).toBe("아케인셰이드 신발");
  expect(starEquipment("#거대한 공포", [])!.name).toBe("거대한 공포");
  const read = (question: string, before = hat) => {
    const reply = interpretAll(fillItem(tidy(question), gear, before).text);
    return reply.kind === "plans"
      ? reply.plans.map(({ item, additional, goals }) => [
          item.name,
          additional ? "에디" : "윗잠",
          goals[0]![0]!.stat,
          goals[0]![0]!.value,
        ])
      : reply.kind;
  };
  // 실제로 못 읽었던 두 질문
  expect(read("윗잠 4초 에디1초 기댓값은?")).toEqual([
    ["에테르넬 모자", "윗잠", "쿨", 4],
    ["에테르넬 모자", "에디", "쿨", 1],
  ]);
  expect(read("저거 내 뚝배기 윗잠 4초는?", null)).toEqual([["에테르넬 모자", "윗잠", "쿨", 4]]);
  expect(read("뚝배기 쿨 4초")).toEqual([["에테르넬 모자", "윗잠", "쿨", 4]]);
  expect(read("에디 럭 14퍼")).toEqual([["에테르넬 모자", "에디", "럭", 14]]);
  expect(read("거공 윗잠 쌍드랑 에디 럭14")).toEqual([
    ["거대한 공포", "윗잠", "드", 2],
    ["거대한 공포", "에디", "럭", 14],
  ]);
  // 다른 부위를 말하면 직전 장비로 채우지 않는다
  expect(fillItem("장갑 쌍크", gear, hat).text).toBe("장갑 쌍크");
  expect(splitSides("에디 말고 윗잠 공30")).toBeNull();
  expect(splitSides("윗잠 에디 둘 다")).toBeNull();
  expect(tidy("10초 뒤에")).toBe("10초 뒤에");
  expect(tidy("쿨뚝 4초")).toBe("쿨뚝 4초");
  expect(["내일 끝나는 이벤트", "안내 좀", "내 모자", "저거 내 모자"].map(mentionsWorn)).toEqual([
    false,
    false,
    true,
    true,
  ]);
});

test("착용한 장비와 지금 등급으로 등업과 3줄 비용을 함께 읽는다", () => {
  const worn = (slot: string, name: string, level: number, main: string | null, additional: string | null = null) =>
    ({ ...gear[0]!, slot, kind: slot, name, level, potential: main ? { grade: main, lines: [] } : null, additional: additional ? { grade: additional, lines: [] } : null });
  const mine = [
    worn("보조무기", "합성 매그넘", 100, "유니크", "에픽"), worn("무기", "합성 피스톨", 200, "레전드리"), worn("엠블렘", "합성 엠블렘", 200, "에픽"),
    worn("반지1", "합성 링", 200, "유니크"), worn("반지2", "다른 합성 링", 200, "유니크"), worn("신발", "합성 신발", 200, null),
  ];
  const read = (question: string, magic = false) => {
    const { text, worn: used } = fillItem(question, mine, null, magic);
    const grade = takeGrade(takeCube(withoutCall(text)).text);
    const reply = grade.kind === "plans" || grade.kind === "ask" ? grade : interpretAll(tidy(grade.kind === "rest" ? grade.text : text));
    if (reply.kind !== "plans") return reply.kind === "ask" ? reply.message : reply.kind;
    const [plan] = reply.plans;
    const { start, miracle } = grade.kind === "rest" ? grade : plan!;
    return [used?.name, plan!.item.name, plan!.additional ? "에디" : "윗잠", plan!.goals.flat().map((g) => g.stat + g.value).join() || "등업", start, !!miracle];
  };
  const asked = "미라클 기준 보조 등업 비용과, 윗잠 레전 3줄 기댓값";
  const right = ["합성 매그넘", "100제 보조무기", "윗잠", "공보3", "유니크", true];
  // 신고된 대화
  expect(read(asked)).toEqual(right);
  expect(read(joinAnswer(asked, "지금 내가 착용중인거")!)).toEqual(right);
  expect(read(joinAnswer(asked, "아니 내 보조무기")!)).toEqual(right);
  expect(read(joinAnswer(asked, "유니크")!)).toEqual(right);
  expect(read("보조 등업 비용")).toEqual(["합성 매그넘", "100제 보조무기", "윗잠", "등업", "유니크", false]);
  expect(read("내 보조 에디 등업")).toEqual(["합성 매그넘", "100제 보조무기", "에디", "등업", "에픽", false]);
  expect(read("내 보조 레전 보보공")).toEqual(["합성 매그넘", "100제 보조무기", "윗잠", "보2,공1", "유니크", false]);
  expect(read("내 보조 방무 없는 세줄", true)).toEqual(["합성 매그넘", "100제 보조무기", "윗잠", "마보3", "유니크", false]);
  expect(read("엠블렘 3줄")).toEqual(["합성 엠블렘", "200제 엠블렘", "윗잠", "공3", "에픽", false]);
  // 말한 등급이 먼저다. 레전드리면 옵션만 계산한다
  expect(read("에픽에서 보조 유효 3줄")).toEqual(["합성 매그넘", "100제 보조무기", "윗잠", "공보3", "에픽", false]);
  expect(read("내 무기 등업이랑 3줄")).toEqual(["합성 피스톨", "200제 무기", "윗잠", "공보3", undefined, false]);
  expect(read("내 무기 등업 비용")).toContain("이미 레전드리");
  // 알 수 없으면 되묻고, 읽지 못한 옵션을 빼고 답하지 않는다
  expect(read("신발 등업 비용")).toContain("지금 등급이 무엇인가요");
  expect(read("반지 드메")).toContain("어느 장비인가요");
  expect(read("유니크에서 200제 신발 등업이랑 3줄")).toContain("옵션 목표를 읽지 못했어요");
  for (const other of ["이번 주 숙제", "내 전투력", "보조 보보공", "고마워"]) expect(joinAnswer(asked, other), other).toBeNull();
});
