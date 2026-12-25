import { useState } from "react";
import {
  customItem,
  customLevels,
  estimate,
  fits,
  gradeOf,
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
  type CubeId,
  type Equipment,
  type Goal,
  type Plan,
} from "@memoa/core/assistant";
import { boxArt, itemArt, type Gear } from "../../artwork";
import { Sprite } from "../../components/marks";
import { useModal } from "../../dialog";
import { cubeName, CubePicker, type Chosen } from "./CubePicker";
import { fmt, money } from "./format";

const of =
  (...ids: number[]) =>
  (item: Equipment) =>
    !item.set && ids.includes(partOf(item));
const shelves = [
  { name: "무기·보조·엠블렘", has: of(1, 2, 3) },
  { name: "모자", has: of(6) },
  { name: "상의·하의", has: of(7, 8, 9) },
  { name: "어깨장식", has: of(14) },
  { name: "장갑", has: of(11) },
  { name: "신발", has: of(10) },
  { name: "망토", has: of(12) },
  { name: "칠흑", has: (item: Equipment) => item.set === "칠흑" },
  { name: "여명", has: (item: Equipment) => item.set === "여명" },
  { name: "그 외 장신구", has: of(13, 15, 16, 17, 18, 19, 20) },
].map(({ name, has }) => ({
  name,
  half: ["어깨장식", "장갑", "신발", "망토"].includes(name),
  items: items.filter(has).sort((a, b) => level(b) - level(a)),
}));

type Row = { stat: string; value: string; lines: boolean };
const toRow = ({ stat, value, lines }: Goal): Row => ({ stat, value: String(value), lines });
const toGoal = ({ stat, value, lines }: Row): Goal => ({ stat, value: Number(value), lines, exact: false });
const newRow = (stat: string): Row => ({
  stat,
  value: linesOnly(stat) ? "1" : stat === "쿨" ? "2" : "9",
  lines: linesOnly(stat),
});

interface Props {
  last?: Plan;
  /** 대표 캐릭터의 직업군과 주스탯. 없으면 전사 그림과 모든 스탯을 보여 준다 */
  gear: Gear | null;
  chosen: Chosen;
  onCube(additional: boolean, id?: CubeId): void;
  onSubmit(plan: Plan): void;
  onClose(): void;
}

export function ManualDialog({ last, gear, chosen, onCube, onSubmit, onClose }: Props) {
  const dialog = useModal();
  const firstRows = (item: Equipment, side: boolean, by: CubeId | undefined) =>
    (presets(item, side, gear?.stat, by)[0]?.goals ?? []).map(toRow);
  const cubeFor = (side: boolean) => (side ? chosen.additional : chosen.main);
  const start = last?.item ?? items[0]!;
  const [additional, setAdditional] = useState(last?.additional ?? false);
  const [picked, setPicked] = useState(start);
  const [custom, setCustom] = useState(isCustom(start));
  const [part, setPart] = useState(isCustom(start) ? partOf(start) : 6);
  const [lv, setLv] = useState(isCustom(start) ? String(level(start)) : "160");
  const [rows, setRows] = useState<Row[]>(() =>
    last?.goals.length === 1 ? last.goals[0]!.map(toRow) : firstRows(start, additional, cubeFor(additional)),
  );
  // 좁은 화면에서는 장비와 목표를 한 단계씩 보여 준다.
  const [step, setStep] = useState<"item" | "goal">(last ? "goal" : "item");

  const item = custom ? customItem(part, Number(lv)) : picked;
  const cube = cubeFor(additional);
  const known = item && fits(item, cube) && ratesOf(item, additional, cube) ? item : null;
  const stats = known ? statsOf(known, additional, cube) : [];
  const goals = rows.map(toGoal);
  const plan: Plan | null = known && { item: known, additional, goals: [goals], cube };
  const filled = goals.length > 0 && goals.every((g) => Number.isInteger(g.value) && g.value > 0);
  const result = plan && filled ? estimate(plan) : null;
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
  function choose(next: Equipment | null) {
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
          <h2 id="manual-title">장비 골라서 계산</h2>
          <button type="button" className="small" onClick={onClose}>
            닫기
          </button>
        </header>
        <div className="manual-panes">
          <section className="shelves" aria-label="장비">
            {shelves.map((shelf) => (
              <div key={shelf.name} role="group" aria-label={shelf.name} className={shelf.half ? "half" : undefined}>
                <h3>{shelf.name}</h3>
                <div>
                  {shelf.items.map((x) => (
                    <button
                      key={x.name}
                      type="button"
                      aria-label={x.name}
                      title={x.name}
                      aria-pressed={!custom && x === picked}
                      onClick={() => choose(x)}
                    >
                      <span className="item-icon">
                        <Sprite src={itemArt(x, gear?.line)} />
                      </span>
                      {x.short}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <div role="group" aria-label="목록에 없는 장비">
              <h3>목록에 없는 장비</h3>
              <div>
                <button type="button" className="wide" aria-pressed={custom} onClick={() => choose(null)}>
                  <span className="item-icon">
                    <Sprite src={boxArt(part, Number(lv))} />
                  </span>
                  부위와 레벨로 고르기
                </button>
              </div>
            </div>
          </section>
          <section className="target" aria-label="목표">
            <div className="chosen">
              <span className="item-icon">
                <Sprite src={custom ? boxArt(part, Number(lv)) : itemArt(picked, gear?.line)} />
              </span>
              <div>
                <strong>{custom ? "직접 고른 장비" : picked.name}</strong>
                <small>
                  {item ? `${level(item)}레벨 ${parts.find((p) => p.id === partOf(item))!.name}` : "레벨 확인"}
                </small>
              </div>
              <button type="button" className="small back" onClick={() => setStep("item")}>
                장비 바꾸기
              </button>
            </div>
            {custom && (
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
                onCube(additional, id);
                change(item, additional, id);
              }}
            />
            {known && (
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
    </dialog>
  );
}
