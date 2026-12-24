import { test, expect } from "@playwright/test";

const now = Date.parse("2026-12-23T10:00:00+09:00");
const dashboard = {
  now,
  source: "nexon",
  connected: true,
  deviceRegistered: true,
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
    if (url.pathname === "/api/auth/status") return route.fulfill({ json: { registered: false, keyEntry: true } });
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
