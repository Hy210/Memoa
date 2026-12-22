import { parseEvents, parseHeroes, parseSchedule } from "@memoa/core";
import type { Provider } from "../provider";
import demo from "./demo.json";

const TRACKED = "memoa.demo.tracked";

function readTracked(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(TRACKED) ?? "");
    if (Array.isArray(saved)) return saved.filter((id) => typeof id === "string");
  } catch {
    // 저장한 적이 없거나 읽을 수 없으면 기본 예시를 쓴다
  }
  return demo.tracked;
}

/**
 * 합성 응답만 읽으며 네트워크를 쓰지 않는다. 시계는 예시 시각에서 시작해 흐르고
 * ?now=2026-12-24T00:00:00%2B09:00 으로 바꿀 수 있다.
 */
export function demoProvider(search: string): Provider {
  const requested = Date.parse(new URLSearchParams(search).get("now") ?? "");
  const base = Number.isNaN(requested) ? Date.parse(demo.now) : requested;
  const opened = performance.now();
  return {
    now: () => base + Math.floor(performance.now() - opened),
    saveTracked: (ids) => localStorage.setItem(TRACKED, JSON.stringify(ids)),
    snapshot: () => ({
      tracked: readTracked(),
      heroes: parseHeroes(demo.roster, (id) => id),
      events: parseEvents(demo.events),
      weeks: Object.fromEntries(
        Object.entries(demo.schedules).map(([id, { fetchedAt, response }]) => [
          id,
          { ...parseSchedule(response), fetchedAt: Date.parse(fetchedAt) },
        ]),
      ),
    }),
  };
}
