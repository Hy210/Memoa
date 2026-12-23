import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { App } from "./App";
import type { Provider, Snapshot } from "./provider";
import { isSignedOut } from "./server/errors";

const Entry = lazy(() => import("./components/Entry"));

type State = { view: "loading" | "entry" | "error" } | { view: "ready"; snapshot: Snapshot; notice: string };

/** 저장된 기록을 한 번 읽고 화면을 고른다. */
export function Root({ provider }: { provider: Provider }) {
  const [state, setState] = useState<State>({ view: "loading" });

  const load = useCallback(async (notice = "") => {
    try {
      setState({ view: "ready", snapshot: await provider.load(), notice });
    } catch (error) {
      setState({ view: isSignedOut(error) ? "entry" : "error" });
    }
  }, [provider]);
  const signOut = useCallback(() => setState({ view: "entry" }), []);
  useEffect(() => void load(), [load]);

  if (state.view === "ready") return <App provider={provider} initial={state.snapshot} notice={state.notice} onSignedOut={signOut} />;
  if (state.view === "entry") return <Suspense><Entry onEnter={load} /></Suspense>;
  if (state.view === "loading") return <p className="empty" role="status">불러오는 중</p>;
  return (
    <main className="entry">
      <p>저장된 기록을 불러오지 못했습니다.</p>
      <button type="button" className="primary" onClick={() => { setState({ view: "loading" }); void load(); }}>다시 시도</button>
    </main>
  );
}
