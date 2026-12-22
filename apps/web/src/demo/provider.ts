import { parseEvents, parseHeroes, parseSchedule, recordSales, setParty, type Ledger, type Weekly } from "@memoa/core";
import demo from "@memoa/demo";
import history from "@memoa/demo/history";
import type { Provider, Snapshot } from "../provider";

const TRACKED = "memoa.demo.tracked";
const PARTY = "memoa.demo.party";

function readTracked(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(TRACKED) ?? "");
    if (Array.isArray(saved)) return saved.filter((id) => typeof id === "string");
  } catch {
    // 저장한 적이 없거나 읽을 수 없으면 기본 예시를 쓴다
  }
  return demo.tracked;
}

type PartyRow = [week: string, id: string, name: string, size: number];

function readParty(): PartyRow[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(PARTY) ?? "");
    if (Array.isArray(saved)) return saved.filter((row) => Array.isArray(row) && row.length === 4);
  } catch {
    // 저장한 적이 없거나 읽을 수 없으면 기본 인원을 쓴다
  }
  return [];
}

function buildLedger(weeks: Record<string, Weekly>): Ledger {
  let ledger: Ledger = history;
  for (const [id, weekly] of Object.entries(weeks)) ledger = recordSales(ledger, id, weekly, weekly.fetchedAt);
  for (const row of readParty()) {
    try {
      ledger = setParty(ledger, ...row);
    } catch {
      // 인원 제한을 벗어난 저장값은 무시한다
    }
  }
  return ledger;
}

/**
 * 합성 응답만 읽으며 네트워크를 쓰지 않는다. 시계는 예시 시각에서 시작해 흐르고
 * ?now=2026-12-24T00:00:00%2B09:00 으로 바꿀 수 있다.
 */
export function demoProvider(search: string): Provider {
  const requested = Date.parse(new URLSearchParams(search).get("now") ?? "");
  const base = Number.isNaN(requested) ? Date.parse(demo.now) : requested;
  const opened = performance.now();
  const now = () => base + Math.floor(performance.now() - opened);
  const load = async (): Promise<Snapshot> => {
    const weeks = Object.fromEntries(
      Object.entries(demo.schedules).map(([id, { fetchedAt, response }]) => [
        id,
        { ...parseSchedule(response), fetchedAt: Date.parse(fetchedAt) },
      ]),
    );
    return {
      now: now(),
      source: "mock",
      connected: true,
      deviceRegistered: true,
      tracked: readTracked(),
      heroes: parseHeroes(demo.roster, (id) => id),
      events: parseEvents(demo.events),
      eventsAt: null,
      weeks,
      ledger: buildLedger(weeks),
    };
  };
  return {
    now,
    load,
    saveTracked: async (ids) => {
      localStorage.setItem(TRACKED, JSON.stringify(ids));
      return { now: now(), tracked: ids };
    },
    saveParty: async (week, id, name, size) => {
      const others = readParty().filter((row) => row[0] !== week || row[1] !== id || row[2] !== name);
      localStorage.setItem(PARTY, JSON.stringify([...others, [week, id, name, size]]));
      return { now: now(), ledger: (await load()).ledger };
    },
  };
}
