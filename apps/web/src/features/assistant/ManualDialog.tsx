import type { GearItem } from "@memoa/core";
import { useMemo, useState } from "react";
import {
  customItem,
  customLevels,
  estimate,
  fits,
  gradeOf,
  grades,
  guarantee,
  isCustom,
  items,
  level,
  linesOnly,
  partOf,
  parts,
  presets,
  ratesOf,
  statNames,
  statsOf,
  toEquipment,
  type CubeId,
  type Equipment,
  type Goal,
  type Grade,
  type Plan,
} from "@memoa/core/assistant";
import { boxArt, itemArt, type Gear } from "../../artwork";
import { Sprite } from "../../components/marks";
import { useModal } from "../../dialog";
import { GearPicker } from "./GearPicker";
import { GearTooltip } from "./GearTooltip";
import { settled, solve } from "./PotentialCard";
import { useMiracle, usePerson, type ToolSource } from "./tools";
import { cubeName, CubePicker, type Chosen } from "./CubePicker";
import { fmt, money } from "./format";

type Row = { stat: string; value: string; lines: boolean };
const toRow = ({ stat, value, lines }: Goal): Row => ({ stat, value: String(value), lines });
const toGoal = ({ stat, value, lines }: Row): Goal => ({ stat, value: Number(value), lines, exact: false });
const newRow = (stat: string): Row => ({
  stat,
  value: linesOnly(stat) ? "1" : stat === "쿨" ? "2" : "9",
  lines: linesOnly(stat),
});

/** 착용 장비의 지금 등급. 이미 레전드리거나 잠재능력이 없으면 없다 */
const gradeNow = (gear: GearItem, additional: boolean): Grade | undefined =>
  grades.find((grade) => grade !== "레전드리" && grade === (additional ? gear.additional : gear.potential)?.grade);

interface Props {
  last?: Plan;
  source: ToolSource;
  /** 대표 캐릭터의 직업군과 주스탯. 없으면 전사 그림과 모든 스탯을 보여 준다 */
  gear: Gear | null;
  onSubmit(plan: Plan): void;
  /** 강화 종류를 다시 고른다 */
  onBack(): void;
  onClose(): void;
}

export function ManualDialog({ last, source, gear, onSubmit, onBack, onClose }: Props) {
  const dialog = useModal();
  // 직전 계산에 쓴 큐브에서 시작한다
  const [chosen, setChosen] = useState<Chosen>(last ? { [last.additional ? "additional" : "main"]: last.cube } : {});
  const firstRows = (item: Equipment, side: boolean, by: CubeId | undefined) =>
    (presets(item, side, gear?.stat, by)[0]?.goals ?? []).map(toRow);
  const cubeFor = (side: boolean) => (side ? chosen.additional : chosen.main);
  const first = last?.item ?? items[0]!;
  /** 지금 등급. 없으면 이미 가장 높은 등급이다 */
  const [start, setStart] = useState<Grade | undefined>(last?.start);
  /** 옵션 목표 없이 등업만 */
  const [only, setOnly] = useState(!!last?.start && !last.goals.length);
  const [miracle, setMiracle] = useState(last?.miracle);
  /** 쌓인 천장. 등급이나 재설정 방법을 바꾸면 비운다 */
  const [stack, setStack] = useState(last?.stack ? String(last.stack) : "");
  function begin(grade: Grade | undefined) {
    setStart(grade);
    setStack("");
  }
  const [additional, setAdditional] = useState(last?.additional ?? false);
  const [picked, setPicked] = useState(first);
  const [custom, setCustom] = useState(isCustom(first));
  const [part, setPart] = useState(isCustom(first) ? partOf(first) : 6);
  const [lv, setLv] = useState(isCustom(first) ? String(level(first)) : "160");
  const [rows, setRows] = useState<Row[]>(() =>
    last?.goals.length === 1 ? last.goals[0]!.map(toRow) : firstRows(first, additional, cubeFor(additional)),
  );
  // 좁은 화면에서는 장비와 목표를 한 단계씩 보여 준다.
  const [shown, setShown] = useState(false);
  const [step, setStep] = useState<"item" | "goal">(last ? "goal" : "item");

  const [worn, setWorn] = useState<GearItem | null>(null);
  const loaded = usePerson(source, source.me ? { id: source.me.id } : null, "gear");

  const item = custom ? customItem(part, Number(lv)) : picked;
  const cube = cubeFor(additional);
  const known = item && fits(item, cube) && ratesOf(item, additional, cube) ? item : null;
  const stats = known ? statsOf(known, additional, cube) : [];
  const goals = rows.map(toGoal);
  // 큐브마다 오를 수 있는 가장 높은 등급이 다르다
  const top = gradeOf(cube) as Grade;
  const lower = grades.slice(0, grades.indexOf(top)).toReversed();
  const from = start && lower.includes(start) ? start : undefined;
  const limit = from && guarantee(additional, from, cube);
  const plan: Plan | null = known && {
    item: known,
    additional,
    goals: only && from ? [] : [goals],
    cube,
    start: from,
    ...(only && from && { end: top }),
    miracle: from ? miracle : undefined,
    stack: from && limit ? Math.min(Math.max(0, Math.floor(Number(stack) || 0)), limit) || undefined : undefined,
  };
  const filled = (only && !!from) || (goals.length > 0 && goals.every((g) => Number.isInteger(g.value) && g.value > 0));
  const today = useMiracle(source, !!from);
  const key = JSON.stringify(plan);
  // 등업은 모의 결과까지 구하므로 조건이 바뀔 때만 계산한다
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  const solved = useMemo(() => (plan && filled ? solve([plan])[0]! : null), [key, filled]);
  const result = solved && settled(solved, today).result;
  const problem = !item
    ? `레벨은 ${customLevels.min}~${customLevels.max} 사이로 적어 주세요.`
    : !fits(item, cube)
      ? "대적자 큐브는 제네시스·데스티니 무기에만 쓸 수 있어요."
      : !known
        ? "이 부위는 201레벨 이상의 공식 확률표가 없어요."
        : !filled
          ? "옵션과 수치를 적어 주세요."
          : `${gradeOf(cube)} 세 줄로 나올 수 없는 조합이에요.`;

  /** 바꾼 장비에서도 나올 수 있으면 목표를 그대로 둔다. */
  function change(next: Equipment | null, side: boolean, by: CubeId | undefined) {
    if (!next || !fits(next, by) || !ratesOf(next, side, by)) return;
    if (!filled || !estimate({ item: next, additional: side, goals: [goals], cube: by }))
      setRows(firstRows(next, side, by));
  }
  /** 착용 장비를 고른다. 목록에 없으면 부위와 레벨로 바꿔 계산한다. */
  function wear(next: GearItem) {
    const target = toEquipment(next)!;
    choose(target);
    if (isCustom(target)) {
      setCustom(true);
      setPart(partOf(target));
      setLv(String(level(target)));
    }
    setWorn(next);
    begin(gradeNow(next, additional));
  }
  function choose(next: Equipment | null) {
    setWorn(null);
    setCustom(!next);
    if (next) setPicked(next);
    // 다른 부위로 옮기면 그 장비에서 많이 찾는 목표부터 보여 준다.
    const target = next ?? customItem(part, Number(lv));
    if (target && item && partOf(target) !== partOf(item)) setRows(firstRows(target, additional, cubeFor(additional)));
    else change(target, additional, cube);
    setStep("goal");
  }
  const edit = (i: number, row: Partial<Row>) => setRows(rows.map((old, j) => (j === i ? { ...old, ...row } : old)));
  const free = stats.filter((stat) => !rows.some((row) => row.stat === stat));

  return (
    <dialog
      ref={dialog}
      className="manager manual"
      aria-labelledby="manual-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <form
        data-step={step}
        onSubmit={(event) => {
          event.preventDefault();
          if (plan && result) onSubmit(plan);
        }}
      >
        <header>
          <button type="button" className="small" onClick={onBack}>
            ← 강화
          </button>
          <h2 id="manual-title">잠재능력 계산</h2>
          <button type="button" className="small" onClick={onClose}>
            닫기
          </button>
        </header>
        <div className="manual-panes">
          <GearPicker
            source={source}
            loaded={loaded}
            heroId={source.me?.id}
            startOther={!!last}
            slot={worn?.slot}
            picked={custom ? undefined : picked.name}
            custom={{ on: custom, part, level: Number(lv) }}
            line={gear?.line}
            has={() => true}
            block={(x) => (toEquipment(x) ? null : "잠재능력을 계산할 수 없는 장비예요.")}
            onWorn={wear}
            onItem={(x) => choose(x)}
            onCustom={() => choose(null)}
          />
          <section className="target" aria-label="목표">
            <div className="chosen">
              <span className="item-icon">
                {worn?.icon ? (
                  <img src={worn.icon} alt="" referrerPolicy="no-referrer" />
                ) : (
                  <Sprite src={custom ? boxArt(part, Number(lv)) : itemArt(picked, gear?.line)} />
                )}
              </span>
              <div>
                <strong>{worn?.name ?? (custom ? "직접 고른 장비" : picked.name)}</strong>
                <small>
                  {item ? `${level(item)}레벨 ${parts.find((p) => p.id === partOf(item))!.name}` : "레벨 확인"}
                </small>
              </div>
              {worn && (
                <button type="button" className="small" onClick={() => setShown(true)}>
                  옵션 보기
                </button>
              )}
              <button type="button" className="small back" onClick={() => setStep("item")}>
                장비 바꾸기
              </button>
            </div>
            {custom && !worn && (
              <div className="custom-item">
                <select
                  aria-label="장비 부위"
                  value={part}
                  onChange={(e) => {
                    const next = customItem(Number(e.target.value), Number(lv));
                    setPart(Number(e.target.value));
                    if (next) setRows(firstRows(next, additional, cubeFor(additional)));
                  }}
                >
                  {parts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <label>
                  <input
                    type="number"
                    inputMode="numeric"
                    aria-label="착용 레벨"
                    value={lv}
                    onChange={(e) => {
                      setLv(e.target.value);
                      change(customItem(part, Number(e.target.value)), additional, cube);
                    }}
                  />
                  레벨
                </label>
              </div>
            )}
            <div className="sides" role="group" aria-label="잠재 종류">
              {[false, true].map((side) => (
                <button
                  key={String(side)}
                  type="button"
                  aria-pressed={additional === side}
                  onClick={() => {
                    setAdditional(side);
                    if (worn) begin(gradeNow(worn, side));
                    else setStack("");
                    change(item, side, cubeFor(side));
                  }}
                >
                  {side ? "에디셔널" : "윗잠"}
                </button>
              ))}
            </div>
            <CubePicker
              additional={additional}
              value={cube}
              onChange={(id) => {
                setChosen({ ...chosen, [additional ? "additional" : "main"]: id });
                setStack("");
                change(item, additional, id);
              }}
            />
            <h3>지금 등급</h3>
            <div className="chips" role="group" aria-label="지금 등급">
              {[undefined, ...lower].map((grade) => (
                <button key={grade ?? top} type="button" aria-pressed={from === grade} onClick={() => begin(grade)}>
                  {grade ?? top}
                </button>
              ))}
            </div>
            {from && (
              <div className="star-form">
                <label>
                  계산할 것
                  <select
                    aria-label="계산할 것"
                    value={only ? "등업" : "옵션"}
                    onChange={(e) => setOnly(e.target.value === "등업")}
                  >
                    <option value="옵션">등업하고 옵션까지</option>
                    <option value="등업">{top}까지 등업만</option>
                  </select>
                </label>
                {limit !== undefined && (
                  <label>
                    쌓인 천장 (최대 {limit})
                    <input
                      type="number"
                      inputMode="numeric"
                      aria-label="쌓인 천장"
                      min={0}
                      max={limit}
                      placeholder="0"
                      value={stack}
                      onChange={(e) => setStack(e.target.value)}
                    />
                  </label>
                )}
                <label>
                  미라클 타임
                  <select
                    aria-label="미라클 타임"
                    value={miracle === undefined ? "자동" : miracle ? "적용" : "안 함"}
                    onChange={(e) => setMiracle(e.target.value === "자동" ? undefined : e.target.value === "적용")}
                  >
                    <option value="자동">오늘 썬데이 자동</option>
                    <option value="적용">적용</option>
                    <option value="안 함">안 함</option>
                  </select>
                </label>
              </div>
            )}
            {known && !(only && from) && (
              <>
                <h3>많이 찾는 목표</h3>
                <div className="chips" role="group" aria-label="많이 찾는 목표">
                  {presets(known, additional, gear?.stat, cube).map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      aria-pressed={JSON.stringify(preset.goals) === JSON.stringify(goals)}
                      onClick={() => setRows(preset.goals.map(toRow))}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <h3>옵션 직접 적기</h3>
                <div className="goal-rows">
                  {rows.map((row, i) => (
                    <div key={i}>
                      <select
                        aria-label={`옵션 ${i + 1}`}
                        value={row.stat}
                        onChange={(e) => edit(i, newRow(e.target.value))}
                      >
                        {stats
                          .filter((stat) => stat === row.stat || free.includes(stat))
                          .map((stat) => (
                            <option key={stat} value={stat}>
                              {statNames[stat] ?? stat}
                            </option>
                          ))}
                      </select>
                      <input
                        type="number"
                        inputMode="numeric"
                        aria-label={`수치 ${i + 1}`}
                        value={row.value}
                        onChange={(e) => edit(i, { value: e.target.value })}
                      />
                      {linesOnly(row.stat) || row.stat === "쿨" ? (
                        <span className="unit">{row.lines ? "줄" : "초"} 이상</span>
                      ) : (
                        <select
                          aria-label={`단위 ${i + 1}`}
                          value={row.lines ? "줄" : "%"}
                          onChange={(e) =>
                            edit(i, { lines: e.target.value === "줄", value: e.target.value === "줄" ? "1" : "9" })
                          }
                        >
                          <option value="%">% 이상</option>
                          <option value="줄">줄 이상</option>
                        </select>
                      )}
                      {rows.length > 1 && (
                        <button
                          type="button"
                          className="small"
                          aria-label={`옵션 ${i + 1} 빼기`}
                          onClick={() => setRows(rows.filter((_, j) => j !== i))}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  ))}
                  {rows.length < 3 && free[0] && (
                    <button
                      type="button"
                      className="small"
                      onClick={() =>
                        setRows([...rows, newRow(free.find((stat) => stat === (gear?.stat ?? "힘")) ?? free[0]!)])
                      }
                    >
                      + 함께 필요한 옵션
                    </button>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
        <footer>
          <output aria-live="polite">
            {result ? (
              <>
                <small>{cube ? cubeName(cube) + " 평균" : "평균 비용"}</small>{" "}
                <strong>{cube ? fmt(result.mean) + "개" : money(result.mean) + " 메소"}</strong>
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
      {shown && worn && <GearTooltip item={worn} onClose={() => setShown(false)} />}
    </dialog>
  );
}
