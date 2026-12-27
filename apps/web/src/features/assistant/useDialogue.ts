import {
  lastAfter,
  listen,
  phrase,
  solve,
  type AssistantQuery,
  type Plan,
  type Ports,
  type Relation,
  type StarQuery,
  type Told,
} from "@memoa/core/assistant";
import type { AiUsage } from "@memoa/contracts";
import type { Hero } from "@memoa/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { gearOf } from "../../artwork";
import type { Provider } from "../../provider";
import { isSignedOut } from "../../server/errors";
import { loadPerson, type ToolSource } from "./tools";

type Live = NonNullable<Provider["live"]>;

export interface Turn extends Omit<Told, "by"> {
  id: number;
  by?: Told["by"] | "직접 설정";
  suggested?: Relation | null;
  /** 조회나 AI 답을 기다리는 중 */
  thinking?: boolean;
  before?: Plan;
}
class Late extends Error {}
/** 정해진 시간 안에 온 답만 쓴다. 이미 시작한 서버 호출은 멈추지 않는다. */
function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: number;
  const late = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Late()), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}
const failure = (error: unknown) =>
  error instanceof Late ? "AI 응답이 늦어 규칙으로만 읽었어요." : "AI에 연결하지 못해 규칙으로만 읽었어요.";

export interface DialogueOptions extends Pick<Live, "suggest" | "aiUsage" | "readQuestion" | "routeQuestion"> {
  /** 대표 캐릭터. ‘본캐’로 부른다 */
  lead?: Hero;
  /** 도우미에서 고른 캐릭터 */
  hero?: Hero;
  records: Pick<ToolSource, "heroes" | "person">;
  onExpired(): void;
}

/** 질문을 듣고 답을 대화로 기억한다. 질문을 읽는 순서는 코어의 listen이 정하고, 화면은 돌려받은 대화를 그리기만 한다. */
export function useDialogue({
  lead,
  hero,
  records,
  suggest,
  aiUsage,
  readQuestion,
  routeQuestion,
  onExpired,
}: DialogueOptions) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [last, setLast] = useState<Plan>();
  const id = useRef(0);
  useEffect(
    () => () => {
      id.current++;
    },
    [],
  );
  const [usage, setUsage] = useState<AiUsage>();
  const refreshUsage = useCallback(() => {
    // 게이지는 참고용이라 실패하면 마지막 값을 그대로 둔다.
    void aiUsage?.().then(setUsage, () => {});
  }, [aiUsage]);
  useEffect(refreshUsage, [refreshUsage]);
  function send(raw: string, relation?: Relation, before: Plan | undefined | null = last) {
    const question = raw.trim();
    if (!question) return;
    const seq = ++id.current;
    const { heroes, person } = records;
    const ports: Ports = {
      gear:
        person &&
        (async (who) => {
          const { gear = [], profile } = await loadPerson(person, who, "gear");
          return { gear, magic: gearOf(profile.job)?.stat === "인" };
        }),
      route: routeQuestion && (async (...args) => (await within(routeQuestion(...args), 6000)).answer),
      read: readQuestion && (async (...args) => (await within(readQuestion(...args), 8000)).answer),
      explain: (error) => {
        if (id.current !== seq || !isSignedOut(error)) return failure(error);
        onExpired();
        return null;
      },
    };
    const { full, heard, later } = listen(question, { turns, before, relation, heroes, lead, hero }, ports);
    const turn: Turn = { id: seq, question, full, before: before ?? undefined, ...heard };
    setLast((old) => lastAfter(heard, old));
    if (later) {
      turn.thinking = true;
      turn.status = "질문을 해석하고 있어요.";
      void later
        .then((change) => {
          if (!change) return;
          setTurns((old) =>
            old.map((t) => (t.id === seq ? { ...t, thinking: false, status: undefined, ...change } : t)),
          );
          // 그사이 다른 질문을 했으면 이어지는 계산의 기준을 바꾸지 않는다.
          if (id.current === seq) setLast((old) => lastAfter(change, old));
        })
        .finally(refreshUsage);
    }
    if (heard.relation && suggest) {
      const start = performance.now();
      turn.thinking = true;
      turn.status = "두 조건의 관계를 해석하고 있어요.";
      const recommend = (value: Relation | null, error?: string) => {
        const seconds = ((performance.now() - start) / 1000).toFixed(2);
        const status = error
          ? error + " · 추천 없이 직접 선택해 주세요."
          : "Gemma 4 · " +
            seconds +
            "초 · " +
            (value ? "추천을 확인하고 선택해 주세요." : "의도가 모호해요. 직접 선택해 주세요.");
        setTurns((old) => old.map((t) => (t === turn ? { ...t, thinking: false, suggested: value, status } : t)));
      };
      const timer = window.setTimeout(() => recommend(null, "AI 응답 시간 초과"), 10000);
      void suggest(heard.relation.phrase)
        .then(
          (r) => recommend(r.relation),
          (e) => {
            if (id.current === seq && isSignedOut(e)) onExpired();
            else recommend(null, "AI 연결 실패");
          },
        )
        .finally(() => {
          clearTimeout(timer);
          refreshUsage();
        });
    }
    setTurns((old) => [...old.slice(-39), turn]);
  }
  /** 창에서 고른 조건으로 새로 답하거나, 답 카드에서 열었으면 그 답을 고친다. */
  function calculateStars(query: StarQuery, turn?: number) {
    if (turn !== undefined) {
      setTurns((old) => old.map((x) => (x.id === turn ? { ...x, record: { query } } : x)));
      return;
    }
    const seq = ++id.current;
    setLast(undefined);
    const item = query.item?.replace(/^[@#]/, "") ?? "장비";
    setTurns((old) => [
      ...old.slice(-39),
      { id: seq, question: `${item} ${query.from}성에서 ${query.to}성`, full: "", record: { query }, by: "직접 설정" },
    ]);
  }
  /** 그 답만 미라클 타임을 켜거나 끄고 다시 계산한다 */
  function changeMiracle(turn: Turn, index: number, on: boolean) {
    const answers = turn.answers!.map((answer, i) =>
      i === index ? solve([{ ...answer.plan, miracle: on }])[0]! : answer,
    );
    setTurns((old) => old.map((x) => (x.id === turn.id ? { ...x, answers } : x)));
    if (answers.length === 1 && id.current === turn.id) setLast(answers[0]!.plan);
  }
  function calculate(plan: Plan) {
    const seq = ++id.current;
    setLast(plan);
    setTurns((old) => [
      ...old.slice(-39),
      {
        id: seq,
        question: phrase(plan),
        full: "",
        answers: solve([plan]),
        status: "고른 장비로 계산",
        by: "직접 설정",
      },
    ]);
  }
  function pick(turn: Turn, plans: Plan[]) {
    setTurns((old) =>
      old.map((t) =>
        t.id === turn.id ? { ...t, picks: undefined, answers: solve(plans), status: "선택한 조건으로 계산" } : t,
      ),
    );
    // 지난 질문을 뒤늦게 고른 경우에는 이어지는 계산의 기준을 바꾸지 않는다.
    if (plans.length === 1 && id.current === turn.id) setLast(plans[0]);
  }
  /** 답 카드에서 바꾼 조건은 그 답에만 반영한다. */
  const change = (turn: number, query: AssistantQuery) =>
    setTurns((old) => old.map((x) => (x.id === turn ? { ...x, record: { query } } : x)));
  function reset() {
    id.current++;
    setTurns([]);
    setLast(undefined);
  }
  return { turns, last, usage, send, pick, change, changeMiracle, calculate, calculateStars, reset };
}
