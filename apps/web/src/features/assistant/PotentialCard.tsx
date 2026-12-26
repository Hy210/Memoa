import {
  climbOf,
  grades,
  type Grade,
  describe,
  estimate,
  fits,
  gradeOf,
  isCustom,
  level,
  type Plan,
} from "@memoa/core/assistant";
import { itemArt } from "../../artwork";
import { Sprite } from "../../components/marks";
import { cubeArt, cubeName } from "./CubePicker";
import { fmt, money } from "./format";

export type Answer = { plan: Plan; result: ReturnType<typeof estimate> };
export const solve = (plans: Plan[]): Answer[] => plans.map((plan) => ({ plan, result: estimate(plan) }));
/** 등업 계산은 모의 결과까지 구해 오래 걸리므로 같은 조건은 다시 쓴다 */
const kept = new Map<string, Answer["result"]>();
/** 미라클 타임을 따로 고르지 않았으면 오늘 이벤트를 따른다 */
export function settled({ plan, result }: Answer, today: boolean): Answer {
  if (!plan.start || plan.miracle !== undefined || !today) return { plan, result };
  const next = { ...plan, miracle: true };
  const key = JSON.stringify(next);
  if (!kept.has(key)) kept.set(key, estimate(next));
  return { plan: next, result: kept.get(key)! };
}

export const planLabel = (plan: Plan) =>
  [
    plan.item.name,
    plan.additional ? "에디" : "윗잠",
    climbOf(plan),
    plan.stack && `천장 ${plan.stack}`,
    describe(plan.goals),
    plan.budget && money(plan.budget) + " 이내",
  ]
    .filter(Boolean)
    .join(" · ");
const percent = (n: number) => Number((100 * n).toPrecision(5)) + "%";

/** 잠재능력 계산 결과 */
interface Props {
  answer: Answer;
  line?: number;
  /** 오늘이 미라클 타임인지 */
  miracle: boolean;
  onMiracle(on: boolean): void;
}

export function PotentialCard({ answer, line, miracle, onMiracle }: Props) {
  const { plan, result: r } = settled(answer, miracle);
  const amount = (value: number) => (plan.cube ? fmt(value) + "개" : money(value));
  return (
    <article className="potential-result">
      <header>
        <span className="item-icon">
          <Sprite src={itemArt(plan.item, line)} />
        </span>
        <div>
          <small>
            {plan.item.name}
            {!isCustom(plan.item) && ` · ${level(plan.item)}제`} · {plan.additional ? "에디" : "윗잠"}{" "}
            {climbOf(plan) || gradeOf(plan.cube)}
          </small>
          <h3>{plan.goals.length ? describe(plan.goals) : "등업"}</h3>
        </div>
      </header>
      {plan.goals.flat().some((g) => g.stat === "공보" || g.stat === "마보") && (
        <small>방무 제외 · 공격력%와 마력%는 섞어서 세지 않아요. 두 기준의 확률은 같아요.</small>
      )}
      {r ? (
        <>
          <div className="potential-key">
            {plan.cube ? (
              <>
                <span className="cube-used">
                  <Sprite src={cubeArt(plan.cube)} /> {cubeName(plan.cube)} 평균
                </span>
                <strong>{fmt(r.mean)}개</strong>
              </>
            ) : plan.budget !== undefined && r.within !== undefined ? (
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
            {r.rank && plan.goals.length > 0 && (
              <>
                <dt>등업까지</dt>
                <dd>{amount(r.rank.mean)}</dd>
                <dt>등업 뒤 옵션까지</dt>
                <dd>{amount(r.rank.after)}</dd>
              </>
            )}
            {!plan.cube && (
              <>
                <dt>평균 시도</dt>
                <dd>{fmt(r.attempts)}회</dd>
              </>
            )}
            {plan.goals.length > 0 && (
              <>
                <dt>1회 성공 확률</dt>
                <dd>{percent(r.p)}</dd>
              </>
            )}
            {!plan.cube && plan.goals.length > 0 && (
              <>
                <dt>1회 비용</dt>
                <dd>{money(r.cost)}</dd>
              </>
            )}
            <dt>50% 달성 {plan.cube ? "개수" : "비용"}</dt>
            <dd>{plan.cube ? fmt(r.median) + "개" : money(r.median)}</dd>
            <dt>90% 달성 {plan.cube ? "개수" : "비용"}</dt>
            <dd>{plan.cube ? fmt(r.p90) + "개" : money(r.p90)}</dd>
          </dl>
          {r.rank && (
            <ul className="rank-steps">
              {r.rank.steps.map((step) => (
                <li key={step.from}>
                  <span>
                    {step.from} → {step.to}
                    <small>
                      1회 {percent(step.p)}
                      {!plan.cube && ` · ${money(step.cost)}`}
                      {step.limit !== undefined && ` · ${step.limit}번 연속 실패하면 다음은 확정`}
                      {step.stack !== undefined && ` · 지금 ${step.stack}번 쌓임`}
                    </small>
                  </span>
                  <b>평균 {fmt(step.tries)}회</b>
                </li>
              ))}
            </ul>
          )}
          {r.rank && !!plan.stack && r.rank.steps[0]!.limit === undefined && (
            <small>이 큐브는 천장이 없어서 쌓인 횟수를 반영하지 않았어요.</small>
          )}
          {r.rank ? (
            <div className="suggestions">
              <button aria-pressed={!!plan.miracle} onClick={() => onMiracle(!plan.miracle)}>
                미라클 타임 {plan.miracle ? "적용 중" : "적용"}
              </button>
            </div>
          ) : (
            <small>이미 {gradeOf(plan.cube)} 등급일 때 옵션만 띄우는 비용이에요. 등업 비용은 더하지 않았어요.</small>
          )}
          {plan.cube && plan.budget !== undefined && <small>큐브는 개수로 계산해서 예산은 반영하지 않았어요.</small>}
        </>
      ) : (
        <p>
          {!fits(plan.item, plan.cube)
            ? "대적자 큐브는 제네시스·데스티니 무기에만 쓸 수 있어요."
            : plan.start && plan.cube && grades.indexOf(plan.start) >= grades.indexOf(gradeOf(plan.cube) as Grade)
              ? `${cubeName(plan.cube)}로는 ${plan.start}에서 더 오를 수 없어요. 다른 큐브나 메소로 계산해 주세요.`
              : plan.cube && gradeOf(plan.cube) !== "레전드리"
                ? `${cubeName(plan.cube)}는 ${gradeOf(plan.cube)}까지만 나와서 이 목표는 뜰 수 없어요. 목표를 낮춰 주세요.`
                : "이 장비에서 나올 수 없는 조건이 있어요. 목표를 확인해 주세요."}
        </p>
      )}
    </article>
  );
}

/** 답이 여러 개일 때의 안내. 같은 장비의 윗잠과 에디면 둘을 더한 비용을 보여 준다. */
export function Together({ answers = [], miracle }: { answers?: Answer[]; miracle: boolean }) {
  if (answers.length < 2) return null;
  const [first, second] = answers.map((answer) => settled(answer, miracle)) as [Answer, Answer];
  const both =
    answers.length === 2 && first.plan.item === second.plan.item && first.plan.additional !== second.plan.additional;
  if (!both) return <small>비교 전 조건을 유지해요.</small>;
  if (!first.result || !second.result || first.plan.cube || second.plan.cube) return null;
  return (
    <p className="together">
      윗잠과 에디를 더하면 평균 <b>{money(first.result.mean + second.result.mean)} 메소</b>예요.
    </p>
  );
}
