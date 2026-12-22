import demo from "@memoa/web/demo";
import type { Transport } from "./nexon";

/** 이 캐릭터를 조회하면 해당 상태로 응답한다. 화면에서 실패를 재현할 때 쓴다. */
const MISSING = "demo-5"; // 여름여우: 404
const LIMITED = "demo-12"; // 429, 1분 대기

const schedules: Record<string, { response: unknown }> = demo.schedules;
const samples = Object.values(schedules);
const DAY = 86_400_000;

/** 이벤트 기간을 예시 시각 기준에서 오늘 기준으로 옮긴다. */
function events(now: number) {
  const shift = Math.floor((now - Date.parse(demo.now)) / DAY) * DAY;
  const move = (value: string) => new Date(Date.parse(value) + shift).toISOString();
  return {
    event_notice: demo.events.event_notice.map((notice) => ({
      ...notice, date_event_start: move(notice.date_event_start), date_event_end: move(notice.date_event_end),
    })),
  };
}

/** 합성 응답만 돌려주는 가짜 넥슨. 네트워크를 쓰지 않는다. 계정 b는 캐릭터가 다르다. */
export const mockTransport = (now: () => number): Transport => async (request) => {
  const url = new URL(request.url);
  const second = request.headers.get("x-nxopen-api-key") === "b";
  const prefix = second ? "b-" : "";
  if (url.pathname.endsWith("/character/list"))
    return Response.json({
      account_list: demo.roster.account_list.map((account) => ({
        character_list: account.character_list
          .filter((_, index) => !second || index % 3 === 0)
          .map((row) => ({ ...row, ocid: prefix + row.ocid, character_name: second ? `${row.character_name}둘` : row.character_name })),
      })),
    });
  if (url.pathname.endsWith("/notice-event")) return Response.json(events(now()));
  if (url.pathname.endsWith("/scheduler/character-state")) {
    const id = (url.searchParams.get("ocid") ?? "").slice(prefix.length);
    if (id === LIMITED) return new Response(null, { status: 429, headers: { "Retry-After": "60" } });
    const sample = schedules[id] ?? samples[Number(id.replace(/\D/g, "")) % samples.length];
    if (id !== MISSING && sample) return Response.json(sample.response);
  }
  return new Response(null, { status: 404 });
};
