import { useCallback, useEffect, useRef, useState } from "react";
import {
  crossCheck,
  hasClues,
  interpret,
  maskNames,
  mentionsWorn,
  phrase,
  readRoute,
  spellWorn,
  takeCube,
  takeGrade,
  unsupported,
  withoutCall,
  withoutStars,
  writePlan,
  writeRoute,
  type AssistantQuery,
  type Equipment,
  type Plan,
  type Relation,
  type Reply,
  type StarQuery,
} from "@memoa/core/assistant";
import type { AiUsage } from "@memoa/contracts";
import type { Hero } from "@memoa/core";
import type { Provider } from "../../provider";
import { isSignedOut } from "../../server/errors";
import { HeroLook, type LoadLook } from "../../components/HeroLook";
import { Face, Sprite } from "../../components/marks";
import { art, gearOf } from "../../artwork";
import { AiGauge } from "./AiGauge";
import { ManualDialog } from "./ManualDialog";
import { EventCard } from "./EventCard";
import { PersonCard } from "./PersonCard";
import { planLabel, PotentialCard, settled, solve, type Answer } from "./PotentialCard";
import { RecordCard } from "./RecordCard";
import { examples, guide, help, shortcutOf } from "./shortcuts";
import { StarCard } from "./StarCard";
import { StarDialog } from "./StarDialog";
import { EnhanceMenu } from "./EnhanceMenu";
import { loadPerson, useMiracle, useSettings, type ToolSource } from "./tools";
import "./assistant.css";

type Props = {
  /** 대표 캐릭터. 처음에 고른 상태로 연다 */
  lead?: Hero;
  look?: LoadLook;
  records: Omit<ToolSource, "me" | "look">;
  feedback?: NonNullable<Provider["live"]>["feedback"];
  suggest?: NonNullable<Provider["live"]>["suggest"];
  aiUsage?: NonNullable<Provider["live"]>["aiUsage"];
  readQuestion?: NonNullable<Provider["live"]>["readQuestion"];
  routeQuestion?: NonNullable<Provider["live"]>["routeQuestion"];
  onExpired(): void;
};
type Turn = {
  id: number;
  question: string;
  answers?: Answer[];
  /** 기록이나 조회로 답하는 질문 */
  record?: { query: AssistantQuery; missing?: string };
  ask?: Extract<Reply, { kind: "ask" }>;
  /** 확신할 수 없어 사용자가 골라야 하는 해석 */
  picks?: Plan[][];
  relation?: Extract<Reply, { kind: "relation" }>;
  suggested?: Relation | null;
  status?: string;
  /** AI 답을 기다리는 중 */
  thinking?: boolean;
  before?: Plan;
};
/** 열려 있는 강화 창. turn이 있으면 그 답의 조건을 바꾼다 */
type Enhance =
  { kind: "메뉴" } | { kind: "잠재능력"; item?: Equipment } | { kind: "스타포스"; query?: StarQuery; turn?: number };
// 휴대폰에서는 예시 질문까지 한 화면에 들어오게 작게 보여 준다
const SCALE = matchMedia("(max-width: 719px)").matches ? 1 : 2;
const labels = { 비교: "각각 비교", 대안: "하나라도", 동시: "모두 충족", 변경: "뒤 조건으로 변경" };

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
/** 이어지는 질문의 기준으로 삼을 답. 큐브 등급 때문에 안 되는 목표는 낮춰 물을 수 있게 남긴다. */
const keeps = ({ plan, result }: Answer) => !!result || !!plan.cube;

function Feedback({ feedback, onExpired }: Pick<Props, "feedback" | "onExpired">) {
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  if (!feedback) return null;
  if (status === "sent") return <small>오류 유형을 보냈어요.</small>;
  return (
    <details className="assist-feedback">
      <summary>답변 오류 신고</summary>
      <small>
        {status === "error"
          ? "전송에 실패했어요. 다시 선택해 주세요."
          : "유형을 누르면 해당 건수만 집계해요. 질문과 답변은 보내지 않아요."}
      </small>
      <div className="suggestions">
        {(["장비", "옵션", "수치", "맥락", "계산"] as const).map((reason) => (
          <button
            key={reason}
            disabled={status === "sending"}
            onClick={() => {
              setStatus("sending");
              void feedback(reason).then(
                () => setStatus("sent"),
                (e) => {
                  if (isSignedOut(e)) onExpired();
                  else setStatus("error");
                },
              );
            }}
          >
            {reason}
          </button>
        ))}
      </div>
    </details>
  );
}
export default function Assistant({
  lead,
  look,
  records,
  suggest,
  aiUsage,
  readQuestion,
  routeQuestion,
  feedback,
  onExpired,
}: Props) {
  const [picked, setPicked] = useState<string>();
  const hero = records.heroes.find(({ id }) => id === picked) ?? lead;
  const source: ToolSource = { ...records, look, me: hero };
  const gear = hero ? gearOf(hero.job) : null;
  const [settings, saveSettings] = useSettings();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [last, setLast] = useState<Plan>();
  const [input, setInput] = useState("");
  const [enhance, setEnhance] = useState<Enhance | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useRef(0);
  useEffect(
    () => () => {
      id.current++;
    },
    [],
  );
  const miracle = useMiracle(
    source,
    turns.some((t) => t.answers?.some(({ plan }) => plan.start)),
  );
  const [usage, setUsage] = useState<AiUsage>();
  const refreshUsage = useCallback(() => {
    // 게이지는 참고용이라 실패하면 마지막 값을 그대로 둔다.
    void aiUsage?.().then(setUsage, () => {});
  }, [aiUsage]);
  useEffect(refreshUsage, [refreshUsage]);
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    // 답이 화면보다 길면 질문부터 보여 준다.
    const hidden = el.getBoundingClientRect().top - (el.lastElementChild?.getBoundingClientRect().top ?? Infinity);
    if (hidden > 0) el.scrollTop -= hidden;
  }, [turns]);
  function send(raw: string, relation?: Relation, before: Plan | undefined | null = last) {
    const question = raw.trim();
    if (!question) return;
    const seq = ++id.current;
    setInput("");
    setEnhance(null);
    const taken = takeCube(withoutCall(question));
    // 등급 말은 코드가 먼저 떼어 내고 나머지만 규칙과 AI가 읽는다.
    const grade = takeGrade(taken.text, before ?? undefined, taken.cube?.id);
    if (grade.kind === "rest") taken.text = grade.text;
    /** 질문에 적은 큐브를 쓴다. 적지 않았으면 같은 장비를 이어 물을 때만 직전 큐브를 잇고, 아니면 메소로 계산한다. */
    const apply = (plans: Plan[]) =>
      solve(
        plans.map((plan) => {
          const additional = taken.cube?.additional ?? plan.additional;
          const same = before?.item.name === plan.item.name && before.additional === additional;
          const next = { ...plan, additional, cube: taken.cube?.id ?? (same ? before.cube : undefined) };
          const read = grade.kind === "rest" ? grade : undefined;
          const kept = same && !read?.reset ? before : undefined;
          const start = grade.kind === "plans" ? plan.start : (read?.start ?? kept?.start);
          // 천장은 등급과 재설정 방법마다 따로 쌓이므로 둘 다 같을 때만 잇는다
          const piled = kept?.start === start && kept?.cube === next.cube ? kept?.stack : undefined;
          return {
            ...next,
            start,
            miracle: grade.kind === "plans" ? plan.miracle : (read?.miracle ?? kept?.miracle),
            stack: start && ((grade.kind === "plans" || grade.kind === "rest" ? grade.stack : undefined) ?? piled),
          };
        }),
      );
    if (taken.cube && !taken.text && before) {
      const answers = apply([before]);
      if (keeps(answers[0]!)) setLast(answers[0]!.plan);
      setTurns((old) => [...old.slice(-39), { id: seq, question, answers, status: "직전 조건에 큐브만 바꿈" }]);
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
      setTurns((old) => [...old.slice(-39), { id: seq, question, record: { query: mine(shortcut) } }]);
      return;
    }
    const reply: Reply =
      grade.kind === "plans"
        ? grade
        : grade.kind === "ask"
          ? { ...grade, final: true }
          : interpret(taken.text, before ?? undefined, relation);
    const turn: Turn = { id: seq, question, before: before ?? undefined };
    const finish = (change: Partial<Turn>) => {
      setTurns((old) => old.map((t) => (t.id === seq ? { ...t, thinking: false, status: undefined, ...change } : t)));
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
      const own = hasClues(taken.text) || reply.final ? reply : help;
      // AI 답이 없어도 코드가 찾은 조건이 있으면 확인을 받아 계산한다. extra는 함께 물어본 답이다.
      const settle = (text: string, answer: unknown, failed?: string, extra: Partial<Turn> = {}) => {
        const checked = crossCheck(text, answer, before ?? undefined);
        if (checked.kind === "plans")
          finish({ ...extra, answers: apply(checked.plans), status: "AI와 규칙의 해석이 일치해요." });
        else if (checked.kind === "pick")
          finish({ ...extra, picks: checked.options.map((plans) => apply(plans).map((x) => x.plan)), status: failed });
        else finish({ ...extra, ask: checked.kind === "outside" ? unsupported : own, status: failed });
      };
      /** ‘지금 낀 무기’를 실제 장비로 바꾼다. 조회하지 못하면 그대로 둔다. */
      const spell = async (text: string) => {
        const { person } = records;
        if (!person || !hero || !mentionsWorn(text)) return text;
        const found = await loadPerson(person, { id: hero.id }, "gear").catch(() => null);
        return spellWorn(text, found?.gear ?? []);
      };
      const readPotential = async (said = taken.text, extra?: Partial<Turn>) => {
        const text = await spell(said);
        const again = text === taken.text ? reply : interpret(text, before ?? undefined);
        if (again.kind === "plans") return finish({ ...extra, answers: apply(again.plans) });
        if ((again.kind === "ask" && again.final) || !readQuestion)
          return finish({ ...extra, ask: extra ? own : reply });
        try {
          const { answer } = await within(readQuestion(text, before ? writePlan(before) : null), 8000);
          settle(text, answer, undefined, extra);
        } catch (e) {
          if (id.current === seq && isSignedOut(e)) onExpired();
          else settle(text, null, failure(e), extra);
        }
      };
      if (grade.kind === "ask") turn.ask = reply;
      else if (routeQuestion && question.length <= 160) {
        turn.thinking = true;
        turn.status = "질문을 해석하고 있어요.";
        const { heroes } = records;
        const mask = (text: string) => maskNames(text, heroes, lead);
        const prior = turns.findLast((t) => t.record || t.answers);
        void within(
          routeQuestion(
            mask(withoutCall(question)),
            prior ? { question: mask(prior.question), answer: writeRoute(prior.record?.query ?? null, heroes) } : null,
          ),
          6000,
        )
          .then(
            ({ answer }) => {
              const route = readRoute(answer, heroes);
              if (route && "query" in route) {
                const record = { query: mine(route.query), missing: route.missing };
                return route.tool === "함께" ? readPotential(withoutStars(taken.text), { record }) : finish({ record });
              }
              if (route?.tool === "복합")
                return finish({ ask: guide("여러 가지를 엮은 질문은 아직 답하지 못해요. 하나씩 물어봐 주세요.") });
              // 갈래를 잘못 골랐어도 장비와 목표가 보이면 잠재능력으로 읽는다.
              if (route?.tool === "강화" || crossCheck(taken.text, null, before ?? undefined).kind === "pick")
                return readPotential();
              finish({ ask: reply.final ? reply : hasClues(taken.text) ? unsupported : help });
            },
            (e) => {
              if (id.current === seq && isSignedOut(e)) onExpired();
              else if (reply.final) finish({ ask: reply });
              else settle(taken.text, null, failure(e));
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
    setEnhance(null);
    if (turn !== undefined) {
      setTurns((old) => old.map((x) => (x.id === turn ? { ...x, record: { query } } : x)));
      return;
    }
    const seq = ++id.current;
    setLast(undefined);
    const item = query.item?.replace(/^[@#]/, "") ?? "장비";
    setTurns((old) => [
      ...old.slice(-39),
      { id: seq, question: `${item} ${query.from}성에서 ${query.to}성`, record: { query } },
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
    setEnhance(null);
    setLast(plan);
    setTurns((old) => [
      ...old.slice(-39),
      { id: seq, question: phrase(plan), answers: solve([plan]), status: "고른 장비로 계산" },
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
  function tool(turn: Turn, query: AssistantQuery, missing?: string) {
    const onChange = (next: AssistantQuery) =>
      setTurns((old) => old.map((x) => (x.id === turn.id ? { ...x, record: { query: next } } : x)));
    if (query.tool === "이벤트") return <EventCard query={query} source={source} onChange={onChange} />;
    if (query.tool === "정보")
      return (
        <PersonCard
          query={query}
          source={source}
          onChange={onChange}
          onPotential={(item) => setEnhance({ kind: "잠재능력", item })}
        />
      );
    if (query.tool !== "스타포스")
      return <RecordCard query={query} missing={missing} source={source} onChange={onChange} />;
    const [only, more] = turn.answers ?? [];
    return (
      <StarCard
        query={query}
        source={source}
        settings={settings}
        onChange={onChange}
        onEdit={() => setEnhance({ kind: "스타포스", query, turn: turn.id })}
        potential={only && !more && !only.plan.cube ? settled(only, miracle).result?.mean : undefined}
      />
    );
  }
  return (
    <main className="assistant">
      <div className="assist-title" title="대화는 이 화면을 나가면 지워져요.">
        <h2>
          <Sprite src={art("Events/item")} /> 모아
        </h2>
        {records.heroes.length > 1 && (
          <select
            className="who-picker"
            aria-label="도우미 캐릭터"
            value={hero?.id}
            onChange={(e) => setPicked(e.target.value)}
          >
            {records.heroes.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        )}
        <button
          className="small"
          onClick={() => {
            id.current++;
            setTurns([]);
            setLast(undefined);
            setInput("");
            setEnhance(null);
          }}
        >
          새 대화
        </button>
        {usage && <AiGauge usage={usage} />}
      </div>
      <div ref={list} className="dialogue" role="log" aria-label="계산 대화">
        {!turns.length && (
          <div className="assist-welcome">
            {hero ? (
              <span className="assist-hero" aria-hidden="true">
                <HeroLook id={hero.id} load={look} scale={SCALE}>
                  <Face job={hero.job} />
                </HeroLook>
              </span>
            ) : (
              <Sprite src={art("Events/quest")} />
            )}
            <span className="assist-hello">안녕하세요, 모아예요!</span>
            <h2>{hero && `${hero.name}님, `}무엇을 도와드릴까요?</h2>
            <p>
              숙제와 수익, 이벤트, 강화 비용을 편하게 물어보세요.
              <br />
              다른 사람의 닉네임으로도 물어볼 수 있어요.
            </p>
            <div>
              {examples.map((x) => (
                <button key={x} onClick={() => send(x)}>
                  {x}
                </button>
              ))}
            </div>
          </div>
        )}
        {turns.map((t) => (
          <div key={t.id} className="exchange">
            <button
              type="button"
              title="질문 수정"
              className="assist-question"
              onClick={() => {
                setInput(t.question);
                field.current?.focus();
              }}
            >
              {t.question}
            </button>
            {t.record && tool(t, t.record.query, t.record.missing)}
            {t.answers?.map((answer, j) => (
              <PotentialCard
                key={j}
                answer={answer}
                line={gear?.line}
                miracle={miracle}
                onMiracle={(on) => changeMiracle(t, j, on)}
              />
            ))}
            {(t.answers?.length ?? 0) > 1 && <small>비교 전 조건을 유지해요.</small>}
            {t.ask && (
              <>
                <p>{t.ask.message}</p>
                <div className="suggestions">
                  {t.ask.choices.map((x) => (
                    <button key={x} onClick={() => send(x, undefined, t.before ?? null)}>
                      {x}
                    </button>
                  ))}
                </div>
              </>
            )}
            {t.picks && (
              <>
                <p>{t.picks.length > 1 ? "어느 쪽인가요?" : "이 조건으로 계산할까요?"}</p>
                <div className="suggestions">
                  {t.picks.map((plans, j) => (
                    <button key={j} onClick={() => pick(t, plans)}>
                      {plans.map(planLabel).join(" ↔ ")}
                    </button>
                  ))}
                </div>
                <small>아니면 질문을 눌러 고쳐 주세요.</small>
              </>
            )}
            {t.relation && (
              <>
                <p>두 조건을 어떻게 계산할까요?</p>
                <div className="suggestions">
                  {t.relation.options.map((x) => (
                    <button key={x} onClick={() => send(t.question, x, t.before ?? null)}>
                      {labels[x]}
                      {t.suggested === x ? " · AI 추천" : ""}
                    </button>
                  ))}
                </div>
              </>
            )}
            {t.status && (
              <small className="assist-status" role={t.thinking ? "status" : undefined}>
                {t.thinking && <span className="spinner" aria-hidden="true" />}
                {t.status}
              </small>
            )}
            <Feedback feedback={feedback} onExpired={onExpired} />
          </div>
        ))}
      </div>
      <div className="composer">
        <div className="tools">
          <div className="suggestions">
            <button onClick={() => setEnhance({ kind: "메뉴" })}>강화</button>
            {last?.cube && <button onClick={() => calculate({ ...last, cube: undefined })}>메소로 다시 계산</button>}
            {last &&
              [
                ...(last.cube ? [] : ["500억 안에?"]),
                last.additional ? "윗잠으로" : "에디로",
                ...(last.budget && !last.cube ? ["예산 초기화"] : []),
              ].map((x) => (
                <button key={x} onClick={() => send(x)}>
                  {x}
                </button>
              ))}
          </div>
        </div>
        <form
          className="ask-form"
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          <input
            ref={field}
            aria-label="도우미에게 질문"
            autoComplete="off"
            enterKeyHint="send"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={160}
            placeholder={last ? "그럼 33퍼는?" : "이번 주 뭐 남았어?"}
          />
          <button className="primary" disabled={!input.trim()}>
            보내기
          </button>
        </form>
        <small>주스탯 %는 올스탯 포함 · 질문을 누르면 수정할 수 있어요.</small>
        {routeQuestion && (
          <small>바로 읽지 못한 질문은 Cloudflare AI로 보내 해석해요. 저장된 내 기록은 보내지 않아요.</small>
        )}
      </div>
      {enhance?.kind === "메뉴" && (
        <EnhanceMenu onPick={(kind) => setEnhance({ kind })} onClose={() => setEnhance(null)} />
      )}
      {enhance?.kind === "잠재능력" && (
        <ManualDialog
          last={enhance.item ? { item: enhance.item, additional: false, goals: [] } : last}
          source={source}
          gear={gear}
          onSubmit={calculate}
          onBack={() => setEnhance({ kind: "메뉴" })}
          onClose={() => setEnhance(null)}
        />
      )}
      {enhance?.kind === "스타포스" && (
        <StarDialog
          start={enhance.query ?? { tool: "스타포스", view: "비용", ...(hero && { hero: hero.id }) }}
          source={source}
          settings={settings}
          onSettings={saveSettings}
          onSubmit={(query) => calculateStars(query, enhance.turn)}
          onBack={() => setEnhance({ kind: "메뉴" })}
          onClose={() => setEnhance(null)}
        />
      )}
    </main>
  );
}
