import { expect, test } from "vitest";
import demo from "../../../apps/web/src/demo/demo.json";
import { parseSchedule, progressOf, recordSales, revenueOf, weekOf } from "../src/index";
import golden from "./fixtures/golden.json";
import schedules from "./fixtures/schedules.json";

// golden.json은 tools/golden이 DuskMaple의 C# 코드로 만든 결과다.
const inputs: Record<string, unknown> = {
  ...schedules,
  ...Object.fromEntries(Object.entries(demo.schedules).map(([id, record]) => [id, record.response])),
};

test("비교 대상이 빠지지 않았다", () => {
  expect(Object.keys(golden.cases).sort()).toEqual(Object.keys(inputs).sort());
});

test.each(Object.entries(golden.cases))("C# 결과와 같다: %s", (name, expected) => {
  const parsed = parseSchedule(inputs[name]);
  const plain = (items: { name: string; status: string; done: boolean | null }[]) =>
    items.map(({ name, status, done }) => ({ name, status, done }));
  const at = Date.parse("2026-12-22T04:00:00Z");
  const revenue = revenueOf(recordSales({}, "a", { fetchedAt: at, bosses: parsed.bosses }, at), weekOf(at), "a");
  expect({
    bosses: plain(parsed.bosses),
    monthly: plain(parsed.monthly),
    guild: plain(parsed.guild),
    quests: plain(parsed.quests),
    epic: plain(parsed.epic),
    progress: progressOf(parsed.bosses),
    revenue: revenue?.total,
    unpriced: revenue?.unknown,
  }).toEqual(expected);
});

test("주차 ID가 C# 결과와 같다", () => {
  for (const [at, week] of Object.entries(golden.weeks)) expect(weekOf(Date.parse(at)), at).toBe(week);
});
