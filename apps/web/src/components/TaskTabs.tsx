import { pendingOf, progressOf, type BossItem, type TaskItem, type Weekly } from "@memoa/core";
import { useRef, useState, type KeyboardEvent } from "react";
import { bossIcon, difficultyArt } from "../artwork";
import { GuildCards } from "./GuildCards";
import { Check, Sprite } from "./marks";

const TABS = [
  { key: "bosses", label: "주간 보스", none: "등록한 주간 보스가 없습니다." },
  { key: "monthly", label: "월간 보스", none: "표시할 월간 보스가 없습니다." },
  { key: "guild", label: "길드", none: "길드 활동 기록이 없습니다." },
  { key: "quests", label: "주간 콘텐츠", none: "등록한 주간 콘텐츠가 없습니다." },
] as const;
type TabKey = (typeof TABS)[number]["key"];

function BossRow({ item }: { item: BossItem }) {
  const difficulty = difficultyArt(item.difficulty);
  return (
    <>
      <span className="tile"><Sprite src={bossIcon(item.boss)} />{item.done && <Check boss />}</span>
      {difficulty
        ? <Sprite className="difficulty" src={difficulty} alt={item.difficulty} />
        : item.difficulty && <span className="difficulty">{item.difficulty}</span>}
      <span className="name">{item.boss}</span>
      <span className={item.done === null ? "status unknown" : "sr-only"}>{item.status}</span>
    </>
  );
}

const TaskRow = ({ item }: { item: TaskItem }) => (
  <>
    <span className="name">{item.name}</span>
    <span className={item.done === null ? "status unknown" : "status"}>{item.status}</span>
    {item.done && <Check />}
  </>
);

export function TaskTabs({ weekly, live }: { weekly: Weekly | undefined; live: boolean }) {
  const [active, setActive] = useState<TabKey>("bosses");
  const [pendingOnly, setPendingOnly] = useState(false);
  const buttons = useRef<Partial<Record<TabKey, HTMLButtonElement | null>>>({});

  if (!weekly)
    return <p className="empty">조회한 기록이 없어 남은 숙제를 알 수 없습니다.<br />{live ? "목록에서 캐릭터를 다시 누르면 조회합니다." : "예시 모드에서는 새로 조회하지 않습니다."}</p>;

  function move(event: KeyboardEvent) {
    const index = TABS.findIndex((tab) => tab.key === active);
    const target = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: TABS.length - 1 }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    const { key } = TABS[(target + TABS.length) % TABS.length]!;
    setActive(key);
    buttons.current[key]?.focus();
  }

  const tab = TABS.find((t) => t.key === active)!;
  const all: (TaskItem | BossItem)[] = weekly[active];
  const items = pendingOnly ? pendingOf(all) : all;
  return (
    <section className="tasks" aria-label="남은 숙제">
      <div className="toolbar">
        <div role="tablist" aria-label="숙제 종류" onKeyDown={move}>
          {TABS.map(({ key, label }) => {
            const { cleared, total } = progressOf(weekly[key]);
            return (
              <button
                key={key}
                ref={(node) => { buttons.current[key] = node; }}
                type="button"
                role="tab"
                id={`tab-${key}`}
                aria-controls="task-panel"
                aria-selected={key === active}
                tabIndex={key === active ? 0 : -1}
                onClick={() => setActive(key)}
              >
                {label} {total > 0 && <span>{cleared}/{total}</span>}
              </button>
            );
          })}
        </div>
        <button type="button" className="filter" aria-pressed={pendingOnly} onClick={() => setPendingOnly(!pendingOnly)}>
          남은 항목만
        </button>
      </div>
      <div role="tabpanel" id="task-panel" aria-labelledby={`tab-${active}`} tabIndex={0}>
        {items.length > 0 && active === "guild" ? (
          <GuildCards weekly={weekly} pendingOnly={pendingOnly} />
        ) : items.length > 0 ? (
          <ul className="rows">
            {items.map((item, i) => (
              <li key={`${item.name}-${i}`} className={item.done ? "done" : undefined}>
                {"boss" in item ? <BossRow item={item} /> : <TaskRow item={item} />}
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">{all.length > 0 ? "모두 완료했습니다." : tab.none}</p>
        )}
      </div>
    </section>
  );
}
