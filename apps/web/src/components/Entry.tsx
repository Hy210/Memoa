import { MOCK_ACCOUNTS, type EntryStatus, type MockAccount } from "@memoa/contracts";
import { useEffect, useRef, useState } from "react";
import { art } from "../artwork";
import { ProviderError } from "../provider";
import { enterMock, enterWithCode, enterWithKey, entryStatus, takeInvite } from "../server/auth";
import { explain } from "../server/errors";
import { LOCAL } from "../server/request";
import { ConnectForm } from "./ConnectForm";

const MOCK_NAMES: Record<MockAccount, string> = { a: "모의 계정 가", b: "모의 계정 나" };

export default function Entry({ onEnter }: { onEnter(): Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  /** 다른 기기의 QR이나 시작 링크로 열었을 때의 코드 */
  const [invite, setInvite] = useState(takeInvite);
  const [status, setStatus] = useState<EntryStatus | null>(null);
  /** 코드는 한 번만 쓸 수 있어 자동으로는 한 번만 보낸다 */
  const tried = useRef(false);
  useEffect(() => {
    // 확인하지 못하면 모든 방법을 보여 준다
    entryStatus().then(setStatus, () => setStatus({ started: true, keyEntry: true }));
  }, []);

  async function attempt(work: () => Promise<unknown>) {
    setBusy(true);
    setMessage("");
    try {
      await work();
      await onEnter();
    } catch (error) {
      if (error instanceof ProviderError && error.code === "invalid_code") setInvite(null);
      setMessage(explain(error));
      setBusy(false);
    }
  }

  async function enter(key: string) {
    const outcome = await enterWithKey(key, invite);
    if (outcome.status === "connected") await onEnter();
    return outcome;
  }

  /** 주인이 정해졌으면 링크만으로 들어오고, 아직이면 링크와 넥슨 키로 시작한다 */
  const code = status?.started ? invite : null;
  useEffect(() => {
    if (code === null || tried.current) return;
    tried.current = true;
    void attempt(() => enterWithCode(code));
  }, [code]);

  return (
    <main className="entry">
      <h1><img src={art("leaf")} alt="" />memoa</h1>
      <p role="status" className="unknown">{message}</p>
      {!status ? null : code !== null ? (
        <button type="button" className="primary" disabled={busy} onClick={() => attempt(() => enterWithCode(code))}>{busy ? "들어가는 중" : "다시 시도"}</button>
      ) : status.keyEntry || invite ? (
        <>
          <ConnectForm action={status.started ? "들어가기" : "시작하기"} connect={enter} />
          {status.started && !LOCAL && <p>이미 로그인한 기기가 있으면 그 기기의 설정에서 QR을 만들어 찍어도 됩니다.</p>}
        </>
      ) : (
        <p>아직 시작하지 않은 메모아입니다. 배포할 때 받은 시작 링크로 여세요.</p>
      )}
      {LOCAL && status && !invite && (
        <details>
          <summary>키 없이 모의 계정으로 보기</summary>
          {MOCK_ACCOUNTS.map((account) => (
            <button key={account} type="button" className="plain" disabled={busy} onClick={() => attempt(() => enterMock(account))}>{MOCK_NAMES[account]}</button>
          ))}
        </details>
      )}
    </main>
  );
}
