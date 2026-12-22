import type { RefreshOutcome, RefreshTarget } from "@memoa/contracts";
import { accountEpic, formatKst, formatKstSeconds, isFresh, revenueOf, weekOf, weekState } from "@memoa/core";
import { useEffect, useMemo, useState } from "react";
import { BossBoard } from "./components/BossBoard";
import { GuildBoard } from "./components/GuildBoard";
import { CharacterManager } from "./components/CharacterManager";
import { CharacterBanner } from "./components/CharacterBanner";
import { ConnectForm } from "./components/ConnectForm";
import { EpicPanel } from "./components/EpicPanel";
import { EventPanel } from "./components/EventPanel";
import { IncomeBoard } from "./components/IncomeBoard";
import { Settings } from "./components/Settings";
import { Roster } from "./components/Roster";
import { TaskTabs } from "./components/TaskTabs";
import { art } from "./artwork";
import { Sprite } from "./components/marks";
import { ProviderError, type Provider, type Snapshot } from "./provider";
import { describe, refreshAll } from "./refresh";
import { connectNexon } from "./server/auth";
import { go, ROUTES, useRoute } from "./route";

const SELECTED = "memoa.selected";

function useNow(provider: Provider): number {
  const [now, setNow] = useState(() => provider.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(provider.now()), 1000);
    return () => clearInterval(timer);
  }, [provider]);
  return now;
}

interface Props {
  provider: Provider;
  initial: Snapshot;
  onSignedOut(): void;
}

export function App({ provider, initial, onSignedOut }: Props) {
  const now = useNow(provider);
  const route = useRoute();
  useEffect(() => {
    // 최신 브라우저의 scrollTo는 Promise를 돌려주므로 반환하지 않는다
    void scrollTo(0, 0);
  }, [route]);
  const [snapshot, setSnapshot] = useState(initial);
  const [managing, setManaging] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const { weeks, events, ledger, source, connected } = snapshot;
  const tracked = useMemo<ReadonlySet<string>>(() => new Set(snapshot.tracked), [snapshot.tracked]);
  const heroes = snapshot.heroes.filter((h) => tracked.has(h.id));
  const [selected, setSelected] = useState(() => localStorage.getItem(SELECTED));
  const hero = heroes.find((h) => h.id === selected) ?? heroes[0];
  const { live } = provider;

  /** 응답 순서가 뒤바뀌어도 더 새로운 기록을 남긴다. */
  const apply = (next: Snapshot) => setSnapshot((shown) => (next.now >= shown.now ? next : shown));

  /** 실패하면 화면의 기록은 그대로 두고 이유만 알린다. */
  async function attempt(work: () => Promise<void>) {
    try {
      await work();
    } catch (error) {
      if (error instanceof ProviderError && error.code === "unauthorized") onSignedOut();
      else setMessage(error instanceof ProviderError && error.code === "offline" ? "메모아 서버에 연결하지 못했습니다." : "요청을 처리하지 못했습니다.");
    }
  }

  /** 넥슨 조회는 한 번에 하나만 진행한다. */
  async function fetching(work: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    setMessage("조회하는 중");
    await attempt(async () => setMessage(await work()));
    setBusy(false);
  }

  async function fetchOne(target: RefreshTarget): Promise<RefreshOutcome> {
    const { outcome, dashboard } = await live!.refresh(target);
    apply(dashboard);
    return outcome;
  }

  const refreshEverything = () => fetching(async () => {
    const { targets, retryAt } = await live!.plan();
    if (targets.length === 0) return retryAt === null ? "모두 최근에 조회한 기록입니다." : `${formatKstSeconds(retryAt)} 이후 새로고침할 수 있습니다.`;
    return refreshAll(targets, fetchOne, (done) => setMessage(`조회하는 중 ${done + 1}/${targets.length}`));
  });

  /** 직접 고른 캐릭터만, 기록이 없거나 만료됐을 때 조회한다. */
  function select(id: string) {
    setSelected(id);
    localStorage.setItem(SELECTED, id);
    if (live && connected && !isFresh("hero", weeks[id]?.fetchedAt, provider.now())) void fetching(async () => describe(await fetchOne({ kind: "hero", id })));
  }

  function open(id: string) {
    select(id);
    go("home");
  }

  /** 저장에 실패하면 false를 돌려주고 관리 창과 선택을 그대로 둔다. */
  async function saveTracked(ids: ReadonlySet<string>): Promise<boolean> {
    let saved = false;
    await attempt(async () => {
      apply(await provider.saveTracked([...ids]));
      saved = true;
    });
    if (saved) setManaging(false);
    return saved;
  }

  const saveParty = (week: string, id: string, name: string, size: number) =>
    attempt(async () => apply(await provider.saveParty(week, id, name, size)));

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
        {live ? (
          <div className="demo">
            {source === "mock" ? <b>모의 서버</b> : source === "nexon" && !connected && <b>키 없음</b>}
            <button type="button" className="small" onClick={() => setShowSettings(true)}>설정</button>
            <button type="button" className="small refresh" disabled={busy || !connected} onClick={refreshEverything}>새로고침</button>
          </div>
        ) : (
          <p className="demo"><b>예시 모드</b><span>예시 시각 {formatKst(now)}</span></p>
        )}
      </header>
      <p className="message" role="status">{message}</p>
      {source === null ? (
        <main className="entry">
          <h2>넥슨 계정 연결</h2>
          <ConnectForm
            action="확인하고 연결"
            onExpired={onSignedOut}
            connect={async (key, replace) => {
              const { outcome, dashboard } = await connectNexon(key, replace);
              apply(dashboard);
              return outcome;
            }}
          />
        </main>
      ) : route === "board" && heroes.length > 0 ? (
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
              <TaskTabs weekly={weekly} live={live !== undefined} />
            </>
          ) : (
            <div className="empty">
              <p>추적 중인 캐릭터가 없습니다.</p>
              <button type="button" className="primary" onClick={() => setManaging(true)}>캐릭터 선택하기</button>
            </div>
          )}
          <EpicPanel items={accountEpic(heroes.flatMap((h) => weeks[h.id] ?? []), now)} />
        </main>
        <EventPanel
          events={events}
          now={now}
          live={live && { busy: busy || !connected, checkedAt: snapshot.eventsAt, onRefresh: () => fetching(async () => describe(await fetchOne({ kind: "events" }))) }}
        />
      </div>
      )}
      {live && showSettings && (
        <Settings
          source={source}
          connected={connected}
          onChanged={apply}
          onClose={() => setShowSettings(false)}
          onSignOut={() => { setShowSettings(false); void attempt(async () => { await live.signOut(); onSignedOut(); }); }}
          onExpired={onSignedOut}
        />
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
        <span>{source === "mock" && `실제 계정과 관계없는 ${live ? "모의" : "예시"} 데이터입니다.`}</span>
        <span>Data based on NEXON Open API</span>
      </footer>
    </>
  );
}
