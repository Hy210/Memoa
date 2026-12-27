import type { AssistantQuery, Equipment, Plan, StarQuery } from "@memoa/core/assistant";
import { useEffect, useRef, useState } from "react";
import { art, gearOf } from "../../artwork";
import { HeroLook, type LoadLook } from "../../components/HeroLook";
import { Face, Sprite } from "../../components/marks";
import { AiGauge } from "./AiGauge";
import { AskForm, type AskHandle } from "./AskForm";
import { EnhanceMenu } from "./EnhanceMenu";
import { EventCard } from "./EventCard";
import { Feedback } from "./Feedback";
import { ManualDialog } from "./ManualDialog";
import { PersonCard } from "./PersonCard";
import { planLabel, PotentialCard, settled, Together } from "./PotentialCard";
import { RecordCard } from "./RecordCard";
import { draftReport } from "./report";
import { examples } from "./shortcuts";
import { StarCard } from "./StarCard";
import { StarDialog } from "./StarDialog";
import { useMiracle, useSettings, type ToolSource } from "./tools";
import { useDialogue, type DialogueOptions, type Turn } from "./useDialogue";
import "./assistant.css";

interface Props extends Omit<DialogueOptions, "hero" | "records"> {
  look?: LoadLook;
  records: Omit<ToolSource, "me" | "look">;
  report?: Parameters<typeof Feedback>[0]["report"];
}
/** 열려 있는 강화 창. turn이 있으면 그 답의 조건을 바꾼다 */
type Enhance =
  { kind: "메뉴" } | { kind: "잠재능력"; item?: Equipment } | { kind: "스타포스"; query?: StarQuery; turn?: number };
// 휴대폰에서는 예시 질문까지 한 화면에 들어오게 작게 보여 준다
const SCALE = matchMedia("(max-width: 719px)").matches ? 1 : 2;
const labels = { 비교: "각각 비교", 대안: "하나라도", 동시: "모두 충족", 변경: "뒤 조건으로 변경" };

export default function Assistant({
  lead,
  look,
  records,
  suggest,
  aiUsage,
  readQuestion,
  routeQuestion,
  report,
  onExpired,
}: Props) {
  const [picked, setPicked] = useState<string>();
  const hero = records.heroes.find(({ id }) => id === picked) ?? lead;
  const source: ToolSource = { ...records, look, me: hero };
  const gear = hero ? gearOf(hero.job) : null;
  const [settings, saveSettings] = useSettings();

  const [enhance, setEnhance] = useState<Enhance | null>(null);
  const form = useRef<AskHandle>(null);
  const list = useRef<HTMLDivElement>(null);
  const dialogue = useDialogue({ lead, hero, records, suggest, aiUsage, readQuestion, routeQuestion, onExpired });
  const { turns, last, usage, pick, changeMiracle } = dialogue;
  const miracle = useMiracle(
    source,
    turns.some((t) => t.answers?.some(({ plan }) => plan.start)),
  );
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    // 답이 화면보다 길면 질문부터 보여 준다.
    const hidden = el.getBoundingClientRect().top - (el.lastElementChild?.getBoundingClientRect().top ?? Infinity);
    if (hidden > 0) el.scrollTop -= hidden;
  }, [turns]);
  /** 어디서 묻든 입력칸을 비우고 강화 창을 닫는다 */
  const send: typeof dialogue.send = (...args) => {
    form.current?.write("");
    setEnhance(null);
    dialogue.send(...args);
  };
  /** 그 답에 보이는 글자. 질문과 신고 칸은 뺀다 */
  function shown(id: number) {
    const parts = list.current?.querySelectorAll<HTMLElement>(
      `[data-turn="${id}"] > :not(.assist-question, .assist-feedback)`,
    );
    return [...(parts ?? [])].map((el) => el.innerText.trim()).join("\n");
  }
  function calculate(plan: Plan) {
    setEnhance(null);
    dialogue.calculate(plan);
  }
  function tool(turn: Turn, query: AssistantQuery, missing?: string) {
    const onChange = (next: AssistantQuery) => dialogue.change(turn.id, next);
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
            dialogue.reset();
            form.current?.write("");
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
          <div key={t.id} className="exchange" data-turn={t.id}>
            <button
              type="button"
              title="질문 수정"
              className="assist-question"
              onClick={() => {
                form.current?.write(t.question, true);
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
            <Together answers={t.answers} miracle={miracle} />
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
            {report && usage?.reports && !t.thinking && (
              <Feedback
                report={report}
                draft={(scope) => draftReport(turns, t.id, scope, records.heroes, shown)}
                onExpired={onExpired}
              />
            )}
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
        <AskForm ref={form} placeholder={last ? "그럼 33퍼는?" : "이번 주 뭐 남았어?"} onSend={(text) => send(text)} />
        <small>질문을 누르면 수정할 수 있어요{routeQuestion && " · 못 읽은 질문은 외부 AI로 보내요"}</small>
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
          onSubmit={(query) => {
            setEnhance(null);
            dialogue.calculateStars(query, enhance.turn);
          }}
          onBack={() => setEnhance({ kind: "메뉴" })}
          onClose={() => setEnhance(null)}
        />
      )}
    </main>
  );
}
