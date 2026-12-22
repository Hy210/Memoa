import type { ConnectOutcome, RefreshOutcome, RefreshTarget } from "@memoa/contracts";
import { formatKstSeconds, isFresh } from "@memoa/core";
import { useState } from "react";
import { mergeSnapshot, type Provider, type Snapshot } from "./provider";
import { describe, refreshAll } from "./refresh";
import { explain, isSignedOut } from "./server/errors";

/** 화면이 보여 줄 기록과, 그것을 바꾸는 모든 동작. 실패하면 기록은 그대로 두고 message로 알린다. */
export function useDashboard(provider: Provider, initial: Snapshot, onSignedOut: () => void) {
  const [snapshot, setSnapshot] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const { live } = provider;

  const apply = (next: Snapshot) => setSnapshot((shown) => mergeSnapshot(shown, next));

  async function attempt(work: () => Promise<void>): Promise<boolean> {
    try {
      await work();
      return true;
    } catch (error) {
      if (isSignedOut(error)) onSignedOut();
      else setMessage(explain(error));
      return false;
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

  return {
    snapshot,
    busy,
    message,
    refreshEverything: () => fetching(async () => {
      const { targets, retryAt } = await live!.plan();
      if (targets.length === 0) return retryAt === null ? "모두 최근에 조회한 기록입니다." : `${formatKstSeconds(retryAt)} 이후 새로고침할 수 있습니다.`;
      return refreshAll(targets, fetchOne, (done) => setMessage(`조회하는 중 ${done + 1}/${targets.length}`));
    }),
    refreshEvents: () => fetching(async () => describe(await fetchOne({ kind: "events" }))),
    /** 직접 고른 캐릭터만, 기록이 없거나 만료됐을 때 조회한다. */
    refreshHero(id: string) {
      if (live && snapshot.connected && !isFresh("hero", snapshot.weeks[id]?.fetchedAt, provider.now()))
        void fetching(async () => describe(await fetchOne({ kind: "hero", id })));
    },
    saveTracked: (ids: ReadonlySet<string>) => attempt(async () => apply(await provider.saveTracked([...ids]))),
    saveParty: (week: string, id: string, name: string, size: number) =>
      attempt(async () => apply(await provider.saveParty(week, id, name, size))),
    async connect(key: string, replace: boolean): Promise<ConnectOutcome> {
      const { outcome, dashboard } = await live!.connect(key, replace);
      apply(dashboard);
      return outcome;
    },
    disconnect: async (records: boolean) => apply(await live!.disconnect(records)),
    async registerDevice() {
      setMessage("지문이나 PIN으로 확인하세요.");
      if (await attempt(async () => apply(await live!.registerDevice()))) setMessage("이 기기를 등록했습니다. 다음부터 지문이나 PIN으로 들어옵니다.");
    },
    signOut: () => attempt(async () => {
      await live!.signOut();
      onSignedOut();
    }),
  };
}
