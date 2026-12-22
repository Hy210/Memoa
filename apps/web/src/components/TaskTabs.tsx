import { pendingOf, progressOf, type BossItem, type TaskItem, type Weekly } from "@memoa/core";
import { useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { art, bossIcon, difficultyArt } from "../artwork";
import { ContentRow } from "./ContentRow";
import { GuildCards } from "./GuildCards";
import { Check, Sprite, Toggle } from "./marks";

const TABS = [
  { key: "bosses", label: "주간 보스", icon: () => art("Events/arena"), none: "등록한 주간 보스가 없습니다." },
  { key: "monthly", label: "월간 보스", icon: () => bossIcon("검은 마법사"), none: "표시할 월간 보스가 없습니다." },
  { key: "guild", label: "길드", icon: () => art("Events/guild"), none: "길드 활동 기록이 없습니다." },
  { key: "quests", label: "주간 콘텐츠", icon: () => art("Events/quest"), none: "등록한 주간 콘텐츠가 없습니다." },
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
  const left = pendingOf(all).length;
  const items = pendingOnly ? pendingOf(all) : all;
  return (
    <section className="tasks" aria-label="남은 숙제">
      <div role="tablist" aria-label="숙제 종류" onKeyDown={move}>
        {TABS.map(({ key, label, icon }) => {
          const { cleared, total, complete } = progressOf(weekly[key]);
          return (
            <button
              key={key}
              ref={(node) => { buttons.current[key] = node; }}
              type="button"
              role="tab"
              id={`tab-${key}`}
              className={complete ? "complete" : undefined}
              style={{ "--ratio": total ? cleared / total : 0 } as CSSProperties}
              aria-controls="task-panel"
              aria-selected={key === active}
              tabIndex={key === active ? 0 : -1}
              onClick={() => setActive(key)}
            >
              <Sprite src={icon()} />
              <span className="label">{label}</span>
              <span className="tally">{total > 0 ? <><b>{cleared}</b> / {total}</> : "없음"}</span>
            </button>
          );
        })}
      </div>
      <div className="toolbar">
        <span>{all.length === 0 ? "" : left === 0 ? "모두 완료했습니다" : <><b>{left}개</b> 남았습니다</>}</span>
        <Toggle label="남은 항목만" on={pendingOnly} onChange={setPendingOnly} />
      </div>
      <div role="tabpanel" id="task-panel" aria-labelledby={`tab-${active}`} tabIndex={0}>
        {items.length > 0 && active === "guild" ? (
          <GuildCards weekly={weekly} pendingOnly={pendingOnly} />
        ) : items.length > 0 ? (
          <ul className="rows">
            {items.map((item, i) => "boss" in item ? (
              <li key={`${item.name}-${i}`} className={item.done ? "done" : undefined}><BossRow item={item} /></li>
            ) : <ContentRow key={`${item.name}-${i}`} item={item} />)}
          </ul>
        ) : (
          <p className="empty">{all.length > 0 ? "모두 완료했습니다." : tab.none}</p>
        )}
      </div>
    </section>
  );
}
