import { test, expect } from "@playwright/test";

const now = Date.parse("2026-12-23T10:00:00+09:00");
const dashboard = {
  now,
  source: "nexon",
  connected: true,
  heroes: [{ id: "h", name: "별빛산책", world: "루나", job: "팬텀", level: 280 }],
  tracked: ["h"],
  weeks: {},
  events: [],
  eventsAt: null,
  ledger: {},
  archive: ["2026-11-12"],
};
const guild = {
  world: "루나",
  name: "아침숲",
  date: "2026-12-23",
  rank: 138,
  rankedGuilds: null,
  flag: 8000,
  culvert: 54320,
};

test.beforeEach(async ({ page }) => {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "127.0.0.1") return route.abort();
    if (url.pathname === "/api/dashboard") return route.fulfill({ json: dashboard });
    if (url.pathname === "/api/guild") return route.fulfill({ json: guild });
    if (url.pathname === "/api/auth/status") return route.fulfill({ json: { started: false, keyEntry: true } });
    return url.pathname.startsWith("/api/") ? route.abort() : route.continue();
  });
});

test("점수 먼저 표시, 월드 순위 반영, 탭 전환과 입력 보존", async ({ page }) => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let calls = 0;
  await page.route("**/api/guild/population", async (route) => {
    calls++;
    await gate;
    await route.fulfill({ json: { total: 2100, pending: false } });
  });
  await page.goto("/#/guild");
  await expect(page.locator(".guild-rows")).toBeVisible();
  expect(calls).toBe(0);
  await page.getByRole("button", { name: "길드 현황" }).click();
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "8000");
  await expect(page.locator(".noble-total strong")).toHaveText("31 SP");
  await page.locator(".mission-max").click();
  release();
  await expect(page.locator(".water-rank b")).toHaveText("상위 6.57%");
  await expect(page.locator(".noble-total strong")).toHaveText("45 SP");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("button", { name: "내 캐릭터" }).click();
  await page.getByRole("button", { name: "길드 현황" }).click();
  await expect(page.locator(".mission-max")).toHaveAttribute("aria-pressed", "true");
});

test("이전 수익은 처음 선택할 때만 요청", async ({ page }) => {
  let reads = 0;
  await page.route("**/api/revenue/2026-11-12", (route) => {
    reads++;
    return route.fulfill({ json: { now, ledger: { "2026-11-12": { h: { fetchedAt: now, sales: [], party: {} } } } } });
  });
  await page.goto("/#/income");
  const week = page.getByLabel("주차");
  await expect(week).toBeVisible();
  expect(reads).toBe(0);
  await week.selectOption("2026-11-12");
  await expect(page.locator(".income-total")).toContainText("0 메소");
  await week.selectOption("2026-12-17");
  await week.selectOption("2026-11-12");
  expect(reads).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("길드 세션 만료 시 로그인으로 돌아간다", async ({ page }) => {
  await page.route("**/api/guild", (route) => route.fulfill({ status: 401, json: { code: "unauthorized" } }));
  await page.goto("/#/guild");
  await page.getByRole("button", { name: "길드 현황" }).click();
  await expect(page.locator("main.entry")).toBeVisible();
});

test("처음에는 다른 화면의 코드를 받지 않고 이동할 때 로드한다", async ({ page }) => {
  const chunks = new Set();
  page.on("request", (request) => {
    const name = new URL(request.url()).pathname.match(/\/assets\/(BossBoard|IncomeBoard|GuildBoard)-.*\.js$/);
    if (name) chunks.add(name[1]);
  });
  await page.goto("/");
  await expect(page.locator(".banner")).toBeVisible();
  expect(chunks.size).toBe(0);
  await page.getByRole("link", { name: "보스 통합" }).click();
  await expect(page.getByRole("heading", { name: "보스 통합" })).toBeVisible();
  expect([...chunks]).toEqual(["BossBoard"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("길드 현황을 닫으면 후속 페이지를 조회하지 않는다", async ({ page }) => {
  let calls = 0;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route("**/api/guild/population", async (route) => {
    calls++;
    await gate;
    await route.fulfill({ json: { pending: true, total: null } });
  });
  await page.goto("/#/guild");
  await page.getByRole("button", { name: "길드 현황" }).click();
  await expect.poll(() => calls).toBe(1);
  await page.getByRole("button", { name: "내 캐릭터" }).click();
  const response = page.waitForResponse("**/api/guild/population");
  release();
  await response;
  // 후속 페이지 대기 시간(350ms)보다 길게 관찰한다.
  await page.waitForTimeout(600);
  expect(calls).toBe(1);
});

test("썬데이 공지 그림을 혜택부터 보여 주고 누르면 원본 크기로 키운다", async ({ page }) => {
  const event = {
    id: 7,
    title: "스페셜 썬데이 메이플",
    url: "https://maplestory.nexon.com/News/Event/7",
    start: now + 86400000,
    end: now + 2 * 86400000,
  };
  await page.route("**/api/dashboard", (route) =>
    route.fulfill({ json: { ...dashboard, events: [event], eventsAt: now } }),
  );
  await page.route("**/api/sunday", (route) => route.fulfill({ json: { image: "https://lwi.nexon.com/test.svg" } }));
  await page.route("https://lwi.nexon.com/test.svg", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="876" height="3359"><rect width="876" height="3359" fill="#246"/></svg>',
    }),
  );
  await page.goto("/");
  await expect(page.locator(".sunday.special")).toContainText("후 시작");
  const open = page.getByRole("button", { name: "혜택 보기" });
  await open.click();
  const sheet = page.locator(".sheet");
  await expect(sheet.locator("img")).toBeVisible();
  await expect.poll(() => sheet.evaluate((e) => Math.round((e.scrollTop / e.clientWidth) * 100))).toBe(72);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await sheet.getByRole("button").click();
  await expect.poll(() => sheet.locator("img").evaluate((e) => e.clientWidth)).toBe(876);
  await page.getByRole("button", { name: "닫기" }).click();
  await expect(open).toBeFocused();
  await page.unroute("**/api/sunday");
  await page.route("**/api/sunday", (route) => route.fulfill({ status: 503, json: { code: "unavailable" } }));
  await open.click();
  await expect(page.getByRole("status")).toContainText("공식 공지에서 확인");
  await expect(page.getByRole("link", { name: "공식 공지" })).toBeVisible();
});

test("접속 전 캐릭터는 지난주 보스를 완료 표시 없이 보여 준다", async ({ page }) => {
  const boss = (difficulty, name) => ({ name: `${difficulty} ${name}`, boss: name, difficulty });
  const bosses = ["루시드", "윌", "더스크", "듄켈", "진 힐라", "스우", "데미안", "가디언 엔젤 슬라임"].map((name) =>
    boss("하드", name),
  );
  const away = { bosses: [], monthly: [], guild: [], quests: [], epic: [], fetchedAt: now };
  await page.route("**/api/dashboard", (route) =>
    route.fulfill({ json: { ...dashboard, weeks: { h: { ...away, past: { week: "2026-12-10", bosses } } } } }),
  );
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  await page.goto("/");
  await expect(page.locator(".banner")).toContainText("이번 주 접속 전입니다");
  await expect(page.locator(".toolbar")).toContainText("지난주에 등록한 보스 8");
  await expect(page.locator(".rows.past li")).toHaveCount(8);
  await expect(page.locator(".tasks .check")).toHaveCount(0);
  expect(await fits()).toBe(true);
  await page.screenshot({ path: test.info().outputPath("home.png"), fullPage: true });
  await page.getByRole("link", { name: "보스 통합" }).click();
  await expect(page.locator(".board-head")).toContainText("접속 전 1명");
  await page.getByText("남은 보스만").click();
  await expect(page.locator(".past .lane li")).toHaveCount(8);
  await expect(page.locator(".strip .check")).toHaveCount(0);
  expect(await fits()).toBe(true);
  await page.screenshot({ path: test.info().outputPath("board.png"), fullPage: true });
  await page.goto("/#/guild");
  await expect(page.locator(".guild-rows")).toContainText("이번 주 접속 전입니다.");
});

test("지난 주에 접속 전이던 기록을 등록 없음으로 보여 주지 않는다", async ({ page }) => {
  const past = { week: "2026-12-03", bosses: [{ name: "하드 윌", boss: "윌", difficulty: "하드" }] };
  const old = { bosses: [], monthly: [], guild: [], quests: [], epic: [], fetchedAt: now - 7 * 86400000, past };
  await page.route("**/api/dashboard", (route) => route.fulfill({ json: { ...dashboard, weeks: { h: old } } }));
  await page.goto("/");
  await expect(page.locator(".banner")).toContainText("지난 주 접속 전 기록입니다");
  await expect(page.locator(".toolbar")).toContainText("2026.12.03 ~ 12.09에 등록한 보스 1");
  await expect(page.locator("body")).not.toContainText("등록한 주간 보스가 없습니다");
  await page.screenshot({ path: test.info().outputPath("old.png"), fullPage: true });
  await page.getByRole("link", { name: "보스 통합" }).click();
  await expect(page.locator(".strip")).toContainText("접속 전에 조회해 목록이 없습니다.");
  await expect(page.locator(".board-head")).toContainText("이번 주 기록 없음 1명");
  await expect(page.locator("body")).not.toContainText("등록한 주간 보스가 없습니다");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("길드 조회에 실패하면 이유와 다시 조회할 시각을 보여 준다", async ({ page }) => {
  const nexon = { code: "rate_limited", retryAt: Date.parse("2026-12-23T10:15:00+09:00") };
  await page.route("**/api/guild", (route) => route.fulfill({ status: 503, json: { code: "unavailable", nexon } }));
  await page.goto("/#/guild");
  await page.getByRole("button", { name: "길드 현황" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "랭킹을 불러오지 못했어요. 넥슨이 요청을 잠시 막았습니다. 12.23 10:15:00 이후 다시 조회할 수 있습니다.",
  );
  await page.screenshot({ path: test.info().outputPath("guild.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("도우미는 AI와 규칙이 같으면 계산하고 다르면 고르게 한다", async ({ page }) => {
  const sent = [];
  const read = (item, stat, value) => ({
    종류: "잠재",
    관계: "하나",
    plans: [{ item, side: "윗잠", goals: [[{ stat, value, unit: "%", exact: false }]], budget: null }],
  });
  const answers = [
    read("미트라의 분노", "공", 30),
    read("미트라의 분노", "인", 33),
    { 종류: "기타", 관계: "하나", plans: [] },
  ];
  let hold;
  const usage = [100, 2300, 9000];
  await page.route("**/api/assistant/usage", (route) =>
    route.fulfill({ json: { used: usage.length > 1 ? usage.shift() : usage[0], limit: 9000, account: true } }),
  );
  await page.route("**/api/assistant/route", (route) => route.fulfill({ json: { answer: { 도구: "강화" } } }));
  await page.route("**/api/assistant/read", async (route) => {
    sent.push(route.request().postDataJSON());
    await hold?.promise;
    const answer = answers[sent.length - 1];
    return answer ? route.fulfill({ json: { answer } }) : route.fulfill({ status: 503, json: { code: "unavailable" } });
  });
  await page.goto("/#/assistant");
  const latest = page.locator(".exchange").last();
  const input = page.getByLabel("도우미에게 질문");
  const send = async (q) => {
    await input.fill(q);
    await input.press("Enter");
  };
  await expect(page.locator(".composer")).toContainText("외부 AI로 보내");
  // 안내는 휴대폰에서도 한 줄이다
  const notes = page.locator(".composer > small");
  await expect(notes).toHaveCount(1);
  expect((await notes.boundingBox()).height).toBeLessThan(26);
  await expect(page.locator(".assist-welcome")).not.toContainText("AI 예시");
  const gauge = page.getByRole("button", { name: /^오늘 남은 AI 사용량/ });
  await expect(gauge).toHaveAccessibleName("오늘 남은 AI 사용량 98%");
  await gauge.click();
  const detail = page.locator(".ai-gauge [role=status]");
  await expect(detail).toContainText("8,900 / 9,000");
  await expect(detail).toContainText("계정 전체의 AI 사용량");
  await expect(page.locator("body")).not.toContainText("Cloudflare");
  const edge = await detail.boundingBox();
  expect(edge.x).toBeGreaterThanOrEqual(0);
  expect(edge.x + edge.width).toBeLessThanOrEqual(page.viewportSize().width);
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);
  hold = Promise.withResolvers();
  await send("나 미트라 공30 가고싶은데 돈 얼마 모아야됨?");
  await expect(latest.locator(".spinner")).toBeVisible();
  hold.resolve();
  await expect(latest).toContainText("해석이 일치해요");
  await expect(latest.locator(".spinner")).toHaveCount(0);
  await expect(latest).toContainText("1,487");
  await send("그럼 33퍼는?");
  await expect(latest).toContainText("공격력 33%");
  await expect(latest).not.toContainText("규칙으로 해석");
  await expect(page.getByRole("button", { name: "오늘 남은 AI 사용량 74%" })).toBeVisible();
  expect(sent).toEqual([{ question: "나 미트라 공30 가고싶은데 돈 얼마 모아야됨?", last: null }]);
  await send("아 마33 언제 뜨냐 평균 얼만데");
  await expect(latest).toContainText("어느 쪽인가요?");
  await expect(latest.locator("article")).toHaveCount(0);
  expect(JSON.parse(sent[1].last).goals[0][0].value).toBe(33);
  await latest.getByRole("button", { name: /마력 33%/ }).click();
  await expect(latest.locator("article")).toContainText("마력 33%");
  await send("에디로");
  await expect(latest.locator("article")).toContainText("마력 33%");
  await send("이거 끼면 보스 잡힘?");
  await expect(latest).toContainText("잠재능력 목표만 계산해요");
  await send("고근 스타포스 얼마");
  expect(sent).toHaveLength(3);
  // AI가 멈춰도 규칙이 찾은 조건으로 이어 갈 수 있다.
  await page.getByRole("button", { name: "새 대화" }).click();
  await send("나 고근 럭30 가고싶은데");
  await expect(latest).toContainText("AI에 연결하지 못해");
  await expect(latest).toContainText("이 조건으로 계산할까요?");
  await latest.getByRole("button", { name: /고통의 근원/ }).click();
  await expect(latest.locator("article")).toContainText("LUK 30%");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(input).toBeInViewport();
});

test("도우미는 대표 캐릭터에 맞는 장비를 보여 주고 목록에 없는 장비도 계산", async ({ page }) => {
  await page.goto("/#/assistant");
  await expect(page.locator(".assist-welcome")).toContainText("별빛산책님, 무엇을 도와드릴까요?");
  await page.getByRole("button", { name: "강화", exact: true }).click();
  await page.getByRole("button", { name: /^잠재능력/ }).click();
  const form = page.getByRole("dialog", { name: "잠재능력 계산" });
  const press = (name) => form.getByRole("button", { name, exact: true }).click();
  const back = async () => {
    const button = form.getByRole("button", { name: "장비 바꾸기" });
    if (await button.isVisible()) await button.click();
  };
  const offers = form.getByRole("group", { name: "많이 찾는 목표" });
  // 팬텀은 도적 방어구와 LUK
  await expect(form.getByRole("button", { name: "에테르넬 모자" }).locator("img")).toHaveAttribute("srcset", /1005983/);
  await press("아케인셰이드 장갑");
  await expect(offers).toContainText("쌍크+LUK");
  await expect(offers).not.toContainText("STR");
  await expect(offers).not.toContainText("공30%");
  await back();
  await press("미트라의 분노");
  await expect(offers).toContainText("공30%");
  await expect(offers).not.toContainText("쌍크");
  await back();
  await press("컴플리트 언더컨트롤");
  await expect(form).toContainText("200레벨 기계 심장");
  // 목록에 없는 장비와 직접 적은 목표
  await back();
  await press("부위와 레벨로 고르기");
  await form.getByLabel("장비 부위").selectOption({ label: "모자" });
  await form.getByLabel("착용 레벨").fill("90");
  await expect(form).toContainText("120~300");
  const submit = form.getByRole("button", { name: "자세히 보기" });
  await expect(submit).toBeDisabled();
  await form.getByLabel("착용 레벨").fill("160");
  await press("쿨2초");
  await press("+ 함께 필요한 옵션");
  await expect(form.getByLabel("옵션 2", { exact: true })).toHaveValue("럭");
  await form.getByLabel("수치 2").fill("60");
  await expect(form).toContainText("나올 수 없는 조합");
  await form.getByLabel("수치 2").fill("12");
  await expect(form.locator("output")).toContainText("억 메소");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(submit).toBeInViewport();
  await submit.click();
  await expect(form).toHaveCount(0);
  const card = page.locator(".exchange").last().locator("article");
  await expect(card).toContainText("160제 모자 · 윗잠");
  await expect(card).toContainText("쿨감 2초 이상 + LUK 12% 이상");
  await expect(card.locator("img")).toHaveAttribute("srcset", /armor160/);
  await expect(card).not.toContainText("재추첨");
});

test("실제 캐릭터는 무기 크기와 관계없이 같은 배율로 보여 주고 없으면 일러스트를 쓴다", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".scene .portrait")).toBeVisible();
  await expect(page.locator(".look")).toHaveCount(0);

  // 몸은 같고 이펙트 크기만 다른 합성 그림
  const draw = (effect) =>
    page.evaluate((effect) => {
      const canvas = Object.assign(document.createElement("canvas"), { width: 300, height: 300 });
      const context = canvas.getContext("2d");
      context.fillRect(121, 125, 50, 75);
      context.fillRect(146 - effect, 150, effect, 20);
      return canvas.toDataURL("image/png").split(",")[1];
    }, effect);
  const phone = page.viewportSize().width < 720;
  for (const image of [await draw(30), await draw(140)]) {
    let calls = 0;
    await page.unroute("**/api/heroes/h/look");
    await page.route("**/api/heroes/h/look", (route) => {
      calls++;
      return route.fulfill({ contentType: "image/png", body: Buffer.from(image, "base64") });
    });
    await page.goto("/#/home");
    await page.reload();
    const banner = page.locator(".scene .look");
    await expect(banner).toBeVisible();
    expect(await banner.evaluate((img) => [img.width, img.height])).toEqual([600, 600]);
    await expect(page.locator(".scene .portrait")).toHaveCount(0);
    await page.getByRole("link", { name: "도우미" }).click();
    const greeting = page.locator(".assist-welcome .look");
    await expect(greeting).toBeVisible();
    expect(await greeting.evaluate((img) => img.width)).toBe(phone ? 300 : 600);
    expect(calls).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await page.locator(".dialogue").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
});

test("도우미는 레어, 에픽, 유니크에서 시작하는 등업 비용까지 계산한다", async ({ page }) => {
  await page.route("**/api/person", (route) =>
    route.fulfill({
      json: {
        profile: { name: "별빛산책", world: "루나", job: "팬텀", level: 280, guild: null },
        gear: [gearRow("신발", "아케인셰이드 시프슈즈", 200, 17, { potential: { grade: "에픽", lines: ["LUK +6%"] } })],
      },
    }),
  );
  await page.goto("/#/assistant");
  const latest = page.locator(".exchange").last();
  const input = page.getByLabel("도우미에게 질문");
  const send = async (q) => {
    await input.fill(q);
    await input.press("Enter");
  };
  await send("미트라 공30");
  await expect(latest).toContainText("1,487");
  await expect(latest).toContainText("등업 비용은 더하지 않았어요");
  // 포함 여부를 물으면 답하고, 고른 등급에서 다시 계산한다
  await send("등업 비용도 포함된거야?");
  await expect(latest).toContainText("등업 비용은 들어 있지 않아요");
  await latest.getByRole("button", { name: "유니크에서 시작" }).click();
  await expect(latest).toContainText("유니크 → 레전드리");
  await expect(latest).toContainText("등업까지");
  await expect(latest).toContainText("107번 연속 실패하면 다음은 확정");
  const total = async () => parseFloat((await latest.locator(".potential-key strong").textContent()).replace(/,/g, ""));
  const plain = await total();
  expect(plain).toBeGreaterThan(1487);
  await latest.getByRole("button", { name: "미라클 타임 적용" }).click();
  await expect(latest).toContainText("2.8%");
  expect(await total()).toBeLessThan(plain);
  await send("그럼 33퍼는?");
  await expect(latest).toContainText("공격력 33%");
  await expect(latest).toContainText("유니크 → 레전드리");
  // 쌓인 천장은 등급과 재설정 방법이 같을 때만 이어진다
  const before = await total();
  await send("천장 50 쌓였어");
  await expect(latest).toContainText("지금 50번 쌓임");
  expect(await total()).toBeLessThan(before);
  await send("그럼 30퍼는?");
  await expect(latest).toContainText("지금 50번 쌓임");
  await send("에픽에서는?");
  await expect(latest).toContainText("에픽 → 레전드리");
  await expect(latest).not.toContainText("쌓임");
  await send("거공 에디 레어에서 유니크까지");
  await expect(latest.locator("h3")).toHaveText("등업");
  await expect(latest.locator(".rank-steps li")).toHaveCount(2);
  await expect(latest).not.toContainText("1회 성공 확률");
  await send("미트라 레전 등업 얼마");
  await expect(latest).toContainText("지금 등급이 무엇인가요?");

  // 강화 창은 착용 장비의 지금 등급에서 시작한다
  await page.getByRole("button", { name: "강화", exact: true }).click();
  await page.getByRole("button", { name: /^잠재능력/ }).click();
  const form = page.getByRole("dialog", { name: "잠재능력 계산" });
  const back = form.getByRole("button", { name: "장비 바꾸기" });
  if (await back.isVisible()) await back.click();
  await form.getByRole("button", { name: "착용 중인 장비" }).click();
  await form.getByRole("button", { name: /^신발 아케인셰이드/ }).click();
  const grade = form.getByRole("group", { name: "지금 등급" });
  // 직전 질문이 에디여서 에디로 열린다. 윗잠으로 바꾸면 윗잠의 등급을 따른다
  await form.getByRole("button", { name: "윗잠", exact: true }).click();
  await expect(grade.getByRole("button", { name: "에픽" })).toHaveAttribute("aria-pressed", "true");
  await form.getByLabel("계산할 것").selectOption("등업");
  const shown = async () => parseFloat((await form.locator("output strong").textContent()).replace(/,/g, ""));
  const empty = await shown();
  await form.getByLabel("쌓인 천장").fill("42");
  await expect.poll(shown).toBeLessThan(empty);
  // 등급을 바꾸면 비우고, 보장이 없는 큐브에는 칸이 없다
  await grade.getByRole("button", { name: "유니크" }).click();
  await expect(form.getByLabel("쌓인 천장")).toHaveValue("");
  await grade.getByRole("button", { name: "에픽" }).click();
  await form.getByRole("button", { name: /^윗잠 재설정 방법/ }).click();
  await form.getByRole("button", { name: /^골드/ }).click();
  await expect(form.getByLabel("쌓인 천장")).toHaveCount(0);
  await form.getByRole("button", { name: /^윗잠 재설정 방법/ }).click();
  await form.getByRole("button", { name: /^메소/ }).click();
  await form.getByLabel("쌓인 천장").fill("42");
  await expect(form.getByRole("group", { name: "많이 찾는 목표" })).toHaveCount(0);
  await form.getByRole("button", { name: "자세히 보기" }).click();
  await expect(latest.locator("h3")).toHaveText("등업");
  await expect(latest).toContainText("에픽 → 레전드리");
  await expect(latest.locator(".rank-steps li")).toHaveCount(2);
  await expect(latest).toContainText("지금 42번 쌓임");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("도우미는 질문이나 강화 창에서 고른 큐브의 개수로 계산", async ({ page }) => {
  await page.goto("/#/assistant");
  const latest = page.locator(".exchange").last();
  const input = page.getByLabel("도우미에게 질문");
  const send = async (q) => {
    await input.fill(q);
    await input.press("Enter");
  };
  // 입력창 옆에는 재설정 방법을 두지 않는다
  await expect(page.getByRole("button", { name: /재설정 방법/ })).toHaveCount(0);
  await send("골드큐브로 미트라 공36");
  await expect(latest).toContainText(/골드 큐브 평균[\d,.]+개/);
  await expect(latest).not.toContainText("1회 비용");
  // 같은 장비를 이어 물으면 큐브를 잇고, 윗잠과 에디가 바뀌거나 다른 장비면 메소로 돌아간다
  await send("그럼 33퍼는?");
  await expect(latest).toContainText("골드 큐브 평균");
  await send("미트라 에디 공21");
  await expect(latest).toContainText("평균 비용");
  await send("실버큐브로 고근 럭30");
  await expect(latest).toContainText("유니크까지만 나와서");
  await send("고근 럭21");
  await expect(latest).toContainText("윗잠 유니크");
  await send("미트라 공30");
  await expect(latest).toContainText("1,487");
  await expect(page.getByRole("button", { name: "메소로 다시 계산" })).toHaveCount(0);
  await send("블랙큐브로는?");
  await expect(latest).toContainText("직전 조건에 큐브만 바꿈");
  await expect(latest).toContainText("블랙 큐브 평균");
  await page.getByRole("button", { name: "메소로 다시 계산" }).click();
  await expect(latest).toContainText("1,487");
  await send("블랙큐브로는?");
  // 강화 창은 직전 계산의 큐브에서 시작한다.
  await page.getByRole("button", { name: "강화", exact: true }).click();
  await page.getByRole("button", { name: /^잠재능력/ }).click();
  const form = page.getByRole("dialog");
  await expect(form.locator("output")).toContainText("블랙 큐브 평균");
  await form.getByRole("button", { name: /^윗잠 재설정 방법/ }).click();
  const menu = form.getByRole("group", { name: "윗잠 재설정 방법" });
  await expect(menu.getByRole("button")).toHaveCount(5);
  await expect(menu).not.toContainText("에디셔널");
  const box = await menu.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);
  await page.keyboard.press("Escape");
  await expect(form).toBeVisible();
  await expect(form.getByRole("group", { name: "윗잠 재설정 방법" })).toHaveCount(0);
  await form.getByRole("button", { name: /^윗잠 재설정 방법/ }).click();
  await form.getByRole("button", { name: /^메소/ }).click();
  await expect(form.locator("output")).toContainText("메소");
  await form.getByRole("button", { name: "에디셔널", exact: true }).click();
  await form.getByRole("button", { name: /^에디 재설정 방법/ }).click();
  await form.getByRole("button", { name: /^브론즈/ }).click();
  await expect(form.locator("output")).toContainText("브론즈 에디셔널 큐브 평균");
  await expect(form.getByRole("group", { name: "많이 찾는 목표" })).toContainText("공9%");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("도우미는 AI가 고른 도구로 숙제와 수익을 기록에서 답한다", async ({ page }) => {
  const boss = (name, done) => ({ name, boss: name.slice(3), difficulty: name.slice(0, 2), status: "", done });
  const sale = (name, price) => ({ name, price });
  const heroes = [
    { id: "h", name: "별빛산책", world: "루나", job: "팬텀", level: 280, account: 0 },
    { id: "i", name: "아침이슬", world: "루나", job: "아델", level: 270, account: 0 },
  ];
  const weekly = (bosses) => ({ fetchedAt: now, bosses, monthly: [], guild: [], quests: [], epic: [] });
  const records = {
    ...dashboard,
    heroes,
    tracked: ["h", "i"],
    archive: ["2026-12-10"],
    weeks: { h: weekly([boss("하드 루시드", true), boss("하드 윌", false)]), i: weekly([boss("하드 루시드", true)]) },
    ledger: { "2026-12-17": { h: { fetchedAt: now, sales: [sale("하드 루시드", 5000)], party: {} } } },
  };
  await page.route("**/api/dashboard", (route) => route.fulfill({ json: records }));
  await page.route("**/api/revenue/2026-12-10", (route) =>
    route.fulfill({
      json: { now, ledger: { "2026-12-10": { h: { fetchedAt: now, sales: [sale("하드 루시드", 7000)], party: {} } } } },
    }),
  );
  const sent = [];
  const base = { 캐릭터: null, 주차: null, 찾기: null };
  const answers = [
    { ...base, 도구: "숙제", 보기: "남은것", 캐릭터: "캐릭터1" },
    { ...base, 도구: "수익", 보기: "합계" },
    { ...base, 도구: "수익", 보기: "합계", 주차: "지난주" },
    { ...base, 도구: "복합", 보기: null },
  ];
  await page.route("**/api/assistant/route", (route) => {
    sent.push(route.request().postDataJSON());
    const answer = answers[sent.length - 1];
    return answer ? route.fulfill({ json: { answer } }) : route.fulfill({ status: 503, json: { code: "unavailable" } });
  });
  await page.goto("/#/assistant");
  const input = page.getByLabel("도우미에게 질문");
  const latest = page.locator(".exchange").last();
  const send = async (q) => {
    await input.fill(q);
    await input.press("Enter");
  };
  await send("별빛산책 뭐 해야돼");
  await expect(latest.locator("h3")).toHaveText("남은 숙제 · 별빛산책");
  await expect(latest).toContainText("하드 윌");
  await expect(latest).not.toContainText("하드 루시드");
  await send("그럼 나 얼마 벌었는데");
  await expect(latest.locator(".record-key")).toContainText("5,000 메소");
  await expect(latest).toContainText("기록이 없는 캐릭터 1명");
  await send("저번주는");
  await expect(latest.locator(".record-key")).toContainText("7,000 메소");
  // 이해한 내용을 바로 바꾼다
  await latest.getByRole("button", { name: "이번 주로" }).click();
  await expect(latest.locator(".record-key")).toContainText("5,000 메소");
  await latest.getByRole("button", { name: "남은 보스" }).click();
  await expect(latest).toContainText("하드 윌");
  await latest.getByLabel("캐릭터").selectOption("i");
  await expect(latest).toContainText("남은 주간 보스가 없어요");
  await latest.getByLabel("캐릭터").selectOption("");
  await expect(latest.locator("h3")).toBeInViewport();
  await latest.getByLabel("캐릭터").selectOption("i");
  await send("번걸로 미트라 공30 되나");
  await expect(latest).toContainText("하나씩 물어봐 주세요");
  // 이름은 보내지 않고, 화면에서 바꾼 조건을 이어 간다
  expect(JSON.stringify(sent)).not.toMatch(/별빛산책|아침이슬/);
  expect(sent[0]).toEqual({ question: "캐릭터1 뭐 해야돼", last: null });
  expect(JSON.parse(sent[3].last.answer)).toMatchObject({ 도구: "수익", 보기: "남은금액", 캐릭터: "캐릭터2" });
  // AI가 멈추면 버튼으로 이어 간다. 버튼은 AI를 부르지 않는다
  await send("누가 제일 벌었지");
  await expect(latest).toContainText("AI에 연결하지 못해");
  await latest.getByRole("button", { name: "누가 아직 보스 안 끝났어?" }).click();
  await expect(latest).toContainText("1 / 2");
  await expect(latest).toContainText("모두 끝냄: 아침이슬");
  expect(sent).toHaveLength(5);
  // 잠재능력으로 돌아와도 바로 계산한다
  await send("미트라 윗잠 공30%");
  await expect(latest).toContainText("1,487");
  expect(sent).toHaveLength(5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

const gearRow = (slot, name, level, star, more = {}) => ({
  slot,
  kind: slot,
  name,
  icon: null,
  level,
  star,
  scroll: false,
  potential: { grade: "레전드리", lines: ["LUK +12%", "LUK +9%"] },
  additional: null,
  stats: [{ name: "LUK", percent: false, total: 213, base: 40, added: 60, scroll: 57, star: 56 }],
  upgraded: 8,
  upgradable: 0,
  cuts: null,
  soul: null,
  exceptional: 0,
  ring: 0,
  expires: null,
  ...more,
});

test("도우미는 오래된 이벤트를 갱신하고 썬데이 혜택을 스타포스에 반영한다", async ({ page }) => {
  const start = Date.parse("2026-12-23T00:00:00+09:00");
  const DAY = 86_400_000;
  const sunday = {
    id: 7,
    title: "스페셜 썬데이 메이플",
    url: "https://maplestory.nexon.com/x",
    start,
    end: start + DAY,
  };
  const events = [sunday, { id: 8, title: "[출석] - 가까운 마감", url: "", start: start - DAY, end: start + 3 * DAY }];
  const refreshed = [];
  await page.route("**/api/refresh", (route) => {
    refreshed.push(route.request().postDataJSON());
    return route.fulfill({ json: { outcome: { status: "updated" }, patch: { now, events, eventsAt: now } } });
  });
  await page.route("**/api/sunday", (route) => route.fulfill({ json: { image: "https://lwi.nexon.com/sunday.png" } }));
  const png = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 640, height: 1500 });
    canvas.getContext("2d").fillRect(0, 0, 640, 1500);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.route("https://lwi.nexon.com/**", (route) =>
    route.fulfill({
      contentType: "image/png",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: Buffer.from(png, "base64"),
    }),
  );
  const asked = [];
  await page.route("**/api/assistant/sunday", (route) => {
    const { parts } = route.request().postDataJSON();
    asked.push(parts?.length ?? 0);
    const benefits = parts
      ? ["21성 이하에서 스타포스 강화 시 파괴 확률 30% 감소", "몬스터파크 경험치 추가 250%"]
      : null;
    return route.fulfill({ json: { benefits } });
  });
  await page.route("**/api/person", (route) =>
    route.fulfill({
      json: {
        profile: { name: "별빛산책", world: "루나", job: "팬텀", level: 280, guild: null },
        gear: [gearRow("무기", "제네시스 카드", 200, 22), gearRow("신발", "아케인셰이드 시프슈즈", 200, 17)],
      },
    }),
  );
  await page.goto("/#/assistant");
  const input = page.getByLabel("도우미에게 질문");
  const latest = page.locator(".exchange").last();
  const send = async (q) => {
    await input.fill(q);
    await input.press("Enter");
  };
  await send("이번 주 썬데이 뭐야?");
  await expect(latest).toContainText("파괴 확률 30% 감소");
  expect(refreshed).toEqual([{ kind: "events" }]);
  // 저장된 것을 먼저 묻고, 없으면 그림을 나눠 보낸다
  expect(asked).toEqual([0, 2]);
  await latest.getByRole("button", { name: "곧 끝나는 이벤트" }).click();
  await expect(latest).toContainText("가까운 마감");
  await send("지금 낀 무기 22성 얼마야?");
  await expect(latest).toContainText("22성으로 고정되어");
  // 채팅 대신 강화 창에서 고치고, 게임 장비창에서 눌러 고른다
  await latest.getByRole("button", { name: "조건 바꾸기" }).click();
  const form = page.getByRole("dialog", { name: "스타포스 계산" });
  const back = form.getByRole("button", { name: "장비 바꾸기" });
  if (await back.isVisible()) await back.click();
  await expect(form.getByRole("button", { name: /^무기 제네시스/ })).toBeDisabled();
  await form.getByRole("button", { name: /^신발 아케인셰이드/ }).click();
  await expect(form.locator(".chosen")).toContainText("지금 17성");
  await form.getByRole("button", { name: "22성", exact: true }).click();
  await expect(form.locator(".star-event")).toContainText("21성 이하 파괴 30% 감소");
  const cost = form.locator("footer strong");
  const amount = async () => parseFloat((await cost.textContent()).replace(/,/g, ""));
  const eventCost = await amount();
  await form.getByLabel("이벤트", { exact: true }).selectOption("없음");
  await expect.poll(amount).toBeGreaterThan(eventCost);
  await form.getByLabel("노작값").fill("5");
  expect(await page.locator(".exchange").count()).toBe(2);
  await form.getByRole("button", { name: "자세히 보기" }).click();
  await expect(form).toHaveCount(0);
  await expect(page.locator(".exchange")).toHaveCount(2);
  await expect(latest.locator("h3")).toHaveText("아케인셰이드 시프슈즈 17성 → 22성");
  await expect(latest.locator("select")).toHaveCount(0);
  await latest.getByRole("button", { name: "흔적 복구 비교" }).click();
  await expect(latest).toContainText("20성에서 터지면");
  expect(asked).toEqual([0, 2]);
  expect(refreshed).toHaveLength(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // 강화 메뉴에서 들어가면 끼지 않은 장비도 고를 수 있고, 설정은 이 기기에 남는다
  await page.reload();
  await page.getByRole("button", { name: "강화", exact: true }).click();
  await page.getByRole("button", { name: /^스타포스/ }).click();
  await form.getByRole("button", { name: "다른 장비" }).click();
  await form.getByRole("button", { name: "거대한 공포" }).click();
  await expect(form.getByLabel("이벤트", { exact: true })).toHaveValue("없음");
  await form.getByRole("button", { name: "17성", exact: true }).click();
  await form.getByRole("button", { name: "자세히 보기" }).click();
  await expect(latest.locator("h3")).toHaveText("거대한 공포 0성 → 17성");
  await page.getByRole("button", { name: "강화", exact: true }).click();
  await page.getByRole("button", { name: /^스타포스/ }).click();
  await form.getByRole("button", { name: "다른 장비" }).click();
  await form.getByRole("button", { name: "부위와 레벨로 고르기" }).click();
  await form.getByLabel("장비 부위").selectOption("13");
  await form.getByLabel("착용 레벨").fill("150");
  await expect(form.locator(".chosen")).toContainText("150레벨");
  // 잠재능력 창도 같은 장비창을 쓴다
  await form.getByRole("button", { name: "← 강화" }).click();
  await page.getByRole("button", { name: /^잠재능력/ }).click();
  const potential = page.getByRole("dialog", { name: "잠재능력 계산" });
  await potential.getByRole("button", { name: /^신발 아케인셰이드/ }).click();
  await expect(potential.locator(".chosen")).toContainText("아케인셰이드 시프슈즈");
  await potential.getByRole("button", { name: "옵션 보기" }).click();
  const shown = page.getByRole("dialog", { name: "아케인셰이드 시프슈즈 옵션" });
  await expect(shown).toContainText("LUK +12%");
  await page.keyboard.press("Escape");
  // 툴팁만 닫히고 강화 창은 남는다
  await expect(shown).toHaveCount(0);
  await expect(potential).toBeVisible();
  await potential.getByRole("button", { name: "자세히 보기" }).click();
  await expect(latest.locator("article")).toContainText("아케인셰이드 신발");
});

test("도우미는 착용 장비의 등급으로 등업과 3줄을 계산하고 되물은 말의 답을 이어 읽는다", async ({ page }) => {
  const heroes = [
    { id: "h", name: "별빛산책", world: "루나", job: "메카닉", level: 280, account: 0 },
    { id: "i", name: "아침이슬", world: "루나", job: "비숍", level: 270, account: 0 },
  ];
  await page.route("**/api/dashboard", (route) =>
    route.fulfill({ json: { ...dashboard, heroes, tracked: ["h", "i"] } }),
  );
  await page.route("**/api/person/look", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/person", (route) => {
    const other = route.request().postDataJSON().id === "i";
    const grade = other ? "에픽" : "유니크";
    return route.fulfill({
      json: {
        profile: {
          name: other ? "아침이슬" : "별빛산책",
          world: "루나",
          job: other ? "비숍" : "메카닉",
          level: 280,
          guild: null,
        },
        gear: [
          gearRow("보조무기", other ? "합성 책" : "합성 매그넘", 100, 0, {
            potential: { grade, lines: ["공격력 +9%"] },
          }),
          gearRow("신발", "합성 신발", 200, 17, { potential: null }),
        ],
      },
    });
  });
  let asked = 0;
  await page.route("**/api/assistant/route", (route) => {
    asked++;
    return route.fulfill({ status: 503, json: { code: "unavailable" } });
  });
  await page.goto("/#/assistant");
  const input = page.getByLabel("도우미에게 질문");
  const latest = page.locator(".exchange").last();
  const send = async (q) => {
    await input.fill(q);
    await input.press("Enter");
    await expect(latest.locator(".assist-question")).toHaveText(q);
  };
  await send("미라클 기준 보조 등업 비용과, 윗잠 레전 3줄 기댓값");
  await expect(latest.locator("h3")).toHaveText("공격력%·보공 합계 3줄 이상");
  await expect(latest).toContainText("착용 중인 합성 매그넘 기준 · 지금 유니크");
  await expect(latest).toContainText("방무 제외");
  // 알 수 없는 등급만 되묻고, 짧은 답을 앞 질문에 잇는다
  await send("신발 등업 비용");
  await expect(latest).toContainText("지금 등급이 무엇인가요?");
  await send("에픽");
  await expect(latest.locator("h3")).toHaveText("등업");
  await expect(latest).toContainText("200제 신발");
  // 이해하지 못한 말을 빼고 답하지 않는다
  await send("보조 두 개 등업");
  await expect(latest).toContainText("‘두 개’ 부분을 이해하지 못했어요");
  await latest.locator(".suggestions button").first().click();
  await expect(latest.locator("h3")).toHaveText("등업");
  // 말한 캐릭터의 장비로 계산하고, 마법 직업이면 마력으로 센다
  await send("아침이슬 보조 3줄");
  await expect(latest.locator("h3")).toHaveText("마력%·보공 합계 3줄 이상");
  await expect(latest).toContainText("아침이슬 · 착용 중인 합성 책 기준 · 지금 에픽");
  expect(asked).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("오류 신고는 고른 범위를 이름을 가려 보여 준 그대로 보낸다", async ({ page }) => {
  const heroes = [{ id: "h", name: "별빛산책", world: "루나", job: "팬텀", level: 280, account: 0 }];
  await page.route("**/api/dashboard", (route) => route.fulfill({ json: { ...dashboard, heroes, tracked: ["h"] } }));
  let reports = false;
  await page.route("**/api/assistant/usage", (route) =>
    route.fulfill({ json: { used: 0, limit: 9000, account: true, reports } }),
  );
  const base = { 캐릭터: null, 주차: null, 찾기: null };
  const answers = [
    { ...base, 도구: "정보", 보기: "전투력", 캐릭터: "푸른노을" },
    { ...base, 도구: "기타", 보기: null },
  ];
  await page.route("**/api/assistant/route", (route) => route.fulfill({ json: { answer: answers.shift() } }));
  await page.route("**/api/person", (route) =>
    route.fulfill({
      json: {
        profile: { name: "푸른노을", world: "스카니아", job: "비숍", level: 285, guild: null },
        power: 123456789,
      },
    }),
  );
  await page.route("**/api/person/look", (route) => route.fulfill({ status: 204 }));
  const sent = [];
  await page.route("**/api/assistant/report", (route) => {
    sent.push(route.request().postDataJSON());
    return sent.length === 1
      ? route.fulfill({ status: 503, json: { code: "unavailable" } })
      : route.fulfill({ status: 204 });
  });
  const input = page.getByLabel("도우미에게 질문");
  const send = async (q) => {
    await input.fill(q);
    await input.press("Enter");
  };
  await page.goto("/#/assistant");
  // 신고를 받을 곳이 없으면 버튼도 없다
  await send("미트라 공30");
  await expect(page.locator(".exchange h3")).toHaveCount(1);
  await expect(page.getByText("답변 오류 신고")).toHaveCount(0);
  reports = true;
  await page.reload();
  await send("미트라 공30");
  await send("푸른노을 전투력");
  const latest = page.locator(".exchange").last();
  await expect(latest.locator(".record-key")).toContainText("1억");
  await send("별빛산책이랑 푸른노을 누가 세?");
  await expect(latest).toContainText("별빛산책이랑");
  await latest.getByText("답변 오류 신고").click();
  const submit = latest.getByRole("button", { name: "보내기", exact: true });
  await expect(submit).toBeDisabled();
  await latest.getByRole("button", { name: "질문을 잘못 이해함" }).click();
  await latest.getByLabel("의견").fill("둘을 비교해 달라고 했어요");
  await expect(latest).toContainText("비공개 디스코드 채널로 보내고 30일 뒤 지워요");
  await latest.getByText("보낼 내용 보기 (2개)").click();
  const preview = latest.locator(".report-preview");
  await expect(preview).toContainText("캐릭터1이랑 유저1 누가 세?");
  await expect(preview).not.toContainText("푸른노을");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // 실패하면 보냈다고 하지 않고 적은 내용을 남긴다
  await submit.click();
  await expect(latest.getByRole("alert")).toContainText("보내지 못했어요");
  expect(sent[0]).toMatchObject({ reason: "질문을 잘못 이해함", scope: "답변", target: 1 });
  expect(sent[0].turns.map(({ question }) => question)).toEqual(["유저1 전투력", "캐릭터1이랑 유저1 누가 세?"]);
  expect(sent[0].turns[0].read).toBe("도구: 정보, 보기: 전투력, 캐릭터: 유저1 (AI)");
  expect(sent[0].turns[0].answer).toContain("1억 2,345만");
  await latest.getByRole("button", { name: "대화 전체" }).click();
  await submit.click();
  await expect(latest).toContainText("신고를 보냈어요");
  expect(sent[1]).toMatchObject({ scope: "전체", target: 2, note: "둘을 비교해 달라고 했어요" });
  expect(sent[1].turns).toHaveLength(3);
  expect(sent[1].turns[0].read).toContain("(규칙)");
  expect(JSON.stringify(sent)).not.toMatch(/별빛산책|푸른노을/);
});

test("도우미는 캐릭터를 바꾸고 다른 사람의 정보와 복합 계산에 답한다", async ({ page }) => {
  const heroes = [
    { id: "h", name: "별빛산책", world: "루나", job: "팬텀", level: 280, account: 0 },
    { id: "i", name: "아침이슬", world: "루나", job: "아델", level: 270, account: 0 },
  ];
  const quests = [{ name: "플래그 레이스", status: "미완료", done: false }];
  const weekly = (done) => ({
    fetchedAt: now,
    bosses: [],
    monthly: [],
    guild: quests.map((x) => ({ ...x, done })),
    quests: [],
    epic: [],
  });
  await page.route("**/api/dashboard", (route) =>
    route.fulfill({
      json: {
        ...dashboard,
        heroes,
        tracked: ["h", "i"],
        eventsAt: now,
        weeks: { h: weekly(false), i: weekly(true) },
      },
    }),
  );
  const looked = [];
  await page.route("**/api/person", (route) => {
    const body = route.request().postDataJSON();
    looked.push(body);
    if (body.name === "없는사람")
      return route.fulfill({
        status: 503,
        json: { code: "unavailable", nexon: { code: "not_found", retryAt: null } },
      });
    return route.fulfill({
      json: {
        profile: { name: body.name ?? "아침이슬", world: "스카니아", job: "비숍", level: 285, guild: "아침숲" },
        ...(body.need === "power" && { power: 1_2345_6789 }),
        ...(body.need === "gear" && {
          gear: [gearRow("무기", "아케인셰이드 스태프", 200, 18), gearRow("장갑", "에테르넬 메이지글러브", 250, 17)],
        }),
      },
    });
  });
  const base = { 캐릭터: null, 주차: null, 찾기: null };
  const answers = [
    { ...base, 도구: "숙제", 보기: "확인", 찾기: "플래그" },
    { ...base, 도구: "정보", 보기: "전투력", 캐릭터: "푸른노을" },
    { ...base, 도구: "정보", 보기: "장비", 캐릭터: "푸른노을", 찾기: "무기" },
    { ...base, 도구: "정보", 보기: "전투력", 캐릭터: "없는사람" },
    { ...base, 도구: "함께", 보기: null, 장비: "지금 낀 장갑", 목표: 18 },
    { ...base, 도구: "정보", 보기: "전투력", 캐릭터: "모아" },
    { ...base, 도구: "스타포스", 보기: "비용", 캐릭터: "모아", 장비: "장갑", 목표: 25 },
    { ...base, 도구: "정보", 보기: "전투력", 캐릭터: "모아" },
  ];
  const asked = [];
  await page.route("**/api/assistant/route", (route) => {
    asked.push(route.request().postDataJSON());
    return route.fulfill({ json: { answer: answers.shift() } });
  });
  await page.goto("/#/assistant");
  const input = page.getByLabel("도우미에게 질문");
  const latest = page.locator(".exchange").last();
  const send = async (q) => {
    await input.fill(q);
    await input.press("Enter");
  };
  // 펼치지 않아도 누가 안 했는지 보인다
  await send("플래그 안 돈거 있나?");
  await expect(latest.locator(".found")).toContainText("안 함 별빛산책");
  await expect(latest.locator(".found")).toContainText("완료 아침이슬");
  await expect(latest.locator("details:not(.assist-feedback)")).toHaveCount(0);
  const pictures = [];
  const png = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 300, height: 300 });
    canvas.getContext("2d").fillRect(121, 125, 50, 75);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.route("**/api/person/look", (route) => {
    pictures.push(route.request().postDataJSON());
    return route.fulfill({ contentType: "image/png", body: Buffer.from(png, "base64") });
  });
  await send("푸른노을 전투력");
  await expect(latest.locator(".record-key")).toHaveText("전투력1억 2,345만 6,789");
  await expect(latest.getByRole("button", { name: "전투력", exact: true })).toHaveCount(0);
  await expect(latest).toContainText("길드 아침숲");
  await expect(latest.locator(".person-look .look")).toBeVisible();
  await latest.getByRole("button", { name: "장비", exact: true }).click();
  await expect(latest.locator(".gear-hero .look")).toBeVisible();
  await latest.getByRole("button", { name: /^장갑 에테르넬/ }).click();
  const tip = page.getByRole("dialog", { name: "에테르넬 메이지글러브 옵션" });
  await expect(tip).toContainText("+213 (40 +60 +57 +56)");
  await expect(tip).toContainText("잠재능력 : 레전드리");
  await expect(tip.getByRole("img", { name: "스타포스 17성" })).toBeVisible();
  const box = await tip.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);
  expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize().height);
  // 바깥을 누르면 닫힌다
  await page.mouse.click(3, 3);
  await expect(tip).toHaveCount(0);
  await expect(latest.locator(".gear-detail")).toHaveCount(0);
  expect(pictures).toEqual([{ name: "푸른노을" }]);
  await send("푸른노을 무기 보여줘");
  await expect(latest.locator(".gear-detail")).toHaveCount(1);
  await latest.getByRole("button", { name: "스타포스" }).click();
  await expect(latest.locator("h3")).toHaveText("아케인셰이드 스태프 18성 → 19성");
  await expect(latest).toContainText("푸른노을 착용");
  await send("없는사람 전투력");
  await expect(latest).toContainText("닉네임이 맞는지");
  // 고른 캐릭터의 착용 장비로 잠재능력과 스타포스를 함께 계산한다
  await page.getByLabel("도우미 캐릭터").selectOption("i");
  await send("지금 낀 장갑 쌍크랑 18성 얼마");
  await expect(latest.locator("h3").first()).toHaveText("에테르넬 메이지글러브 17성 → 18성");
  await expect(latest).toContainText("크뎀 2줄");
  await expect(latest).toContainText("잠재능력 평균");
  // AI가 도우미 이름을 닉네임으로 골라도 내 캐릭터로 답한다
  await send("모아야, 전투력 알려줘");
  await expect(latest.locator("h3")).toContainText("캐릭터 정보");
  await send("내 장갑 25성 기댓값좀");
  await expect(latest).toContainText("아침이슬 착용");
  expect(JSON.stringify(asked.slice(-2))).not.toContain("모아");
  expect(looked.filter(({ name }) => name === "모아")).toEqual([]);
  // 스타포스 다음에는 장비를 말하지 않아도 이어지고, 읽을 수 있으면 AI를 부르지 않는다
  const before = asked.length;
  await send("윗잠 쌍크 에디 덱14 기댓값은?");
  await expect(latest.locator("article")).toHaveCount(2);
  await expect(latest).toContainText("크뎀 2줄");
  await expect(latest).toContainText("윗잠과 에디를 더하면 평균");
  await send("저거 내 장갑 윗잠 쌍크는?");
  await expect(latest.locator("article")).toHaveCount(1);
  await expect(latest).toContainText("에테르넬 장갑");
  expect(asked).toHaveLength(before);
  await send("닉네임 모아 전투력");
  await expect(latest.locator("h3")).toHaveText("모아 · 캐릭터 정보");
  expect(looked).toContainEqual({ id: "i", need: "gear" });
  expect(looked).toContainEqual({ name: "푸른노을", need: "power" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("도우미 대화, 수동 설정, AI 없이도 조건 선택", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/assistant/relation", (route) => {
    calls++;
    expect(route.request().postDataJSON()).toEqual({ phrase: "조건 A이랑 조건 B" });
    return calls === 1
      ? route.fulfill({ json: { relation: "비교" } })
      : route.fulfill({ status: 429, json: { code: "too_many" } });
  });
  await page.goto("/#/assistant");
  await page.getByRole("button", { name: "미트라 윗잠 공30% 메소로 하면 얼마야?" }).click();
  const latest = page.locator(".exchange").last();
  await expect(latest).toContainText("1,487");
  const question = await latest.locator(".assist-question").boundingBox();
  const title = await page.locator(".assist-title").boundingBox();
  expect(question.y).toBeGreaterThanOrEqual(title.y + title.height);
  const input = page.getByLabel("도우미에게 질문");
  const send = async (q) => {
    await input.fill(q);
    await input.press("Enter");
  };
  await send("그럼 33퍼는?");
  await send("500억 안에 뜰 확률은?");
  await expect(latest).toContainText("6.26");
  await send("공30이랑 공33");
  await expect(latest).toContainText("Gemma 4 ·");
  await latest.getByText("각각 비교 · AI 추천").click();
  await expect(latest.locator("article")).toHaveCount(2);
  await send("공30이랑 공33");
  await expect(latest).toContainText("추천 없이");
  await latest.getByText("하나라도").click();
  await expect(latest).toContainText("또는");
  await page.getByRole("button", { name: "강화", exact: true }).click();
  await page.getByRole("button", { name: /^잠재능력/ }).click();
  if (await page.getByRole("button", { name: "장비 바꾸기" }).isVisible())
    await page.getByRole("button", { name: "장비 바꾸기" }).click();
  await page.getByRole("button", { name: "거대한 공포" }).click();
  await page.getByRole("button", { name: "드메", exact: true }).click();
  await page.getByRole("button", { name: "자세히 보기" }).click();
  await expect(latest).toContainText("거대한 공포");
  await expect(latest).not.toContainText("500억");
  await send("제네무기 방무빼고 3줄은?");
  await expect(latest).toContainText("107.57억");
  await expect(latest).toContainText("공격력%·보공");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(input).toBeInViewport();
  await page.getByRole("button", { name: "새 대화" }).click();
  await expect(page.locator(".exchange")).toHaveCount(0);
});

test("설정은 이름과 상태만 보여 주고 누르면 하나씩 펼치며 삭제는 한 번 더 확인한다", async ({ page }, info) => {
  let devices = [
    { id: "a", name: "Windows · 크롬", usedAt: now, current: true },
    { id: "b", name: "안드로이드 · 삼성 인터넷", usedAt: now - 86_400_000, current: false },
  ];
  const deleted = [];
  await page.route("**/api/devices", (route) => route.fulfill({ json: devices }));
  await page.route("**/api/devices/b", (route) => {
    devices = devices.slice(0, 1);
    return route.fulfill({ status: 204 });
  });
  await page.route("**/api/devices/code", (route) =>
    route.fulfill({ json: { code: "synthetic-code", expiresAt: now + 600_000 } }),
  );
  await page.route("**/api/connection**", (route) => {
    deleted.push(route.request().method());
    return route.abort();
  });
  await page.goto("/");
  await expect(page.getByText(/지문|패스키|PIN/)).toHaveCount(0);
  await page.getByRole("button", { name: "설정", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "설정" });
  const fold = (name) => settings.locator("summary", { hasText: name }).click();
  await expect(settings.locator("summary")).toHaveText([
    /^플래그 알림/,
    "로그인된 기기2대",
    "넥슨 키연결됨",
    /^(앱 설치|홈 화면에 추가)$/,
    "로그아웃",
    "데이터 삭제",
  ]);
  await expect(settings.getByText("지금 이 기기")).toBeHidden();
  await expect(settings.getByText(/지문|패스키|PIN/)).toHaveCount(0);
  const erase = settings.getByRole("button", { name: "모두 지우기" });
  await expect(erase).toBeHidden();
  await settings.screenshot({ path: info.outputPath("closed.png") });

  await fold("로그인된 기기");
  await expect(settings.getByText("지금 이 기기")).toBeVisible();
  await settings.screenshot({ path: info.outputPath("devices.png") });
  const phone = settings.locator(".row", { hasText: "안드로이드 · 삼성 인터넷" });
  await expect(phone).toContainText(/마지막 사용 \d+일 전/);
  await phone.getByRole("button", { name: "로그아웃", exact: true }).click();
  await phone.getByRole("button", { name: "정말 로그아웃" }).click();
  await expect(phone).toHaveCount(0);
  await expect(settings.getByText("1대")).toBeVisible();
  await settings.getByRole("button", { name: "QR 만들기" }).click();
  await expect(settings.getByRole("button", { name: "링크 복사" })).toBeVisible();

  await fold("데이터 삭제");
  await expect(settings.getByRole("button", { name: "링크 복사" })).toBeHidden();
  await erase.click();
  await expect(settings.getByRole("button", { name: "정말 모두 지우기" })).toBeVisible();
  expect(deleted).toEqual([]);
  await settings.screenshot({ path: info.outputPath("erase.png") });
  await fold("넥슨 키");
  await expect(settings.getByLabel("넥슨 Open API 키")).toBeVisible();
  // 다른 줄을 열었다 돌아오면 다시 처음부터 확인한다
  await fold("데이터 삭제");
  await expect(settings.getByRole("button", { name: "모두 지우기", exact: true })).toBeVisible();
  expect(await settings.evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth)).toBe(true);
});

test("설정에서 관리 중인 캐릭터를 골라 플래그 알림을 받고 바꾸고 끈다", async ({ page }, info) => {
  const hero = (id, name) => ({ id, name, world: "루나", job: "팬텀", level: 280 });
  await page.route("**/api/dashboard", (route) =>
    route.fulfill({
      json: {
        ...dashboard,
        heroes: [hero("h", "별빛산책"), hero("i", "달빛산책"), hero("j", "쉬는캐릭터")],
        tracked: ["h", "i"],
      },
    }),
  );
  await page.route("**/api/devices", (route) => route.fulfill({ json: [] }));
  let saved = null;
  let broken = true;
  await page.route("**/api/guild/alert", (route) => {
    const { action, id } = route.request().postDataJSON();
    if (action === "status") return route.fulfill({ json: { id: saved } });
    if (action === "key") return route.fulfill({ json: { key: "AAAA" } });
    if (broken) return route.fulfill({ status: 503, json: { code: "unavailable" } });
    saved = action === "on" ? id : null;
    return route.fulfill({ status: 204 });
  });
  // 실제 알림 서비스에는 등록하지 않는다
  await page.addInitScript(() => {
    const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/synthetic", unsubscribe: async () => true };
    const registration = { pushManager: { getSubscription: async () => sub, subscribe: async () => sub } };
    const worker = {
      getRegistration: async () => registration,
      register: async () => registration,
      ready: Promise.resolve(registration),
    };
    Object.defineProperty(navigator, "serviceWorker", { value: worker });
    Notification.requestPermission = async () => "granted";
    Object.defineProperty(Notification, "permission", { value: "granted" });
  });
  await page.goto("/#/guild");
  await page.getByRole("button", { name: "길드 현황" }).click();
  await expect(page.getByLabel("길드 기준 캐릭터")).toBeVisible();
  await expect(page.getByText("플래그 알림")).toHaveCount(0);

  await page.getByRole("button", { name: "설정", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "설정" });
  const picker = settings.getByLabel("알림 받을 캐릭터");
  const row = settings.locator("summary", { hasText: "플래그 알림" });
  await expect(row).toContainText("꺼짐");
  await row.click();
  await expect(picker.locator("option")).toHaveText([/별빛산책/, /달빛산책/]);
  await picker.selectOption("i");
  await settings.screenshot({ path: info.outputPath("choose.png") });
  await settings.getByRole("button", { name: "켜기", exact: true }).click();
  await expect(settings.getByText("알림 설정에 실패했어요")).toBeVisible();
  expect(saved).toBeNull();

  broken = false;
  await settings.getByRole("button", { name: "켜기", exact: true }).click();
  await expect(row).toContainText("달빛산책");
  expect(saved).toBe("i");
  await settings.screenshot({ path: info.outputPath("active.png") });

  await expect(picker).toHaveValue("i");
  await picker.selectOption("h");
  await settings.getByRole("button", { name: "변경", exact: true }).click();
  await expect(row).toContainText("별빛산책");
  expect(saved).toBe("h");
  await settings.getByRole("button", { name: "알림 끄기" }).click();
  await expect(row).toContainText("꺼짐");
  expect(saved).toBeNull();
  expect(await settings.evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth)).toBe(true);
});

test("QR 링크로 열면 코드를 한 번만 보내 바로 들어가고, 쓴 링크면 넥슨 키 입력을 보여 준다", async ({ page }, info) => {
  let inside = false;
  let valid = true;
  const codes = [];
  await page.route("**/api/dashboard", (route) =>
    inside ? route.fulfill({ json: dashboard }) : route.fulfill({ status: 401, json: { code: "unauthorized" } }),
  );
  await page.route("**/api/auth/status", (route) => route.fulfill({ json: { started: true, keyEntry: true } }));
  await page.route("**/api/auth/code", (route) => {
    codes.push(route.request().postDataJSON().code);
    inside = valid;
    return valid ? route.fulfill({ status: 204 }) : route.fulfill({ status: 400, json: { code: "invalid_code" } });
  });
  await page.goto("/#register=ABCD-EFGH");
  await expect(page.getByRole("button", { name: "설정", exact: true })).toBeVisible();
  expect(codes).toEqual(["ABCD-EFGH"]);
  expect(page.url()).not.toContain("register");

  [inside, valid] = [false, false];
  await page.goto("about:blank");
  await page.goto("/#register=USED-CODE");
  await expect(page.getByText("이미 썼습니다")).toBeVisible();
  await expect(page.getByLabel("넥슨 Open API 키")).toBeVisible();
  expect(codes).toEqual(["ABCD-EFGH", "USED-CODE"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("entry.png") });
});
