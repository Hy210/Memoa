import { findClues, unitOf, type Clues } from "./clues";
import { estimate, type Goal, type Plan } from "./potential";
import { readPlans, writePlan } from "./reader";

export type Checked =
  | { kind: "plans"; plans: Plan[] }
  /** 확신할 수 없는 해석. 사용자가 하나를 골라야 계산한다 */
  | { kind: "pick"; options: Plan[][] }
  | { kind: "ask" }
  | { kind: "outside" };
const key = (g: Goal) => g.stat + g.value + unitOf(g);
const keys = (goals: Goal[]) => new Set(goals.map(key));
const same = <T>(a: Set<T>, b: Set<T>) => a.size === b.size && [...a].every((x) => b.has(x));
const places = (c: Clues) => new Set(c.goals.map((g) => g.at)).size;

/** AI 없이 단서만으로 조건이 완성되면 만든다. */
function build(c: Clues, last?: Plan): Plan[] | null {
  const item = c.items[0] ?? last?.item;
  if (!item || c.items.length > 1 || c.unclear || (!c.goals.length && !last)) return null;
  const base = {
    item,
    additional: c.side ? c.side === "에디" : (last?.additional ?? false),
    budget: c.dropBudget ? undefined : (c.budget ?? last?.budget),
  };
  const byPlace = new Map<number, Goal[]>();
  for (const { at, ...goal } of c.goals) byPlace.set(at, [...(byPlace.get(at) ?? []), goal]);
  const groups = [...byPlace.values()];
  const all = groups.flat();
  let plans: Plan[];
  if (!groups.length) plans = [{ ...base, goals: last!.goals }];
  else if (groups.length === 1) plans = [{ ...base, goals: groups }];
  else if (groups.length === 2 && c.compare && !c.either) plans = groups.map((g) => ({ ...base, goals: [g] }));
  else if (groups.length === 2 && c.either && !c.both) plans = [{ ...base, goals: groups }];
  else if (
    !c.compare &&
    !c.either &&
    keys(all).size === all.length &&
    new Set(all.map((g) => g.stat)).size === all.length
  )
    plans = [{ ...base, goals: [all] }];
  else return null;
  return plans.every((p) => estimate(p)) ? plans : null;
}

const hasBlank = (x: unknown): boolean => {
  if (x == null) return true;
  if (Array.isArray(x)) return !x.length || x.some(hasBlank);
  return typeof x === "object" && Object.entries(x).some(([name, value]) => name !== "budget" && hasBlank(value));
};

/** AI가 읽은 조건이 질문에서 찾은 단서와 모두 맞는가 */
function agrees(plans: Plan[], relation: unknown, c: Clues, last?: Plan): boolean {
  const items = new Set(c.items.length ? c.items : last ? [last.item] : []);
  // 오타로 보이는 장비와 부위만 말한 장비는 단서에 없으므로 여기서 걸린다.
  if (!same(new Set(plans.map((p) => p.item)), items)) return false;
  const additional = c.side ? c.side === "에디" : (last?.additional ?? false);
  const budget = c.dropBudget ? undefined : (c.budget ?? last?.budget);
  if (plans.some((p) => p.additional !== additional || p.budget !== budget)) return false;
  const goals = plans.flatMap((p) => p.goals.flat());
  if (!same(keys(goals), keys(c.goals.length ? c.goals : (last?.goals.flat() ?? [])))) return false;
  const exact = c.exact || (!c.goals.length && !!last?.goals.flat().some((g) => g.exact));
  if (goals.some((g) => g.exact) !== exact) return false;
  if (relation === "모름" || c.unclear) return false;
  // ‘4초 아니어도 3초면’은 직전 목표에 대안을 더하는 말일 수 있다.
  if (last && /아니어도|아니라도|안떠도|도괜찮|도오케이/.test(c.text)) return false;
  if (plans.length > 1) return c.compare;
  if (plans[0]!.goals.length > 1) return c.either || (!c.goals.length && (last?.goals.length ?? 0) > 1);
  return places(c) < 2 || c.both || !(c.compare || c.either);
}

/** 규칙이 못 읽은 질문을 AI의 받아쓰기와 코드가 찾은 단서로 확인한다. 답이 없으면 answer는 null이다. */
export function crossCheck(question: string, answer: unknown, last?: Plan): Checked {
  const c = findClues(question, last);
  if (c.outside) return { kind: "outside" };
  const {
    종류: topic,
    관계: relation,
    plans: raw,
  } = (answer && typeof answer === "object" ? answer : {}) as Record<string, unknown>;
  const changed = c.items.length || c.goals.length || c.side || c.budget || c.dropBudget;
  const own = changed ? build(c, last) : null;
  if (topic === "기타") return own && c.goals.length ? { kind: "pick", options: [own] } : { kind: "outside" };
  const read = topic === "잠재" ? readPlans(raw) : null;
  if (read && agrees(read, relation, c, last)) return { kind: "plans", plans: read };
  // 이어지는 질문에서 AI가 비운 칸은 직전 조건으로 채운다.
  if (!read && own && last && topic === "잠재" && relation === "하나" && hasBlank(raw))
    return { kind: "plans", plans: own };
  const options = [own, read].filter((x) => x !== null);
  const text = (plans: Plan[]) => plans.map(writePlan).join();
  if (options.length === 2 && text(options[0]!) === text(options[1]!)) options.pop();
  return options.length ? { kind: "pick", options } : { kind: "ask" };
}
