import { useCallback, useEffect, useState } from "react";
import { App } from "./App";
import { Entry } from "./components/Entry";
import { ProviderError, type Provider, type Snapshot } from "./provider";

type State = { view: "loading" | "entry" | "error" } | { view: "ready"; snapshot: Snapshot };

/** 저장된 기록을 한 번 읽고 화면을 고른다. */
export function Root({ provider }: { provider: Provider }) {
  const [state, setState] = useState<State>({ view: "loading" });

  const load = useCallback(async () => {
    try {
      setState({ view: "ready", snapshot: await provider.load() });
    } catch (error) {
      setState({ view: error instanceof ProviderError && error.code === "unauthorized" ? "entry" : "error" });
    }
  }, [provider]);
  useEffect(() => void load(), [load]);

  if (state.view === "ready") return <App provider={provider} initial={state.snapshot} onSignedOut={() => setState({ view: "entry" })} />;
  if (state.view === "entry") return <Entry onEnter={load} />;
  if (state.view === "loading") return <p className="empty" role="status">불러오는 중</p>;
  return (
    <main className="entry">
      <p>저장된 기록을 불러오지 못했습니다.</p>
      <button type="button" className="primary" onClick={() => { setState({ view: "loading" }); void load(); }}>다시 시도</button>
    </main>
  );
}
