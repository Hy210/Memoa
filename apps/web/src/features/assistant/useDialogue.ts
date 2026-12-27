import {
  crossCheck,
  hasClues,
  fillItem,
  joinAnswer,
  interpretAll,
  starEquipment,
  tidy,
  maskNames,
  mentionsWorn,
  partOf,
  phrase,
  saidPart,
  checkName,
  readRoute,
  takeCube,
  takeGrade,
  takeHero,
  unsupported,
  withoutCall,
  withoutStars,
  writePlan,
  writeRoute,
  type AssistantQuery,
  type Plan,
  type Relation,
  type Reply,
  type StarQuery,
} from "@memoa/core/assistant";
import type { AiUsage } from "@memoa/contracts";
import type { Hero } from "@memoa/core";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Provider } from "../../provider";
import { isSignedOut } from "../../server/errors";
import { gearOf } from "../../artwork";
import { solve, type Answer } from "./PotentialCard";
import { guide, help, shortcutOf } from "./shortcuts";
import { loadPerson, type ToolSource } from "./tools";

type Live = NonNullable<Provider["live"]>;

export type Turn = {
  id: number;
  question: string;
  /** 되물은 뒤의 짧은 답이면 앞 질문과 이은 말. 아니면 question과 같다 */
  full: string;
  answers?: Answer[];
  /** 기록이나 조회로 답하는 질문 */
  record?: { query: AssistantQuery; missing?: string };
  ask?: Extract<Reply, { kind: "ask" }>;
  /** 확신할 수 없어 사용자가 골라야 하는 해석 */
  picks?: Plan[][];
  relation?: Extract<Reply, { kind: "relation" }>;
  suggested?: Relation | null;
  status?: string;
  /** 질문을 무엇이 읽었는지. 없으면 규칙이다 */
  by?: "AI" | "직접 설정";
  /** AI 답을 기다리는 중 */
  thinking?: boolean;
  before?: Plan;
};
class Late extends Error {}
/** 정해진 시간 안에 온 답만 쓴다. 이미 시작한 서버 호출은 멈추지 않는다. */
function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: number;
  const late = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Late()), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}
/** 잠재능력과 등업을 묻는 말, 스타포스를 묻는 말 */
const ENHANCE =
  /윗잠|에디|아랫잠|밑잠|잠재|쿨\s*\d\s*초|쌍[크드메보공마]|드메|등업|승급|레전|유니크|미라클|에픽(?!\s*던전)|유효|[1-3한두세]\s*줄|보보|공공|마마/;
const STAR = /\d\s*성|스타포스|스포|흔적|복구|노작/;
const failure = (error: unknown) =>
  error instanceof Late ? "AI 응답이 늦어 규칙으로만 읽었어요." : "AI에 연결하지 못해 규칙으로만 읽었어요.";
/** 이어지는 질문의 기준으로 삼을 답. 큐브 등급 때문에 안 되는 목표는 낮춰 물을 수 있게 남긴다. */
const keeps = ({ plan, result }: Answer) => !!result || !!plan.cube;

/** 규칙이 읽은 질문 */
interface Reading {
  text: string;
  grade: ReturnType<typeof takeGrade>;
  reply: Reply;
  apply(plans: Plan[]): Answer[];
}

export interface DialogueOptions extends Pick<Live, "suggest" | "aiUsage" | "readQuestion" | "routeQuestion"> {
  /** 대표 캐릭터. ‘본캐’로 부른다 */
  lead?: Hero;
  /** 도우미에서 고른 캐릭터 */
  hero?: Hero;
  records: Pick<ToolSource, "heroes" | "person">;
  onExpired(): void;
}

/**
 * 질문을 읽어 답을 만들고 대화를 기억한다. 화면은 돌려받은 대화를 그리기만 한다.
 * 순서: 큐브와 등급 말 떼기 → 규칙 → AI로 도구 고르기 → 도구나 잠재능력 해석.
 */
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
  /** 질문 하나를 규칙으로 읽는다. 큐브와 등급 말은 코드가 먼저 떼어 내고 나머지만 규칙과 AI가 읽는다. */
  function read(question: string, prior: Plan | null | undefined, relation?: Relation) {
    // 다른 부위를 말했으면 직전 답의 장비를 잇지 않는다
    const part = saidPart(question);
    const before = part && prior && part !== partOf(prior.item) ? undefined : prior;
    const taken = takeCube(withoutCall(question));
    const grade = takeGrade(taken.text, before ?? undefined, taken.cube?.id);
    const text = tidy(grade.kind === "rest" ? grade.text : taken.text);
    const reply: Reply =
      grade.kind === "plans"
        ? grade
        : grade.kind === "ask"
          ? { ...grade, final: true }
          : interpretAll(text, before ?? undefined, relation);
    /** 질문에 적은 큐브를 쓴다. 적지 않았으면 같은 장비를 이어 물을 때만 직전 큐브를 잇고, 아니면 메소로 계산한다. */
    const apply = (plans: Plan[]) =>
      solve(
        plans.map((plan) => {
          const additional = taken.cube?.additional ?? plan.additional;
          const same = before?.item.name === plan.item.name && before.additional === additional;
          const next = { ...plan, additional, cube: taken.cube?.id ?? (same ? before.cube : undefined) };
          const said = grade.kind === "rest" ? grade : undefined;
          const kept = same && !said?.reset ? before : undefined;
          const start = grade.kind === "plans" ? plan.start : (said?.start ?? kept?.start);
          // 천장은 등급과 재설정 방법마다 따로 쌓이므로 둘 다 같을 때만 잇는다
          const piled = kept?.start === start && kept?.cube === next.cube ? kept?.stack : undefined;
          return {
            ...next,
            start,
            miracle: grade.kind === "plans" ? plan.miracle : (said?.miracle ?? kept?.miracle),
            stack: start && ((grade.kind === "plans" || grade.kind === "rest" ? grade.stack : undefined) ?? piled),
          };
        }),
      );
    return { text, cube: taken.cube, grade, reply, apply };
  }
  function send(raw: string, relation?: Relation, before: Plan | undefined | null = last) {
    const question = raw.trim();
    if (!question) return;
    const seq = ++id.current;
    // 되물은 말에 장비나 등급만 답했으면 앞 질문에 이어 읽는다
    const asked = turns.at(-1);
    const joined = asked?.ask && ENHANCE.test(asked.full) ? joinAnswer(asked.full, withoutCall(question)) : null;
    const full = joined ?? question;
    // 다른 내 캐릭터를 말했으면 그 캐릭터의 장비로 읽는다
    const whose = takeHero(full, records.heroes, lead);
    const first = read(whose.text, before, relation);
    const { apply, reply } = first;
    if (first.cube && !first.text && before) {
      const answers = apply([before]);
      if (keeps(answers[0]!)) setLast(answers[0]!.plan);
      setTurns((old) => [...old.slice(-39), { id: seq, question, full, answers, status: "직전 조건에 큐브만 바꿈" }]);
      return;
    }
    // 누구인지 말하지 않은 질문은 지금 고른 캐릭터로 정해, 나중에 캐릭터를 바꿔도 지난 답은 그대로 둔다.
    const mine = (query: AssistantQuery): AssistantQuery =>
      (query.tool === "정보" || query.tool === "스타포스") && !query.hero && !query.name && hero
        ? { ...query, hero: hero.id }
        : query;
    const shortcut = shortcutOf(withoutCall(question));
    if (shortcut) {
      setLast(undefined);
      setTurns((old) => [...old.slice(-39), { id: seq, question, full, record: { query: mine(shortcut) } }]);
      return;
    }
    const turn: Turn = { id: seq, question, full, before: before ?? undefined };
    let by: Turn["by"];
    const finish = (change: Partial<Turn>) => {
      setTurns((old) =>
        old.map((t) => (t.id === seq ? { ...t, thinking: false, status: undefined, by, ...change } : t)),
      );
      // 그사이 다른 질문을 했으면 이어지는 계산의 기준을 바꾸지 않는다.
      if (id.current !== seq) return;
      if (change.record) setLast(undefined);
      const answer = change.answers?.length === 1 ? change.answers[0] : undefined;
      if (answer && keeps(answer)) setLast(answer.plan);
    };
    if (reply.kind === "plans") {
      turn.status = relation && "선택한 조건으로 계산";
      turn.answers = apply(reply.plans);
      if (turn.answers.length === 1 && keeps(turn.answers[0]!)) setLast(turn.answers[0]!.plan);
    } else if (reply.kind === "ask") {
      const own = hasClues(first.text) || reply.final ? reply : help;
      // AI 답이 없어도 코드가 찾은 조건이 있으면 확인을 받아 계산한다. extra는 함께 물어본 답이다.
      const settle = (now: Reading, answer: unknown, failed?: string, extra: Partial<Turn> = {}) => {
        const checked = crossCheck(now.text, answer, before ?? undefined);
        if (checked.kind === "plans")
          finish({ ...extra, answers: now.apply(checked.plans), status: "AI와 규칙의 해석이 일치해요." });
        else if (checked.kind === "pick")
          finish({
            ...extra,
            picks: checked.options.map((plans) => now.apply(plans).map((x) => x.plan)),
            status: failed,
          });
        else finish({ ...extra, ask: checked.kind === "outside" ? unsupported : own, status: failed });
      };
      const prior = turns.findLast((t) => t.record || t.answers);
      const priorStar = prior?.record?.query.tool === "스타포스" ? prior.record.query : undefined;
      /** 빠진 장비와 등급을 착용 장비나 직전 스타포스 답의 장비로 채워 다시 읽는다. 조회하지 못하면 이름만으로 찾는다. */
      const refill = async (text: string): Promise<Reading & { note?: string }> => {
        const { person } = records;
        const mine = !!whose.hero || mentionsWorn(text) || !priorStar?.item;
        const who =
          !mine && priorStar?.name
            ? { name: priorStar.name }
            : (!mine && priorStar?.hero) || whose.hero?.id || hero?.id;
        const target = typeof who === "string" ? { id: who } : who;
        const found = person && target ? await loadPerson(person, target, "gear").catch(() => null) : null;
        const gear = found?.gear ?? [];
        const star = whose.hero
          ? null
          : priorStar?.item
            ? starEquipment(priorStar.item, gear)
            : saidPart(text) && before
              ? before.item
              : null;
        const magic = !!found && gearOf(found.profile.job)?.stat === "인";
        const filled = fillItem(text, gear, star, magic);
        const now = filled.text === whose.text ? first : read(filled.text, before);
        const { worn } = filled;
        return {
          ...now,
          note:
            worn &&
            `${whose.hero ? `${whose.hero.name} · ` : ""}착용 중인 ${worn.name} 기준${worn.potential ? ` · 지금 ${worn.potential.grade}` : ""}`,
        };
      };
      const readPotential = async (said = whose.text, extra?: Partial<Turn>) => {
        const now = await refill(said);
        if (now.reply.kind === "plans")
          return finish({ ...extra, answers: now.apply(now.reply.plans), status: now.note });
        if ((now.reply.kind === "ask" && now.reply.final) || !readQuestion)
          return finish({ ...extra, ask: extra ? own : now.reply.kind === "ask" ? now.reply : own });
        try {
          const { answer } = await within(readQuestion(now.text, before ? writePlan(before) : null), 8000);
          settle(now, answer, undefined, extra);
        } catch (e) {
          if (id.current === seq && isSignedOut(e)) onExpired();
          else settle(now, null, failure(e), extra);
        }
      };
      if (first.grade.kind === "ask" || (routeQuestion && question.length <= 160)) {
        turn.thinking = true;
        turn.status = "질문을 해석하고 있어요.";
        const { heroes } = records;
        const mask = (text: string) => maskNames(text, heroes, lead);
        /** 장비나 등급만 빠진 강화 질문은 AI에 묻지 않고 채워서 읽는다. 직전 스타포스 질문을 이어받지 않게 한다. */
        const readHere = async () => {
          if (!ENHANCE.test(full) || STAR.test(full)) return false;
          const now = await refill(whose.text);
          if (now.reply.kind === "plans") {
            finish({ answers: now.apply(now.reply.plans), status: now.note });
            return true;
          }
          // 등업 질문에서 되물을 말은 규칙이 정한다
          if (now.reply.kind !== "ask" || now.grade.kind !== "ask") return false;
          finish({ ask: now.reply });
          return true;
        };
        const askRouter = async () =>
          routeQuestion &&
          within(
            routeQuestion(
              mask(withoutCall(full)),
              prior
                ? {
                    question: mask(withoutCall(prior.full || prior.question)),
                    answer: writeRoute(prior.record?.query ?? null, heroes),
                  }
                : null,
            ),
            6000,
          );
        void readHere()
          .then((done) => {
            if (done) return null;
            // 스타포스를 함께 물었으면 도구 고르기에 맡긴다
            if (first.grade.kind !== "ask" || (routeQuestion && STAR.test(full))) return askRouter();
            finish({ ask: reply });
            return null;
          })
          .then(
            (reading) => {
              if (!reading) return;
              const { answer } = reading;
              by = "AI";
              const route = readRoute(answer, heroes);
              if (route && "query" in route) {
                const record = {
                  query: mine(checkName(route.query, full, prior?.record?.query)),
                  missing: route.missing,
                };
                return route.tool === "함께" ? readPotential(withoutStars(whose.text), { record }) : finish({ record });
              }
              if (route?.tool === "복합")
                return finish({ ask: guide("여러 가지를 엮은 질문은 아직 답하지 못해요. 하나씩 물어봐 주세요.") });
              // 갈래를 잘못 골랐어도 장비와 목표가 보이면 잠재능력으로 읽는다.
              if (route?.tool === "강화" || crossCheck(first.text, null, before ?? undefined).kind === "pick")
                return readPotential();
              finish({ ask: reply.final ? reply : hasClues(first.text) ? unsupported : help });
            },
            (e) => {
              if (id.current === seq && isSignedOut(e)) onExpired();
              else if (reply.final) finish({ ask: reply });
              else settle(first, null, failure(e));
            },
          )
          .finally(refreshUsage);
      } else turn.ask = own;
    } else {
      turn.relation = reply;
      if (suggest) {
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
        void suggest(reply.phrase)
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
