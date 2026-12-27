import type { GearItem } from "../gear";
import type { Hero } from "../types";
import { crossCheck } from "./check";
import { hasClues } from "./clues";
import { takeCube } from "./cubes";
import { partOf } from "./equipment";
import { takeGrade } from "./grades";
import { interpretAll, tidy, unsupported, type Relation, type Reply } from "./interpret";
import { estimate, type Plan } from "./potential";
import { writePlan } from "./reader";
import { checkName, maskNames, readRoute, takeHero, withoutCall, withoutStars, writeRoute, type AssistantQuery } from "./router";
import type { RouterLast } from "./router-prompt";
import { guide, help, shortcutOf } from "./shortcuts";
import { fillItem, joinAnswer, mentionsWorn, saidPart, starEquipment } from "./worn";

export type Answer = { plan: Plan; result: ReturnType<typeof estimate> };
export const solve = (plans: Plan[]): Answer[] => plans.map((plan) => ({ plan, result: estimate(plan) }));

/** 질문 하나를 읽은 결과. 화면은 이것을 그리기만 한다 */
export interface Heard {
  answers?: Answer[];
  /** 기록이나 조회로 답하는 질문 */
  record?: { query: AssistantQuery; missing?: string };
  ask?: Extract<Reply, { kind: "ask" }>;
  /** 확신할 수 없어 사용자가 골라야 하는 해석 */
  picks?: Plan[][];
  relation?: Extract<Reply, { kind: "relation" }>;
  status?: string;
  /** 질문을 무엇이 읽었는지. 없으면 규칙이다 */
  by?: "AI";
}
export interface Told extends Heard {
  question: string;
  /** 되물은 뒤의 짧은 답이면 앞 질문과 이은 말. 아니면 question과 같다. 창에서 고른 조건은 비워 둔다 */
  full: string;
}

export interface Context {
  /** 지금까지의 대화 */
  turns: readonly Omit<Told, "by">[];
  /** 이어지는 계산의 기준. 되물은 말에서 고른 답은 그 질문을 할 때의 기준을 쓴다 */
  before?: Plan | null;
  relation?: Relation;
  heroes: readonly Hero[];
  /** 대표 캐릭터. ‘본캐’로 부른다 */
  lead?: Hero;
  /** 도우미에서 고른 캐릭터 */
  hero?: Hero;
}

/** 바깥에서 받아 오는 것. 없는 것은 쓰지 않는다 */
export interface Ports {
  /** 착용 장비. 조회하지 못하면 null이다. magic은 마력을 쓰는 직업인지다 */
  gear?(who: { id: string } | { name: string }): Promise<{ gear: GearItem[]; magic: boolean } | null>;
  /** AI가 고른 도구와 칸 */
  route?(question: string, last: RouterLast | null): Promise<unknown>;
  /** AI가 받아 적은 잠재능력 조건 */
  read?(question: string, last: string | null): Promise<unknown>;
  /** AI를 쓰지 못한 이유. 답을 더 만들지 않아야 하면 null이다 */
  explain(error: unknown): string | null;
}

/** 잠재능력과 등업을 묻는 말, 스타포스를 묻는 말 */
const ENHANCE =
  /윗잠|에디|아랫잠|밑잠|잠재|쿨\s*\d\s*초|쌍[크드메보공마]|드메|등업|승급|레전|유니크|미라클|에픽(?!\s*던전)|유효|[1-3한두세]\s*줄|보보|공공|마마/;
const STAR = /\d\s*성|스타포스|스포|흔적|복구|노작/;

/** 이어지는 질문의 기준으로 삼을 답. 큐브 등급 때문에 안 되는 목표는 낮춰 물을 수 있게 남긴다. */
const keeps = ({ plan, result }: Answer) => !!result || !!plan.cube;
/** 답을 보여 준 뒤 이어지는 계산의 기준 */
export function lastAfter({ record, answers }: Heard, last: Plan | undefined): Plan | undefined {
  const only = answers?.length === 1 ? answers[0] : undefined;
  if (only && keeps(only)) return only.plan;
  return record ? undefined : last;
}

interface Reading {
  text: string;
  cube: ReturnType<typeof takeCube>["cube"];
  grade: ReturnType<typeof takeGrade>;
  reply: Reply;
  apply(plans: Plan[]): Answer[];
}
/** 규칙으로 읽는다. 큐브와 등급 말은 먼저 떼어 내고 나머지만 규칙과 AI가 읽는다. */
function read(question: string, prior: Plan | null | undefined, relation?: Relation): Reading {
  // 다른 부위를 말했으면 직전 답의 장비를 잇지 않는다
  const part = saidPart(question);
  const before = part && prior && part !== partOf(prior.item) ? undefined : prior;
  const taken = takeCube(withoutCall(question));
  const grade = takeGrade(taken.text, before ?? undefined, taken.cube?.id);
  const text = tidy(grade.kind === "rest" ? grade.text : taken.text);
  const reply: Reply =
    grade.kind === "plans" ? grade
    : grade.kind === "ask" ? { ...grade, final: true }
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

/**
 * 질문을 읽는다. 순서: 앞 질문에 잇기 → 큐브와 등급 말 떼기 → 규칙 → 착용 장비로 빈칸 채우기 → AI로 도구 고르기 → 도구나 잠재능력 해석.
 * 바로 알 수 있으면 heard에, 조회나 AI가 필요하면 later에 답이 온다. later가 null이면 답을 더 보여 주지 않는다.
 */
export function listen(question: string, { turns, before, relation, heroes, lead, hero }: Context, ports: Ports): { full: string; heard: Heard; later?: Promise<Heard | null> } {
  // 되물은 말에 장비나 등급만 답했으면 앞 질문에 이어 읽는다
  const asked = turns.at(-1);
  const full = (asked?.ask && ENHANCE.test(asked.full) ? joinAnswer(asked.full, withoutCall(question)) : null) ?? question;
  // 다른 내 캐릭터를 말했으면 그 캐릭터의 장비로 읽는다
  const whose = takeHero(full, heroes, lead);
  const first = read(whose.text, before, relation);
  const { reply } = first;
  if (first.cube && !first.text && before) return { full, heard: { answers: first.apply([before]), status: "직전 조건에 큐브만 바꿈" } };
  // 누구인지 말하지 않은 질문은 지금 고른 캐릭터로 정해, 나중에 캐릭터를 바꿔도 지난 답은 그대로 둔다.
  const mine = (query: AssistantQuery): AssistantQuery =>
    (query.tool === "정보" || query.tool === "스타포스") && !query.hero && !query.name && hero ? { ...query, hero: hero.id } : query;
  const shortcut = shortcutOf(withoutCall(question));
  if (shortcut) return { full, heard: { record: { query: mine(shortcut) } } };
  if (reply.kind === "plans") return { full, heard: { answers: first.apply(reply.plans), status: relation && "선택한 조건으로 계산" } };
  if (reply.kind === "relation") return { full, heard: { relation: reply } };

  const own = hasClues(first.text) || reply.final ? reply : help;
  if (first.grade.kind !== "ask" && !(ports.route && question.length <= 160)) return { full, heard: { ask: own } };
  const prior = turns.findLast((turn) => turn.record || turn.answers);
  const star = prior?.record?.query.tool === "스타포스" ? prior.record.query : undefined;

  /** AI 답이 없어도 코드가 찾은 조건이 있으면 확인을 받아 계산한다. */
  const settle = (now: Reading, answer: unknown, failed?: string): Heard => {
    const checked = crossCheck(now.text, answer, before ?? undefined);
    if (checked.kind === "plans") return { answers: now.apply(checked.plans), status: "AI와 규칙의 해석이 일치해요." };
    if (checked.kind === "pick") return { picks: checked.options.map((plans) => now.apply(plans).map((x) => x.plan)), status: failed };
    return { ask: checked.kind === "outside" ? unsupported : own, status: failed };
  };
  /** 빠진 장비와 등급을 착용 장비나 직전 스타포스 답의 장비로 채워 다시 읽는다. 조회하지 못하면 이름만으로 찾는다. */
  const refill = async (text: string): Promise<Reading & { note?: string }> => {
    const worns = !!whose.hero || mentionsWorn(text) || !star?.item;
    const id = (worns ? undefined : star.hero) ?? whose.hero?.id ?? hero?.id;
    const who = !worns && star.name ? { name: star.name } : id ? { id } : null;
    const found = (who && (await ports.gear?.(who).catch(() => null))) || null;
    const gear = found?.gear ?? [];
    const item =
      whose.hero ? null
      : star?.item ? starEquipment(star.item, gear)
      : saidPart(text) && before ? before.item
      : null;
    const { text: filled, worn } = fillItem(text, gear, item, found?.magic);
    const now = filled === whose.text ? first : read(filled, before);
    return {
      ...now,
      note: worn && `${whose.hero ? `${whose.hero.name} · ` : ""}착용 중인 ${worn.name} 기준${worn.potential ? ` · 지금 ${worn.potential.grade}` : ""}`,
    };
  };
  /** 장비나 등급만 빠진 강화 질문은 AI에 묻지 않고 채워서 읽는다. 직전 스타포스 질문을 이어받지 않게 한다. */
  const readHere = async (): Promise<Heard | null> => {
    if (!ENHANCE.test(full) || STAR.test(full)) return null;
    const now = await refill(whose.text);
    if (now.reply.kind === "plans") return { answers: now.apply(now.reply.plans), status: now.note };
    // 등업 질문에서 되물을 말은 규칙이 정한다
    return now.reply.kind === "ask" && now.grade.kind === "ask" ? { ask: now.reply } : null;
  };
  /** together는 스타포스를 함께 물었을 때의 답이다 */
  const readPotential = async (said: string, together?: Heard["record"]): Promise<Heard | null> => {
    const extra = together && { record: together };
    const now = await refill(said);
    if (now.reply.kind === "plans") return { ...extra, answers: now.apply(now.reply.plans), status: now.note };
    if ((now.reply.kind === "ask" && now.reply.final) || !ports.read) return { ...extra, ask: extra || now.reply.kind !== "ask" ? own : now.reply };
    try {
      return { ...extra, ...settle(now, await ports.read(now.text, before ? writePlan(before) : null)) };
    } catch (error) {
      const failed = ports.explain(error);
      return failed === null ? null : { ...extra, ...settle(now, null, failed) };
    }
  };
  const askAi = async (route: NonNullable<Ports["route"]>): Promise<Heard | null> => {
    const mask = (text: string) => maskNames(text, heroes, lead);
    let answer: unknown;
    try {
      answer = await route(
        mask(withoutCall(full)),
        prior ? { question: mask(withoutCall(prior.full || prior.question)), answer: writeRoute(prior.record?.query ?? null, heroes) } : null,
      );
    } catch (error) {
      const failed = ports.explain(error);
      return failed === null ? null : reply.final ? { ask: reply } : settle(first, null, failed);
    }
    const by = (heard: Heard | null): Heard | null => heard && { ...heard, by: "AI" };
    const chosen = readRoute(answer, heroes);
    if (chosen && "query" in chosen) {
      const record = { query: mine(checkName(chosen.query, full, prior?.record?.query)), missing: chosen.missing };
      return by(chosen.tool === "함께" ? await readPotential(withoutStars(whose.text), record) : { record });
    }
    if (chosen?.tool === "복합") return by({ ask: guide("여러 가지를 엮은 질문은 아직 답하지 못해요. 하나씩 물어봐 주세요.") });
    // 갈래를 잘못 골랐어도 장비와 목표가 보이면 잠재능력으로 읽는다.
    if (chosen?.tool === "강화" || crossCheck(first.text, null, before ?? undefined).kind === "pick") return by(await readPotential(whose.text));
    return by({ ask: reply.final ? reply : hasClues(first.text) ? unsupported : help });
  };
  const later = async () => {
    const here = await readHere();
    if (here) return here;
    // 등업 질문은 규칙이 되묻는다. 스타포스를 함께 물었으면 도구 고르기에 맡긴다
    return ports.route && (first.grade.kind !== "ask" || STAR.test(full)) ? askAi(ports.route) : { ask: reply };
  };
  return { full, heard: {}, later: later() };
}
