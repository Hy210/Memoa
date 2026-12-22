import { accountEpic, formatKst, recordSales, revenueOf, weekOf, weekState, type Ledger } from "@memoa/core";
import { useEffect, useMemo, useState } from "react";
import { CharacterManager } from "./components/CharacterManager";
import { CharacterBanner } from "./components/CharacterBanner";
import { EpicPanel } from "./components/EpicPanel";
import { EventPanel } from "./components/EventPanel";
import { Roster } from "./components/Roster";
import { TaskTabs } from "./components/TaskTabs";
import { art } from "./artwork";
import type { Provider } from "./provider";

const SELECTED = "memoa.demo.selected";

function useNow(provider: Provider): number {
  const [now, setNow] = useState(() => provider.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(provider.now()), 1000);
    return () => clearInterval(timer);
  }, [provider]);
  return now;
}

export function App({ provider }: { provider: Provider }) {
  const now = useNow(provider);
  const snapshot = useMemo(() => provider.snapshot(), [provider]);
  const { weeks, events } = snapshot;
  const [tracked, setTracked] = useState<ReadonlySet<string>>(() => new Set(snapshot.tracked));
  const [managing, setManaging] = useState(false);
  const heroes = snapshot.heroes.filter((h) => tracked.has(h.id));
  const ledger = useMemo(
    () =>
      Object.entries(weeks).reduce<Ledger>(
        (saved, [id, weekly]) => recordSales(saved, id, weekly, weekly.fetchedAt),
        {},
      ),
    [weeks],
  );
  const [selected, setSelected] = useState(() => localStorage.getItem(SELECTED));
  const hero = heroes.find((h) => h.id === selected) ?? heroes[0];

  function select(id: string) {
    setSelected(id);
    localStorage.setItem(SELECTED, id);
  }

  function saveTracked(ids: ReadonlySet<string>) {
    provider.saveTracked([...ids]);
    setTracked(ids);
    setManaging(false);
  }

  const weekly = hero && weeks[hero.id];
  return (
    <>
      <header className="topbar">
        <h1><img src={art("leaf")} alt="" />memoa <small>메모아</small></h1>
        <p className="demo"><b>예시 모드</b><span>예시 시각 {formatKst(now)}</span></p>
      </header>
      <div className="layout">
        <Roster heroes={heroes} weeks={weeks} now={now} selected={hero?.id} onSelect={select} onManage={() => setManaging(true)} />
        <main>
          {hero ? (
            <>
              <CharacterBanner
                hero={hero}
                weekly={weekly}
                state={weekState(weekly, now)}
                revenue={revenueOf(ledger, weekOf(now), hero.id)}
              />
              <TaskTabs weekly={weekly} />
            </>
          ) : (
            <div className="empty">
              <p>추적 중인 캐릭터가 없습니다.</p>
              <button type="button" className="primary" onClick={() => setManaging(true)}>캐릭터 선택하기</button>
            </div>
          )}
          <EpicPanel items={accountEpic(heroes.flatMap((h) => weeks[h.id] ?? []), now)} />
        </main>
        <EventPanel events={events} now={now} />
      </div>
      {managing && (
        <CharacterManager
          heroes={snapshot.heroes}
          tracked={tracked}
          onSave={saveTracked}
          onCancel={() => setManaging(false)}
        />
      )}
      <footer>
        <span>실제 계정과 관계없는 예시 데이터입니다.</span>
        <span>Data based on NEXON Open API</span>
      </footer>
    </>
  );
}
