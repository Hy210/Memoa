import type { GearItem } from "@memoa/core";
import {
  customLevels,
  gearBlock,
  guards,
  mvpTiers,
  namedEquipment,
  parts,
  recovers,
  type StarQuery,
} from "@memoa/core/assistant";
import { useState } from "react";
import { boxArt, gearOf, itemArt } from "../../artwork";
import { Sprite } from "../../components/marks";
import { useModal } from "../../dialog";
import { money } from "./format";
import { GearPicker } from "./GearPicker";
import { GearTooltip } from "./GearTooltip";
import { listed, useStars } from "./star";
import { starEvents, type Settings, type ToolSource } from "./tools";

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

/** 스타포스를 올릴 수 있는 부위 */
const slots = parts.filter(({ id }) => ![2, 3].includes(id));
const often = [17, 18, 20, 21, 22, 23];

interface Props {
  start: StarQuery;
  source: ToolSource;
  settings: Settings;
  onSettings(change: Partial<Settings>): void;
  onSubmit(query: StarQuery): void;
  onBack(): void;
  onClose(): void;
}

/** 장비와 성급을 골라 스타포스를 계산한다. 잠재능력 창과 같은 순서다. */
export function StarDialog({ start, source, settings, onSettings, onSubmit, onBack, onClose }: Props) {
  const dialog = useModal();
  const [query, setQuery] = useState(start);
  // 좁은 화면에서는 장비와 목표를 한 단계씩 보여 준다.
  const [shown, setShown] = useState(false);
  const [step, setStep] = useState<"item" | "goal">(start.item ? "goal" : "item");
  const [part, setPart] = useState(slots[0]!.id);
  const [lv, setLv] = useState("160");
  const { loaded, target, top, from, to, block, result, note, loading } = useStars(query, source, settings);
  const change = (next: Partial<StarQuery>) => setQuery({ ...query, ...next });
  const custom = target !== null && !target.worn && !listed.some((item) => item.name === target.name);
  function choose(item: string) {
    change({ item, from: undefined, to: undefined });
    setStep("goal");
  }
  /** 목록에 없는 장비는 부위와 레벨을 이름으로 쓴다. */
  function make(id: number, level: string) {
    setPart(id);
    setLv(level);
    change({ item: `#${level}제 ${parts.find((x) => x.id === id)!.words[0]}`, from: undefined, to: undefined });
  }
  const icon = (item: GearItem) =>
    item.icon ? (
      <img src={item.icon} alt="" loading="lazy" referrerPolicy="no-referrer" />
    ) : (
      <Sprite src={boxArt(6, item.level)} />
    );
  const known = target && namedEquipment(target.name);
  const problem = !target
    ? custom || query.item
      ? `레벨은 ${customLevels.min}~${customLevels.max} 사이로 적어 주세요.`
      : "장비를 골라 주세요."
    : (block ?? "이미 이 장비의 최대 성급이에요.");

  return (
    <dialog
      ref={dialog}
      className="manager manual"
      aria-labelledby="star-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <form
        data-step={step}
        onSubmit={(event) => {
          event.preventDefault();
          if (result) onSubmit({ ...query, from, to });
        }}
      >
        <header>
          <button type="button" className="small" onClick={onBack}>
            ← 강화
          </button>
          <h2 id="star-title">스타포스 계산</h2>
          <button type="button" className="small" onClick={onClose}>
            닫기
          </button>
        </header>
        <div className="manual-panes">
          <GearPicker
            source={source}
            loaded={loaded}
            name={query.name}
            heroId={query.hero}
            startOther={!!start.item && !target?.worn && start.item.startsWith("#")}
            slot={target?.worn?.slot}
            picked={custom ? undefined : target?.name}
            custom={{ on: custom, part, level: Number(lv) }}
            line={source.me && gearOf(source.me.job)?.line}
            has={(item) => listed.includes(item)}
            block={gearBlock}
            onWorn={(item) => choose("@" + item.slot)}
            onItem={(item) => choose("#" + item.name)}
            onCustom={() => {
              make(part, lv);
              setStep("goal");
            }}
          />
          <section className="target" aria-label="목표">
            <div className="chosen">
              <span className="item-icon">
                {target?.worn ? icon(target.worn) : <Sprite src={known ? itemArt(known) : boxArt(part, Number(lv))} />}
              </span>
              <div>
                <strong>{target?.name ?? "장비를 골라 주세요"}</strong>
                <small>
                  {target &&
                    [`${target.level}레벨`, target.worn ? `지금 ${target.star}성` : "착용하지 않은 장비"].join(" · ")}
                </small>
              </div>
              {target?.worn && (
                <button type="button" className="small" onClick={() => setShown(true)}>
                  옵션 보기
                </button>
              )}
              <button type="button" className="small back" onClick={() => setStep("item")}>
                장비 바꾸기
              </button>
            </div>
            {!target?.worn && query.item?.startsWith("#") && (custom || !target) && (
              <div className="custom-item">
                <select aria-label="장비 부위" value={part} onChange={(e) => make(Number(e.target.value), lv)}>
                  {slots.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
                <label>
                  <input
                    type="number"
                    inputMode="numeric"
                    aria-label="착용 레벨"
                    value={lv}
                    onChange={(e) => make(part, e.target.value)}
                  />
                  레벨
                </label>
              </div>
            )}
            {target && !block && top > 1 && (
              <>
                <h3>목표 성급</h3>
                <div className="chips" role="group" aria-label="많이 찾는 성급">
                  {often
                    .filter((star) => star > from && star <= top)
                    .map((star) => (
                      <button
                        key={star}
                        type="button"
                        aria-pressed={to === star}
                        onClick={() => change({ from, to: star })}
                      >
                        {star}성
                      </button>
                    ))}
                </div>
                <div className="star-form">
                  <Choice
                    label="시작"
                    value={String(from)}
                    options={Array.from({ length: top }, (_, star) => [String(star), `${star}성`] as const)}
                    onChange={(value) => change({ from: Number(value), to })}
                  />
                  <Choice
                    label="목표"
                    value={String(to)}
                    options={Array.from(
                      { length: top - from },
                      (_, i) => [String(from + i + 1), `${from + i + 1}성`] as const,
                    )}
                    onChange={(value) => change({ from, to: Number(value) })}
                  />
                  <Money label="노작값" value={query.spare} onChange={(spare) => change({ spare })} />
                  <Money label="예산" value={query.budget} onChange={(budget) => change({ budget })} />
                </div>
              </>
            )}
            <h3>강화 설정</h3>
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
            <small className="star-event" role={loading ? "status" : undefined}>
              {note}
            </small>
            <small>MVP와 PC방 할인은 17성까지만 적용돼요. 설정은 이 기기에 저장돼요.</small>
          </section>
        </div>
        <footer>
          <output aria-live="polite">
            {result ? (
              <>
                <small>평균 비용</small> <strong>{money(result.total)} 메소</strong>
              </>
            ) : (
              <small>{problem}</small>
            )}
          </output>
          <button className="primary" disabled={!result}>
            자세히 보기
          </button>
        </footer>
      </form>
      {shown && target?.worn && <GearTooltip item={target.worn} onClose={() => setShown(false)} />}
    </dialog>
  );
}
