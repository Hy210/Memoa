import type { Reply } from "./interpret";
import type { AssistantQuery } from "./router";

export const examples = [
  "이번 주 숙제 뭐 남았어?",
  "이번 주 썬데이 뭐야?",
  "지금 낀 무기 22성 얼마야?",
  "미트라 윗잠 공30% 메소로 하면 얼마야?",
];
/** 버튼으로 내미는 질문. AI 없이 바로 답한다 */
export const shortcuts: [string, AssistantQuery][] = [
  ["이번 주 숙제 뭐 남았어?", { tool: "숙제", view: "남은것", week: "이번주" }],
  ["누가 아직 보스 안 끝났어?", { tool: "숙제", view: "캐릭터별", week: "이번주" }],
  ["이번 주 얼마 벌었어?", { tool: "수익", view: "합계", week: "이번주" }],
  ["남은 보스 중 뭐가 제일 비싸?", { tool: "수익", view: "남은금액", week: "이번주" }],
  ["이번 주 썬데이 뭐야?", { tool: "이벤트", view: "찾기", find: "썬데이" }],
  ["곧 끝나는 이벤트는?", { tool: "이벤트", view: "마감" }],
  ["내 전투력 몇이야?", { tool: "정보", view: "전투력" }],
  ["지금 낀 무기 22성 얼마야?", { tool: "스타포스", view: "비용", item: "지금 낀 무기", to: 22 }],
];
const plain = (text: string) => text.replace(/[\s?]/g, "");
export const shortcutOf = (question: string) => shortcuts.find(([text]) => plain(text) === plain(question))?.[1];
export const guide = (message: string): Extract<Reply, { kind: "ask" }> => ({
  kind: "ask",
  message,
  choices: [...shortcuts.map(([text]) => text), "미트라 윗잠 공30%"],
});
export const help = guide("숙제, 보스 수익, 이벤트, 캐릭터 정보, 스타포스, 잠재능력 비용을 물어볼 수 있어요.");
