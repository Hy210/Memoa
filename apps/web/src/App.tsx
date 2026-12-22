import { accountEpic, formatKst, revenueOf, setParty, weekOf, weekState } from "@memoa/core";
import { useEffect, useMemo, useState } from "react";
import { BossBoard } from "./components/BossBoard";
import { GuildBoard } from "./components/GuildBoard";
import { CharacterManager } from "./components/CharacterManager";
import { CharacterBanner } from "./components/CharacterBanner";
import { EpicPanel } from "./components/EpicPanel";
import { EventPanel } from "./components/EventPanel";
import { IncomeBoard } from "./components/IncomeBoard";
import { Roster } from "./components/Roster";
import { TaskTabs } from "./components/TaskTabs";
import { art } from "./artwork";
import { Sprite } from "./components/marks";
import type { Provider } from "./provider";
import { go, ROUTES, useRoute } from "./route";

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
  const route = useRoute();
  useEffect(() => {
    // 최신 브라우저의 scrollTo는 Promise를 돌려주므로 반환하지 않는다
    void scrollTo(0, 0);
  }, [route]);
  const snapshot = useMemo(() => provider.snapshot(), [provider]);
  const { weeks, events } = snapshot;
  const [tracked, setTracked] = useState<ReadonlySet<string>>(() => new Set(snapshot.tracked));
  const [managing, setManaging] = useState(false);
  const heroes = snapshot.heroes.filter((h) => tracked.has(h.id));
  const [ledger, setLedger] = useState(snapshot.ledger);
  const [selected, setSelected] = useState(() => localStorage.getItem(SELECTED));
  const hero = heroes.find((h) => h.id === selected) ?? heroes[0];

  function select(id: string) {
    setSelected(id);
    localStorage.setItem(SELECTED, id);
  }

  function open(id: string) {
    select(id);
    go("home");
  }

  function saveTracked(ids: ReadonlySet<string>) {
    provider.saveTracked([...ids]);
    setTracked(ids);
    setManaging(false);
  }

  function saveParty(week: string, id: string, name: string, size: number) {
    provider.saveParty(week, id, name, size);
    setLedger((saved) => setParty(saved, week, id, name, size));
  }

  const weekly = hero && weeks[hero.id];
  return (
    <>
      <header className="topbar">
        <h1><img src={art("leaf")} alt="" />memoa <small>메모아</small></h1>
        <nav className="pages" aria-label="화면">
          {ROUTES.map(({ path, label, icon }) => (
            <a key={path} href={`#/${path}`} aria-current={route === path ? "page" : undefined}>
              <Sprite src={art(icon)} />{label}
            </a>
          ))}
        </nav>
        <p className="demo"><b>예시 모드</b><span>예시 시각 {formatKst(now)}</span></p>
      </header>
      {route === "board" && heroes.length > 0 ? (
        <BossBoard heroes={heroes} weeks={weeks} now={now} onOpen={open} />
      ) : route === "guild" && heroes.length > 0 ? (
        <GuildBoard heroes={heroes} weeks={weeks} now={now} onOpen={open} />
      ) : route === "income" && heroes.length > 0 ? (
        <IncomeBoard heroes={heroes} ledger={ledger} now={now} selected={hero?.id} onOpen={open} onParty={saveParty} />
      ) : (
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
      )}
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
