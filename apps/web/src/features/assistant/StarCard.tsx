import type { GearItem } from "@memoa/core";
import {
  estimateStars,
  guards,
  gearBlock,
  items,
  level,
  maxStars,
  mvpTiers,
  namedEquipment,
  partOf,
  recovers,
  restoreAdvice,
  starBlock,
  wornItems,
  type StarPlan,
  type StarQuery,
  type StarStep,
} from "@memoa/core/assistant";
import { useMemo } from "react";
import { itemArt } from "../../artwork";
import { Sprite } from "../../components/marks";
import { fmt, money } from "./format";
import { starEvents, usePerson, useStarEvent, type Settings, type ToolSource } from "./tools";

const percent = (value: number) => `${Number((value * 100).toPrecision(3))}%`;
const goals = [12, 15, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30];
/** 목록 장비 가운데 스타포스를 올릴 수 있는 것 */
const listed = items.filter((item) => ![2, 3].includes(partOf(item)) && !starBlock(item.name));

interface Target {
  key: string;
  name: string;
  level: number;
  star: number;
  worn?: GearItem;
}
const fromGear = (worn: GearItem): Target => ({
  key: "@" + worn.slot,
  name: worn.name,
  level: worn.level,
  star: worn.star,
  worn,
});

/** 질문의 장비를 착용 장비에서 먼저 찾고, 없으면 목록과 부위로 찾는다. */
function findTarget(said: string | undefined, gear: readonly GearItem[]): Target | null {
  if (said?.startsWith("@")) {
    const worn = gear.find(({ slot }) => slot === said.slice(1));
    return worn ? fromGear(worn) : null;
  }
  const text = said?.replace(/^#/, "");
  if (!text) return null;
  const worn = said!.startsWith("#") ? [] : wornItems(gear, text);
  // 반지처럼 여러 개면 아직 덜 올린 것부터 보여 준다
  const [best] = worn.filter((item) => !gearBlock(item)).sort((a, b) => a.star - b.star);
  if (best ?? worn[0]) return fromGear((best ?? worn[0])!);
  const item = namedEquipment(text);
  return item && { key: "#" + item.name, name: item.name, level: level(item), star: 0 };
}

const how = (step: StarStep) =>
  step.guard ? "파괴 방지" : step.restore === null ? "" : step.restore ? "터지면 그대로 복구" : "터지면 12성 복구";

/** 억 단위로 적는 금액 */
const Money = ({ label, value, onChange }: { label: string; value?: number; onChange(value?: number): void }) => (
  <label>
    {label}
    <span>
      <input
        type="number"
        inputMode="decimal"
        min={0}
        step="any"
        value={value === undefined ? "" : value / 1e8}
        onChange={(e) =>
          onChange(
            e.target.value === "" || Number(e.target.value) < 0 ? undefined : Math.round(Number(e.target.value) * 1e8),
          )
        }
      />
      억
    </span>
  </label>
);

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange(value: T): void;
}) {
  return (
    <label>
      {label}
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
const same = <T extends string>(list: readonly T[]) => list.map((x) => [x, x] as const);

interface Props {
  query: StarQuery;
  source: ToolSource;
  settings: Settings;
  onSettings(change: Partial<Settings>): void;
  onChange(query: StarQuery): void;
  /** 함께 물어본 잠재능력의 평균 비용 */
  potential?: number;
}

export function StarCard({ query, source, settings, onSettings, onChange, potential }: Props) {
  const mine = query.name ? undefined : (source.heroes.find(({ id }) => id === query.hero) ?? source.me);
  const loaded = usePerson(source, query.name ? { name: query.name } : mine ? { id: mine.id } : null, "gear");
  const gear = loaded?.state === "done" ? (loaded.value.gear ?? []) : [];
  const { event, note, loading } = useStarEvent(source, settings.event);
  const ready = gear.filter((item) => !gearBlock(item));
  const target = findTarget(query.item, gear);
  const top = target ? maxStars(target.level) : 0;
  const from = Math.min(query.from ?? target?.star ?? 0, Math.max(0, top - 1));
  const to = Math.min(
    query.to && query.to > from ? query.to : (goals.find((x) => x > from && x >= 17) ?? from + 1),
    top,
  );
  const block = target && (target.worn ? gearBlock(target.worn) : starBlock(target.name));
  const plan: StarPlan | null =
    target && !block && from < to
      ? { name: target.name, level: target.level, from, to, spare: query.spare, budget: query.budget }
      : null;
  const key = JSON.stringify([plan, settings, event]);
  // 모의 강화가 들어 있어 조건이 바뀔 때만 다시 계산한다
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  const result = useMemo(() => plan && estimateStars(plan, settings, event), [key]);
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  const advice = useMemo(() => (plan ? restoreAdvice(plan, settings, event) : []), [key]);
  const change = (next: Partial<StarQuery>) => onChange({ ...query, ...next });
  const waiting = loaded?.state === "loading";
  const title = target ? `${target.name} ${from}성 → ${to}성` : "스타포스";
  const risky = result?.steps.filter((step) => step.star >= 15) ?? [];

  return (
    <article className="potential-result record star" aria-label={title}>
      <header>
        <span className="item-icon">
          {target?.worn?.icon ? (
            <img src={target.worn.icon} alt="" referrerPolicy="no-referrer" />
          ) : (
            target && (
              <Sprite src={itemArt(namedEquipment(target.name) ?? { name: target.name, table: `6-${target.level}` })} />
            )
          )}
        </span>
        <div>
          <small>
            {target
              ? [
                  target.worn ? `${query.name ?? mine?.name ?? ""} 착용` : "착용하지 않은 장비",
                  `${target.level}제`,
                ].join(" · ")
              : "장비를 골라 주세요"}
          </small>
          <h3>{title}</h3>
        </div>
      </header>
      {loaded?.state === "failed" && <p className="record-gap">착용 장비를 조회하지 못했어요. {loaded.message}</p>}
      {waiting && <p role="status">착용 장비를 확인하고 있어요.</p>}
      {!target && !waiting && (
        <p>
          {query.item
            ? `‘${query.item.replace(/^[@#]/, "")}’이(가) 어떤 장비인지 모르겠어요. 아래에서 골라 주세요.`
            : "아래에서 장비를 골라 주세요."}
        </p>
      )}
      {block && <p>{block}</p>}
      {target && !block && from >= top && <p>이미 이 장비의 최대 성급이에요.</p>}

      {result && query.view === "복구" && (
        <>
          <p className="record-key">
            {advice.length === 0
              ? "이 구간은 파괴되지 않아 복구를 고민하지 않아도 돼요."
              : new Set(advice.map((row) => row.better)).size === 1
                ? `터지면 언제나 ${advice[0]!.better}가 유리해요.`
                : "터진 성급에 따라 유리한 쪽이 달라요."}
          </p>
          <ul>
            {advice.map(({ star, back, keep, rebuild, better }) => (
              <li key={star}>
                <span>
                  {star}성에서 터지면 <b>{better}</b>
                  <small>
                    {back}성 복구 {money(keep.total)} (장비 {keep.spares}개) · 12성부터 다시 {money(rebuild.total)}{" "}
                    (장비 {fmt(rebuild.spares)}개)
                  </small>
                </span>
                <b>{money(Math.abs(keep.total - rebuild.total))} 절약</b>
              </li>
            ))}
          </ul>
        </>
      )}
      {result && (
        <>
          <p className="record-key">
            <span>평균 비용</span>
            <strong>{money(result.total)}</strong>
          </p>
          {potential !== undefined && (
            <p>
              잠재능력 평균 {money(potential)}까지 더하면 <b>{money(result.total + potential)}</b>이에요. 터져도
              잠재능력은 흔적에 남아 따로 더했어요.
            </p>
          )}
          <dl>
            {query.budget !== undefined && result.within !== undefined && (
              <>
                <dt>{money(query.budget)} 안에 끝날 확률</dt>
                <dd>{percent(result.within)}</dd>
              </>
            )}
            <dt>메소</dt>
            <dd>{money(result.meso)}</dd>
            <dt>예비 장비</dt>
            <dd>평균 {fmt(result.spares)}개</dd>
            <dt>파괴</dt>
            <dd>평균 {fmt(result.broken)}번</dd>
            <dt>한 번도 안 터질 확률</dt>
            <dd>{percent(result.safe)}</dd>
            {result.median !== undefined && (
              <>
                <dt>50% / 90% 달성 비용</dt>
                <dd>
                  {money(result.median)} / {money(result.p90!)}
                </dd>
              </>
            )}
          </dl>
          {query.spare === undefined && result.spares > 0 && (
            <p className="record-gap">
              노작값을 넣지 않아 예비 장비는 0원으로 계산했어요. 값을 넣으면 추천이 달라질 수 있어요.
            </p>
          )}
          {risky.length > 0 && (
            <details>
              <summary>
                <b>성급별 추천</b>
                <small>파괴 방지와 복구</small>
              </summary>
              <ul>
                {risky.map((step) => (
                  <li key={step.star}>
                    <span>
                      {step.star} → {step.star + 1}성 {how(step)}
                      <small>
                        성공 {percent(step.p)} · 파괴 {percent(step.d)} · 1회 {money(step.cost)}
                      </small>
                    </span>
                    <b>{money(step.meso + step.spares * (query.spare ?? 0))}</b>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
      <p className={loading ? undefined : "star-event"} role={loading ? "status" : undefined}>
        {note}
      </p>

      <div className="star-form">
        <label className="wide">
          장비
          <select
            aria-label="장비"
            value={target?.key ?? ""}
            onChange={(e) => change({ item: e.target.value, from: undefined, to: undefined })}
          >
            {!target && <option value="">골라 주세요</option>}
            {target &&
              !ready.some((x) => "@" + x.slot === target.key) &&
              !listed.some((x) => "#" + x.name === target.key) && <option value={target.key}>{target.name}</option>}
            {ready.length > 0 && (
              <optgroup label="착용 중">
                {ready.map((item) => (
                  <option key={item.slot} value={"@" + item.slot}>
                    {item.name} ★{item.star}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="착용하지 않은 장비">
              {listed.map((item) => (
                <option key={item.name} value={"#" + item.name}>
                  {item.name}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        {target && !block && top > 1 && (
          <>
            <label>
              시작
              <select aria-label="시작" value={from} onChange={(e) => change({ from: Number(e.target.value), to })}>
                {Array.from({ length: top }, (_, star) => (
                  <option key={star} value={star}>
                    {star}성
                  </option>
                ))}
              </select>
            </label>
            <label>
              목표
              <select aria-label="목표" value={to} onChange={(e) => change({ from, to: Number(e.target.value) })}>
                {Array.from({ length: top - from }, (_, index) => from + index + 1).map((star) => (
                  <option key={star} value={star}>
                    {star}성
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <Money label="노작값" value={query.spare} onChange={(spare) => change({ spare })} />
        <Money label="예산" value={query.budget} onChange={(budget) => change({ budget })} />
      </div>
      <details className="star-settings">
        <summary>
          <b>강화 설정</b>
          <small>
            MVP {settings.mvp} · {starEvents[settings.event]}
          </small>
        </summary>
        <div className="star-form">
          <Choice
            label="이벤트"
            value={settings.event}
            options={Object.entries(starEvents) as [Settings["event"], string][]}
            onChange={(event) => onSettings({ event })}
          />
          <Choice
            label="MVP 등급"
            value={settings.mvp}
            options={same(mvpTiers)}
            onChange={(mvp) => onSettings({ mvp })}
          />
          <Choice
            label="PC방·VIP 5%"
            value={settings.pc ? "적용" : "안 함"}
            options={same(["안 함", "적용"])}
            onChange={(value) => onSettings({ pc: value === "적용" })}
          />
          <Choice
            label="파괴 방지"
            value={settings.guard}
            options={same(guards)}
            onChange={(guard) => onSettings({ guard })}
          />
          <Choice
            label="파괴됐을 때"
            value={settings.recover}
            options={same(recovers)}
            onChange={(recover) => onSettings({ recover })}
          />
        </div>
        <small>MVP와 PC방 할인은 17성까지만 적용돼요. 설정은 이 기기에 저장돼요.</small>
      </details>
      <div className="suggestions">
        <button aria-pressed={query.view === "비용"} onClick={() => change({ view: "비용" })}>
          비용
        </button>
        <button aria-pressed={query.view === "복구"} onClick={() => change({ view: "복구" })}>
          흔적 복구 비교
        </button>
      </div>
      <small>확률은 공식 공지, 강화·복구 비용은 공개 계산기들이 일치한 값이에요.</small>
    </article>
  );
}
