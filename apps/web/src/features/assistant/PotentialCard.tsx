import { describe, estimate, fits, gradeOf, isCustom, level, type Plan } from "@memoa/core/assistant";
import { itemArt } from "../../artwork";
import { Sprite } from "../../components/marks";
import { cubeArt, cubeName } from "./CubePicker";
import { fmt, money } from "./format";

export type Answer = { plan: Plan; result: ReturnType<typeof estimate> };
export const solve = (plans: Plan[]): Answer[] => plans.map((plan) => ({ plan, result: estimate(plan) }));
export const planLabel = (plan: Plan) =>
  [plan.item.name, plan.additional ? "에디" : "윗잠", describe(plan.goals), plan.budget && money(plan.budget) + " 이내"]
    .filter(Boolean)
    .join(" · ");
const percent = (n: number) => Number((100 * n).toPrecision(5)) + "%";

/** 잠재능력 계산 결과 */
export function PotentialCard({ answer, line }: { answer: Answer; line?: number }) {
  const { plan, result: r } = answer;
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
            {gradeOf(plan.cube)}
          </small>
          <h3>{describe(plan.goals)}</h3>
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
            {!plan.cube && (
              <>
                <dt>평균 시도</dt>
                <dd>{fmt(r.attempts)}회</dd>
              </>
            )}
            <dt>1회 성공 확률</dt>
            <dd>{percent(r.p)}</dd>
            {!plan.cube && (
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
          {plan.cube && plan.budget !== undefined && <small>큐브는 개수로 계산해서 예산은 반영하지 않았어요.</small>}
        </>
      ) : (
        <p>
          {!fits(plan.item, plan.cube)
            ? "대적자 큐브는 제네시스·데스티니 무기에만 쓸 수 있어요."
            : plan.cube && gradeOf(plan.cube) !== "레전드리"
              ? `${cubeName(plan.cube)}는 ${gradeOf(plan.cube)}까지만 나와서 이 목표는 뜰 수 없어요. 목표를 낮춰 주세요.`
              : "이 장비에서 나올 수 없는 조건이 있어요. 목표를 확인해 주세요."}
        </p>
      )}
    </article>
  );
}
