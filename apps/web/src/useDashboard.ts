import type { ConnectOutcome, RefreshOutcome, RefreshTarget } from "@memoa/contracts";
import { eventsReady, formatKstSeconds, isFresh } from "@memoa/core";
import { useRef, useState } from "react";
import { mergePatch, type Patch, type Provider, type Snapshot } from "./provider";
import { describe, refreshAll } from "./refresh";
import { explain, isSignedOut } from "./server/errors";

/** 화면이 보여 줄 기록과, 그것을 바꾸는 모든 동작. 실패하면 기록은 그대로 두고 message로 알린다. */
export function useDashboard(provider: Provider, initial: Snapshot, notice: string, onSignedOut: () => void) {
  const [snapshot, setSnapshot] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(notice);
  const { live } = provider;

  const apply = (patch: Patch) => setSnapshot((shown) => mergePatch(shown, patch));

  /** 저장은 누른 순서대로 하나씩 보낸다. 응답이 뒤바뀌어 이전 값이 다시 보이지 않게 한다. */
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const refreshing = useRef<Promise<boolean> | null>(null);
  function save(work: () => Promise<Patch>): Promise<boolean> {
    const result = saving.current.then(() => attempt(async () => apply(await work())));
    saving.current = result;
    return result;
  }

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
    const { outcome, patch } = await live!.refresh(target);
    apply(patch);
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
    /** 도우미가 이벤트로 답하기 전에 부른다. 화면 안내는 바꾸지 않는다. */
    freshEvents(): Promise<boolean> {
      if (!live || !snapshot.connected || eventsReady(snapshot.eventsAt, provider.now())) return Promise.resolve(true);
      // 여러 카드가 함께 물어도 한 번만 조회한다
      refreshing.current ??= fetchOne({ kind: "events" })
        .then(({ status }) => status !== "failed", (error: unknown) => {
          if (isSignedOut(error)) onSignedOut();
          return false;
        })
        .finally(() => {
          refreshing.current = null;
        });
      return refreshing.current;
    },
    loadWeek: (week: string) => save(() => live!.loadWeek(week)),
    saveTracked: (ids: ReadonlySet<string>) => save(() => provider.saveTracked([...ids])),
    saveParty: (week: string, id: string, name: string, size: number) =>
      save(() => provider.saveParty(week, id, name, size)),
    async connect(key: string, replace: boolean): Promise<ConnectOutcome> {
      const { outcome, dashboard } = await live!.connect(key, replace);
      setSnapshot(dashboard);
      return outcome;
    },
    disconnect: async (records: boolean) => setSnapshot(await live!.disconnect(records)),
    /** 설정 창에서 쓴다. 실패는 던져서 창 안에 보이게 한다. */
    addDevice: async () => setSnapshot(await live!.registerDevice()),
    async registerDevice() {
      setMessage("지문이나 PIN으로 확인하세요.");
      if (await attempt(async () => setSnapshot(await live!.registerDevice()))) setMessage("이 기기를 등록했습니다. 다음부터 지문이나 PIN으로 들어옵니다.");
    },
    signOut: () => attempt(async () => {
      await live!.signOut();
      onSignedOut();
    }),
  };
}
