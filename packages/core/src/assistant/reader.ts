import { estimate, items, type Goal, type Plan } from "./potential";

const stats = new Set([
  "공",
  "마",
  "보",
  "방",
  "힘",
  "덱",
  "인",
  "럭",
  "올",
  "HP",
  "크",
  "드",
  "메",
  "쿨",
  "공보",
  "마보",
]);
const record = (x: unknown) => (x && typeof x === "object" ? (x as Record<string, unknown>) : {});
const list = (x: unknown, max: number) =>
  Array.isArray(x) && x.length > 0 && x.length <= max ? (x as unknown[]) : null;

/** 1.5조, 1조2천억, 700억을 메소로 바꾼다. 모델이 환산한 숫자는 받지 않는다. */
function meso(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/[\s,]|메소/g, "").replace(/(?<!\d)천/, "1천");
  const m = text.match(/^(?:(\d+(?:\.\d+)?)조)?(?:(?:(\d+)천)?(\d+(?:\.\d+)?)?억)?$/);
  if (!m || !m.slice(1).some(Boolean)) return null;
  const amount = Math.round((Number(m[1] ?? 0) * 10000 + Number(m[2] ?? 0) * 1000 + Number(m[3] ?? 0)) * 1e8);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

function readGoal(value: unknown, table: string): Goal | null {
  const { stat, value: amount, unit, exact } = record(value);
  if (typeof stat !== "string" || !stats.has(stat)) return null;
  if (typeof amount !== "number" || !Number.isInteger(amount) || amount < 1 || amount > 999) return null;
  if (unit !== "%" && unit !== "줄" && unit !== "초") return null;
  if ((unit === "초") !== (stat === "쿨") || (unit === "줄" && amount > 3)) return null;
  if ((stat === "공보" || stat === "마보") && (unit !== "줄" || !/^[13]-/.test(table))) return null;
  return { stat, value: amount, lines: unit === "줄", exact: exact === true };
}

function readPlan(value: unknown): Plan | null {
  const { item: name, side, goals: raw, budget: price } = record(value);
  const item = items.find((x) => x.name === name);
  const groups = list(raw, 3);
  if (!item || !groups || (side !== "윗잠" && side !== "에디")) return null;
  const goals: Goal[][] = [];
  for (const group of groups) {
    const goal = list(group, 3)?.map((x) => readGoal(x, item.table));
    if (!goal || goal.some((g) => !g)) return null;
    // 같은 옵션을 두 번 요구하면 합계인지 여러 번 성공인지 알 수 없다.
    if (new Set(goal.map((g) => g!.stat)).size !== goal.length) return null;
    goals.push(goal as Goal[]);
  }
  const budget = price == null ? undefined : meso(price);
  if (budget === null) return null;
  const plan = { item, additional: side === "에디", goals, budget };
  return estimate(plan) ? plan : null;
}

/** AI 답변에서 실제로 계산할 수 있는 조건만 꺼낸다. 하나라도 어긋나면 전부 버린다. */
export function readPlans(answer: unknown): Plan[] | "unsupported" | null {
  const { action, plans: raw } = record(answer);
  if (action === "unsupported") return action;
  const plans = action === "calc" ? list(raw, 3)?.map(readPlan) : null;
  if (!plans || plans.some((x) => !x)) return null;
  // 같은 조건끼리의 비교는 여러 개를 맞추는 질문을 잘못 읽은 것이다.
  const found = plans as Plan[];
  return new Set(found.map(writePlan)).size === found.length ? found : null;
}

/** 이어지는 질문을 해석할 때 AI에 함께 보내는 직전 조건 */
export function writePlan({ item, additional, goals, budget }: Plan): string {
  return JSON.stringify({
    item: item.name,
    side: additional ? "에디" : "윗잠",
    goals: goals.map((group) =>
      group.map(({ stat, value, lines, exact }) => ({
        stat,
        value,
        unit: lines ? "줄" : stat === "쿨" ? "초" : "%",
        exact,
      })),
    ),
    budget: budget === undefined ? null : budget / 1e8 + "억",
  });
}
