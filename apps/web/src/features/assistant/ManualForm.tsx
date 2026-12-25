import { useEffect, useRef, useState } from "react";
import {
  customItem,
  customLevels,
  estimate,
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
  type Equipment,
  type Goal,
  type Plan,
} from "@memoa/core/assistant";
import { itemArt, slotArt } from "../../artwork";
import { Sprite } from "../../components/marks";

const of =
  (...ids: number[]) =>
  (item: Equipment) =>
    ids.includes(partOf(item));
const groups: { name: string; has(item: Equipment): boolean }[] = [
  { name: "무기·보조·엠블렘", has: of(1, 2, 3) },
  { name: "모자", has: of(6) },
  { name: "상의·하의", has: of(7, 8, 9) },
  { name: "어깨장식", has: of(14) },
  { name: "장갑", has: of(11) },
  { name: "신발", has: of(10) },
  { name: "망토", has: of(12) },
  { name: "칠흑", has: (item) => item.set === "칠흑" },
  { name: "여명", has: (item) => item.set === "여명" },
  { name: "그 외 장신구", has: (item) => !item.set && partOf(item) >= 13 && partOf(item) !== 14 },
];
const CUSTOM = "직접 입력";
const inGroup = (name: string) =>
  items.filter((item) => groups.find((g) => g.name === name)?.has(item)).sort((a, b) => level(b) - level(a));

type Row = { stat: string; value: string; lines: boolean };
const toRow = ({ stat, value, lines }: Goal): Row => ({ stat, value: String(value), lines });
const toGoal = ({ stat, value, lines }: Row): Goal => ({ stat, value: Number(value), lines, exact: false });
const firstRows = (item: Equipment, additional: boolean): Row[] =>
  (presets(item, additional)[0]?.goals ?? []).map(toRow);
const newRow = (stat: string): Row => ({
  stat,
  value: linesOnly(stat) ? "1" : stat === "쿨" ? "2" : "9",
  lines: linesOnly(stat),
});

export function ManualForm({ last, onSubmit }: { last?: Plan; onSubmit(plan: Plan): void }) {
  const start = last?.item ?? items[0]!;
  const [additional, setAdditional] = useState(last?.additional ?? false);
  const [group, setGroup] = useState(isCustom(start) ? CUSTOM : groups.find((g) => g.has(start))!.name);
  const [picked, setPicked] = useState(start);
  const [part, setPart] = useState(isCustom(start) ? partOf(start) : 6);
  const [lv, setLv] = useState(isCustom(start) ? String(level(start)) : "160");
  const [rows, setRows] = useState<Row[]>(() =>
    last?.goals.length === 1 ? last.goals[0]!.map(toRow) : firstRows(start, additional),
  );
  const custom = group === CUSTOM;
  const item = custom ? customItem(part, Number(lv)) : picked;
  const known = item && ratesOf(item, additional) ? item : null;
  const stats = known ? statsOf(known, additional) : [];

  const goals = rows.map(toGoal);
  const plan: Plan | null = known && { item: known, additional, goals: [goals] };
  const filled = goals.length > 0 && goals.every((g) => Number.isInteger(g.value) && g.value > 0);
  const possible = plan && filled && estimate(plan);
  const problem = !item
    ? `레벨은 ${customLevels.min}~${customLevels.max} 사이로 적어 주세요.`
    : !known
      ? "이 부위는 201레벨 이상의 공식 확률표가 없어요."
      : !filled
        ? "옵션과 수치를 적어 주세요."
        : !possible
          ? "세 줄로 나올 수 없는 조합이에요."
          : "";

  /** 바꾼 장비에서도 나올 수 있으면 목표를 그대로 둔다. */
  function change(next: Equipment | null, side = additional) {
    if (!next || !ratesOf(next, side)) return;
    if (!filled || !estimate({ item: next, additional: side, goals: [goals] })) setRows(firstRows(next, side));
  }
  const choose = (next: Equipment) => {
    setPicked(next);
    change(next);
  };
  const edit = (i: number, row: Partial<Row>) => setRows(rows.map((old, j) => (j === i ? { ...old, ...row } : old)));
  const form = useRef<HTMLFormElement>(null);
  // 좁은 화면에서 옆으로 넘기는 목록의 선택 항목이 보이게 한다.
  useEffect(() => {
    for (const el of form.current?.querySelectorAll(
      ".chips:first-child [aria-pressed=true], .item-grid [aria-pressed=true]",
    ) ?? [])
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [group]);
  const free = stats.filter((stat) => !rows.some((row) => row.stat === stat));

  return (
    <form
      ref={form}
      className="manual"
      aria-label="직접 설정"
      onSubmit={(e) => {
        e.preventDefault();
        if (plan && possible) onSubmit(plan);
      }}
    >
      <div className="manual-body">
        <div className="chips" role="group" aria-label="장비 분류">
          {[...groups.map((g) => g.name), CUSTOM].map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={group === name}
              onClick={() => {
                setGroup(name);
                if (name === CUSTOM) change(customItem(part, Number(lv)));
                else choose(inGroup(name).find((x) => x === picked) ?? inGroup(name)[0]!);
              }}
            >
              {name}
            </button>
          ))}
        </div>
        {custom ? (
          <div className="custom-item">
            <span className="item-icon">
              <Sprite src={slotArt(part)} />
            </span>
            <select
              aria-label="장비 부위"
              value={part}
              onChange={(e) => {
                setPart(Number(e.target.value));
                change(customItem(Number(e.target.value), Number(lv)));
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
                min={customLevels.min}
                max={customLevels.max}
                value={lv}
                onChange={(e) => {
                  setLv(e.target.value);
                  change(customItem(part, Number(e.target.value)));
                }}
              />
              레벨
            </label>
          </div>
        ) : (
          <div className="item-grid" role="group" aria-label="장비">
            {inGroup(group).map((x) => (
              <button key={x.name} type="button" aria-pressed={x === picked} onClick={() => choose(x)}>
                <span className="item-icon">
                  <Sprite src={itemArt(x)} />
                </span>
                {x.name}
              </button>
            ))}
          </div>
        )}
        <div className="chips" role="group" aria-label="잠재 종류">
          {[false, true].map((side) => (
            <button
              key={String(side)}
              type="button"
              aria-pressed={additional === side}
              onClick={() => {
                setAdditional(side);
                change(item, side);
              }}
            >
              {side ? "에디셔널" : "윗잠"}
            </button>
          ))}
        </div>
        {known && (
          <>
            <div className="chips" role="group" aria-label="추천 목표">
              {presets(known, additional).map((preset) => (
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
            <div className="goal-rows" role="group" aria-label="목표 직접 입력">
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
                    min={1}
                    max={row.lines ? 3 : 99}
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
                  <button
                    type="button"
                    className="small"
                    aria-label={`옵션 ${i + 1} 빼기`}
                    disabled={rows.length === 1}
                    onClick={() => setRows(rows.filter((_, j) => j !== i))}
                  >
                    ×
                  </button>
                </div>
              ))}
              {rows.length < 3 && free[0] && (
                <button
                  type="button"
                  className="small"
                  onClick={() => setRows([...rows, newRow(free.find((stat) => stat === "힘") ?? free[0]!)])}
                >
                  + 함께 필요한 옵션
                </button>
              )}
            </div>
          </>
        )}
      </div>
      <div className="manual-foot">
        <small role="status">{problem}</small>
        <button className="primary" disabled={!!problem}>
          계산
        </button>
      </div>
    </form>
  );
}
