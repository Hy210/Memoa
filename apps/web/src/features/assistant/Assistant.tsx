import { useEffect, useRef, useState } from "react";
import {
  crossCheck,
  describe,
  estimate,
  interpret,
  items,
  level,
  unsupported,
  writePlan,
  type Plan,
  type Relation,
  type Reply,
} from "@memoa/core/assistant";
import type { Provider } from "../../provider";
import { isSignedOut } from "../../server/errors";
import { Sprite } from "../../components/marks";
import { art } from "../../artwork";
import "./assistant.css";

type Props = {
  feedback?: NonNullable<Provider["live"]>["feedback"];
  suggest?: NonNullable<Provider["live"]>["suggest"];
  readQuestion?: NonNullable<Provider["live"]>["readQuestion"];
  onExpired(): void;
};
type Answer = { plan: Plan; result: ReturnType<typeof estimate> };
type Turn = {
  id: number;
  question: string;
  answers?: Answer[];
  ask?: Extract<Reply, { kind: "ask" }>;
  /** 확신할 수 없어 사용자가 골라야 하는 해석 */
  picks?: Plan[][];
  relation?: Extract<Reply, { kind: "relation" }>;
  suggested?: Relation | null;
  status?: string;
  before?: Plan;
};
const examples = ["미트라 윗잠 공30% 메소로 하면 얼마야?", "거공 쌍드 아니면 드메", "에테뚝 쿨4초", "아케인 장갑 쌍크"];
const fmt = (n: number) => n.toLocaleString("ko-KR", { maximumFractionDigits: 2 });
const money = (n: number) => (n >= 1e8 ? fmt(n / 1e8) + "억" : fmt(n / 1e4) + "만");
const percent = (n: number) => Number((100 * n).toPrecision(5)) + "%";
const labels = { 비교: "각각 비교", 대안: "하나라도", 동시: "모두 충족", 변경: "뒤 조건으로 변경" };

const planLabel = (plan: Plan) =>
  [plan.item.name, plan.additional ? "에디" : "윗잠", describe(plan.goals), plan.budget && money(plan.budget) + " 이내"]
    .filter(Boolean)
    .join(" · ");
const solve = (plans: Plan[]): Answer[] => plans.map((plan) => ({ plan, result: estimate(plan) }));

function Card({ answer }: { answer: Answer }) {
  const { plan, result: r } = answer;
  return (
    <article className="potential-result">
      <small>
        {plan.item.name} · {level(plan.item)}제 · {plan.additional ? "에디" : "윗잠"} 레전드리
      </small>
      <h3>{describe(plan.goals)}</h3>
      {plan.goals.flat().some((g) => g.stat === "공보" || g.stat === "마보") && (
        <small>방무 제외 · 공격력%와 마력%는 섞어서 세지 않아요. 두 기준의 확률은 같아요.</small>
      )}
      {r ? (
        <>
          <div className="potential-key">
            {plan.budget !== undefined && r.within !== undefined ? (
              <>
                <span>{money(plan.budget)} 이내 성공 확률</span>
                <strong>{percent(r.within)}</strong>
              </>
            ) : (
              <>
                <span>평균 비용</span>
                <strong>{money(r.mean)} 메소</strong>
              </>
            )}
          </div>
          <dl>
            {r.rolls !== undefined && (
              <>
                <dt>예산 내 최대 시도</dt>
                <dd>{fmt(r.rolls)}회</dd>
                <dt>평균 비용</dt>
                <dd>{money(r.mean)}</dd>
              </>
            )}
            <dt>평균 시도</dt>
            <dd>{fmt(r.attempts)}회</dd>
            <dt>1회 성공 확률</dt>
            <dd>{percent(r.p)}</dd>
            <dt>1회 비용</dt>
            <dd>{money(r.cost)}</dd>
            <dt>50% 달성 비용</dt>
            <dd>{money(r.median)}</dd>
            <dt>90% 달성 비용</dt>
            <dd>{money(r.p90)}</dd>
          </dl>
          <small>
            할인·동일 결과 재추첨 제외 ·{" "}
            <a
              href={"https://maplestory.nexon.com/Guide/OtherProbability/cube/" + (plan.additional ? "addi" : "black")}
              target="_blank"
              rel="noreferrer"
            >
              공식 확률표
            </a>
          </small>
        </>
      ) : (
        <p>이 장비와 등급에서 나올 수 없는 조건이 있어요. 목표를 확인해 주세요.</p>
      )}
    </article>
  );
}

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
export default function Assistant({ suggest, readQuestion, feedback, onExpired }: Props) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [last, setLast] = useState<Plan>();
  const [input, setInput] = useState("");
  const [manual, setManual] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useRef(0);
  useEffect(
    () => () => {
      id.current++;
    },
    [],
  );
  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns, manual]);
  function send(raw: string, relation?: Relation, before: Plan | undefined | null = last) {
    const question = raw.trim();
    if (!question) return;
    const seq = ++id.current;
    setInput("");
    setManual(false);
    const reply = interpret(question, before ?? undefined, relation);
    const turn: Turn = { id: seq, question, before: before ?? undefined };
    if (reply.kind === "plans") {
      turn.status = relation ? "선택한 조건으로 계산" : "규칙으로 해석";
      turn.answers = solve(reply.plans);
      if (turn.answers.length === 1 && turn.answers[0]?.result) setLast(turn.answers[0].plan);
    } else if (reply.kind === "ask") {
      if (readQuestion && !reply.final && question.length <= 160) {
        turn.status = "질문을 해석하고 있어요.";
        let done = false;
        const finish = (change: Partial<Turn>) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          setTurns((old) => old.map((t) => (t.id === seq ? { ...t, status: undefined, ...change } : t)));
          // 그사이 다른 질문을 했으면 이어지는 계산의 기준을 바꾸지 않는다.
          const answer = change.answers?.length === 1 ? change.answers[0] : undefined;
          if (answer && id.current === seq) setLast(answer.plan);
        };
        // AI 답이 없어도 코드가 찾은 조건이 있으면 확인을 받아 계산한다.
        const settle = (answer: unknown, failed?: string) => {
          const checked = crossCheck(question, answer, before ?? undefined);
          if (checked.kind === "plans")
            finish({ answers: solve(checked.plans), status: "AI와 규칙의 해석이 일치해요." });
          else if (checked.kind === "pick") finish({ picks: checked.options, status: failed });
          else finish({ ask: checked.kind === "outside" ? unsupported : reply, status: failed });
        };
        const timer = window.setTimeout(() => settle(null, "AI 응답이 늦어 규칙으로만 읽었어요."), 8000);
        void readQuestion(question, before ? writePlan(before) : null).then(
          ({ answer }) => settle(answer),
          (e) => {
            if (id.current === seq && isSignedOut(e)) onExpired();
            else settle(null, "AI에 연결하지 못해 규칙으로만 읽었어요.");
          },
        );
      } else turn.ask = reply;
    } else {
      turn.relation = reply;
      if (suggest) {
        const start = performance.now();
        turn.status = "Gemma 4가 두 조건의 관계를 해석하고 있어요.";
        const finish = (value: Relation | null, error?: string) => {
          const seconds = ((performance.now() - start) / 1000).toFixed(2);
          const status = error
            ? error + " · 추천 없이 직접 선택해 주세요."
            : "Gemma 4 · " +
              seconds +
              "초 · " +
              (value ? "추천을 확인하고 선택해 주세요." : "의도가 모호해요. 직접 선택해 주세요.");
          setTurns((old) => old.map((t) => (t === turn ? { ...t, suggested: value, status } : t)));
        };
        const timer = window.setTimeout(() => finish(null, "AI 응답 시간 초과"), 10000);
        void suggest(reply.phrase)
          .then(
            (r) => finish(r.relation),
            (e) => {
              if (id.current === seq && isSignedOut(e)) onExpired();
              else finish(null, "AI 연결 실패");
            },
          )
          .finally(() => clearTimeout(timer));
      }
    }
    setTurns((old) => [...old.slice(-39), turn]);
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
  return (
    <main className="assistant">
      <div className="assist-title" title="대화는 이 화면을 나가면 지워져요.">
        <h2>
          <Sprite src={art("Events/item")} /> 메모아 도우미
        </h2>
        <button
          className="small"
          onClick={() => {
            id.current++;
            setTurns([]);
            setLast(undefined);
            setInput("");
            setManual(false);
          }}
        >
          새 대화
        </button>
      </div>
      <div ref={list} className="dialogue" role="log" aria-label="계산 대화">
        {!turns.length && (
          <div className="assist-welcome">
            <Sprite src={art("Events/quest")} />
            <h2>어떤 잠재능력을 노리세요?</h2>
            <p>
              장비와 목표를 적으면 레전드리 3줄 기준으로
              <br />
              메소 재설정 비용을 계산해요.
            </p>
            <div>
              {suggest && (
                <button onClick={() => send("미트라 공30이랑 공33 뭐가 더 싸?")}>
                  AI 예시 · 미트라 공30이랑 공33 뭐가 더 싸?
                </button>
              )}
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
            {t.answers?.map((answer, j) => (
              <Card key={j} answer={answer} />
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
            {t.status && <small>{t.status}</small>}
            <Feedback feedback={feedback} onExpired={onExpired} />
          </div>
        ))}
      </div>
      <div className="composer">
        {manual && (
          <form
            className="manual"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              send([f.get("item"), f.get("side"), f.get("goal")].join(" "), undefined, null);
            }}
          >
            <select name="item" aria-label="장비" defaultValue={last?.item.name}>
              {items.map((x) => (
                <option key={x.name}>{x.name}</option>
              ))}
            </select>
            <select name="side" aria-label="잠재 종류" defaultValue={last?.additional ? "에디" : "윗잠"}>
              <option>윗잠</option>
              <option>에디</option>
            </select>
            <input
              name="goal"
              aria-label="목표 옵션"
              list="goal-examples"
              placeholder="공30, 쌍크, 힘33…"
              required
              maxLength={48}
            />
            <datalist id="goal-examples">
              {["공30", "공33", "마30", "보보공", "드메", "쌍드", "쌍크", "크크힘", "쿨4초", "힘33", "럭30"].map(
                (x) => (
                  <option key={x} value={x} />
                ),
              )}
            </datalist>
            <button className="primary">계산</button>
          </form>
        )}
        <div className="suggestions">
          <button aria-expanded={manual} onClick={() => setManual(!manual)}>
            {manual ? "설정 닫기" : "직접 설정"}
          </button>
          {last &&
            ["500억 안에?", last.additional ? "윗잠으로" : "에디로", "예산 초기화"].map((x) => (
              <button key={x} onClick={() => send(x)}>
                {x}
              </button>
            ))}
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
            aria-label="잠재능력 질문"
            autoComplete="off"
            enterKeyHint="send"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={160}
            placeholder={last ? "그럼 33퍼는?" : "미트라 공30 얼마야?"}
          />
          <button className="primary" disabled={!input.trim()}>
            보내기
          </button>
        </form>
        <small>주스탯 %는 올스탯 포함 · 질문을 누르면 수정할 수 있어요.</small>
        {readQuestion && <small>규칙으로 읽지 못한 질문은 Cloudflare AI로 보내 해석해요.</small>}
      </div>
    </main>
  );
}
