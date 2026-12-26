import { accountEpic, formatKst, settle, weekOf, weekState } from "@memoa/core";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { CharacterBanner } from "./components/CharacterBanner";
import { CharacterManager } from "./components/CharacterManager";
import { ConnectForm } from "./components/ConnectForm";
import { DeviceHint, InstallHint } from "./components/Hints";
import { EpicPanel } from "./components/EpicPanel";
import { EventPanel } from "./components/EventPanel";
import { Roster } from "./components/Roster";
import { TaskTabs } from "./components/TaskTabs";
import { TopBar } from "./components/TopBar";
import type { Provider, Snapshot } from "./provider";
import { go, useRoute } from "./route";
import { leadHero } from "./tracking";
import { useDashboard } from "./useDashboard";

const GuildBoard = lazy(() => import("./features/guild/GuildBoard"));
const IncomeBoard = lazy(() => import("./components/IncomeBoard").then(m => ({default:m.IncomeBoard})));
const BossBoard = lazy(() => import("./components/BossBoard").then(m => ({default:m.BossBoard})));
const Settings = lazy(() => import("./components/Settings"));
const Assistant = lazy(() => import("./features/assistant/Assistant"));
const SELECTED = "memoa.selected";
const MINUTE = 60_000;

/** 화면은 분 단위로만 시간을 보여 주므로 분이 바뀔 때만 다시 그린다. 목요일 0시도 분의 경계다. */
function useNow(provider: Provider): number {
  const [now, setNow] = useState(() => provider.now());
  useEffect(() => {
    let timer: number;
    const tick = () => {
      window.clearTimeout(timer);
      const next = provider.now();
      setNow(next);
      if (!document.hidden) timer = window.setTimeout(tick, MINUTE - (next % MINUTE));
    };
    tick();
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [provider]);
  return now;
}

interface Props {
  provider: Provider;
  initial: Snapshot;
  /** 들어오자마자 보여 줄 말 */
  notice: string;
  onSignedOut(): void;
}

export function App({ provider, initial, notice, onSignedOut }: Props) {
  const now = useNow(provider);
  const route = useRoute();
  useEffect(() => {
    // 최신 브라우저의 scrollTo는 Promise를 돌려주므로 반환하지 않는다
    void scrollTo(0, 0);
  }, [route]);

  const { snapshot, busy, message, ...actions } = useDashboard(provider, initial, notice, onSignedOut);
  const { weeks, events, ledger, source, connected } = snapshot;
  const tracked = useMemo<ReadonlySet<string>>(() => new Set(snapshot.tracked), [snapshot.tracked]);
  const heroes = useMemo(() => snapshot.heroes.filter((h) => tracked.has(h.id)), [snapshot.heroes, tracked]);
  const [selected, setSelected] = useState(() => localStorage.getItem(SELECTED));
  const hero = heroes.find((h) => h.id === selected) ?? heroes[0];
  const [managing, setManaging] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const live = provider.live !== undefined;

  function select(id: string) {
    setSelected(id);
    localStorage.setItem(SELECTED, id);
    actions.refreshHero(id);
  }

  function open(id: string) {
    select(id);
    go("home");
  }

  function page() {
    if (source === null)
      return (
        <main className="entry">
          <h2>넥슨 계정 연결</h2>
          <ConnectForm action="확인하고 연결" connect={actions.connect} onExpired={onSignedOut} />
        </main>
      );
    if (route === "assistant") return <Assistant lead={leadHero(heroes)} look={source === "nexon" ? provider.live?.look : undefined} feedback={source === "nexon" ? provider.live?.feedback : undefined} suggest={source === "nexon" ? provider.live?.suggest : undefined} aiUsage={source === "nexon" ? provider.live?.aiUsage : undefined} readQuestion={source === "nexon" ? provider.live?.readQuestion : undefined} routeQuestion={source === "nexon" ? provider.live?.routeQuestion : undefined} records={{ heroes, weeks, ledger, now, events, eventsAt: snapshot.eventsAt, archive: snapshot.archive ?? [], loadWeek: actions.loadWeek, freshEvents: actions.freshEvents, onExpired: onSignedOut, ...(source === "nexon" && { person: provider.live?.person, personLook: provider.live?.personLook, sundayImage: provider.live?.sundayImage, sundayBenefits: provider.live?.sundayBenefits }) }} onExpired={onSignedOut} />;
    if (heroes.length > 0) {
      const shared = { heroes, now, onOpen: open };
      if (route === "board") return <BossBoard {...shared} weeks={weeks} />;
      if (route === "guild") return <GuildBoard {...shared} weeks={weeks} selected={hero?.id} service={source === "nexon" ? provider.live?.guild : undefined} onExpired={onSignedOut} connected={connected} />;
      if (route === "income") return <IncomeBoard {...shared} ledger={ledger} archive={snapshot.archive} loadWeek={actions.loadWeek} selected={hero?.id} onParty={actions.saveParty} />;
    }
    const weekly = hero && weeks[hero.id];
    return (
      <div className="layout">
        <Roster heroes={heroes} weeks={weeks} now={now} selected={hero?.id} onSelect={select} onManage={() => setManaging(true)} />
        <main>
          {hero ? (
            <>
              <CharacterBanner hero={hero} look={source === "nexon" ? provider.live?.look : undefined} weekly={weekly} state={weekState(weekly, now)} revenue={settle(ledger, weekOf(now), heroes).heroes[hero.id]?.revenue ?? null} />
              <TaskTabs weekly={weekly} now={now} live={live} />
            </>
          ) : (
            <div className="empty">
              <p>아직 고른 캐릭터가 없습니다.</p>
              <button type="button" className="primary" onClick={() => setManaging(true)}>캐릭터 고르기</button>
            </div>
          )}
          <EpicPanel items={accountEpic(heroes.flatMap((h) => weeks[h.id] ?? []), now)} />
        </main>
        <EventPanel
          events={events}
          now={now}
          live={live ? { busy: busy || !connected, checkedAt: snapshot.eventsAt, onRefresh: actions.refreshEvents } : undefined}
          loadSunday={provider.live?.sundayImage}
          onExpired={onSignedOut}
        />
      </div>
    );
  }

  return (
    <>
      <TopBar route={route}>
        {live ? (
          <div className="controls">
            {source === "mock" ? <b>모의 서버</b> : source === "nexon" && !connected && <b>키 없음</b>}
            <button type="button" className="small" onClick={() => setShowSettings(true)}>설정</button>
            <button type="button" className="small refresh" disabled={busy || !connected} onClick={actions.refreshEverything}>새로고침</button>
          </div>
        ) : (
          <p className="controls"><b>예시 모드</b><span>예시 시각 {formatKst(now)}</span></p>
        )}
      </TopBar>
      <p className="notice" role="status">{message}</p>
      {live && <InstallHint />}
      {live && !snapshot.deviceRegistered && <DeviceHint onRegister={actions.registerDevice} />}
      <Suspense fallback={<p className="empty" role="status">불러오는 중…</p>}>{page()}</Suspense>
      {showSettings && (
        <Suspense>
          <Settings
            source={source}
            connected={connected}
            onConnect={actions.connect}
            onDisconnect={actions.disconnect}
            registered={snapshot.deviceRegistered}
            onRegister={actions.addDevice}
            onClose={() => setShowSettings(false)}
            onSignOut={() => { setShowSettings(false); void actions.signOut(); }}
            onExpired={onSignedOut}
          />
        </Suspense>
      )}
      {managing && (
        <CharacterManager
          heroes={snapshot.heroes}
          tracked={tracked}
          onSave={async (ids) => {
            const saved = await actions.saveTracked(ids);
            if (saved) setManaging(false);
            return saved;
          }}
          onCancel={() => setManaging(false)}
        />
      )}
      <footer>
        <span>{source === "mock" && `실제 계정과 관계없는 ${live ? "모의" : "예시"} 데이터입니다.`}</span>
        <span>Data based on NEXON Open API</span>
      </footer>
    </>
  );
}
