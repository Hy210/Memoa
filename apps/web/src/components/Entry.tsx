import { MOCK_ACCOUNTS, type EntryStatus, type MockAccount } from "@memoa/contracts";
import { useEffect, useState } from "react";
import { art } from "../artwork";
import { enterMock, enterWithKey, entryStatus, registerDevice, signIn, takeInvite } from "../server/auth";
import { explain } from "../server/errors";
import { LOCAL } from "../server/request";
import { ConnectForm } from "./ConnectForm";

const MOCK_NAMES: Record<MockAccount, string> = { a: "모의 계정 가", b: "모의 계정 나" };

export default function Entry({ onEnter }: { onEnter(notice?: string): Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  /** 다른 기기의 QR이나 링크로 열었을 때의 등록 코드 */
  const [invite, setInvite] = useState(takeInvite);
  /** 확인하지 못하면 모든 방법을 보여 준다 */
  const [status, setStatus] = useState<EntryStatus | null>(null);
  useEffect(() => {
    entryStatus().then(setStatus, () => setStatus({ registered: true, keyEntry: true }));
  }, []);

  async function attempt(work: () => Promise<unknown>) {
    setBusy(true);
    setMessage("");
    try {
      await work();
      await onEnter();
    } catch (error) {
      setMessage(explain(error));
      setBusy(false);
    }
  }

  async function enter(key: string) {
    const outcome = await enterWithKey(key, invite);
    if (outcome.status === "connected") {
      // 이어서 이 기기를 등록한다. 취소하거나 쓸 수 없는 기기여도 이미 들어왔으므로 그대로 진행한다
      setMessage("다음부터 키 없이 들어오도록 이 기기를 등록합니다. 지문이나 PIN으로 확인하세요. 취소해도 들어갑니다.");
      const notice = await registerDevice().then(() => "", (error: unknown) => `들어왔지만 이 기기는 등록하지 못했습니다. ${explain(error)}`);
      await onEnter(notice);
    }
    return outcome;
  }

  /** 이미 주인이 있으면 링크는 기기 추가용이고, 없으면 넥슨 키로 시작하는 용도다 */
  const started = status?.registered || status?.keyEntry;
  const keyForm = <ConnectForm action="시작하기" connect={enter} />;
  return (
    <main className="entry">
      <h1><img src={art("leaf")} alt="" />memoa</h1>
      {!status ? null : invite && started ? (
        <>
          <button type="button" className="primary" disabled={busy} onClick={() => attempt(() => registerDevice(invite))}>이 기기 등록하기</button>
          <p role="status" className="unknown">{message}</p>
          <p>누르면 지문, 얼굴, PIN 중 하나로 확인합니다. 지문과 PIN은 이 기기 밖으로 나가지 않습니다.</p>
          <button type="button" className="plain" onClick={() => { setInvite(null); setMessage(""); }}>다른 방법으로 들어가기</button>
        </>
      ) : (
        <>
          {status.registered && <button type="button" className="primary" disabled={busy} onClick={() => attempt(signIn)}>지문이나 PIN으로 들어가기</button>}
          <p role="status" className="unknown">{message}</p>
          {!status.registered && (status.keyEntry || invite ? keyForm : <p>아직 시작하지 않은 메모아입니다. 배포할 때 받은 시작 링크로 여세요.</p>)}
          {status.registered && status.keyEntry && (
            <details>
              <summary>처음 쓰는 기기이거나 들어갈 수 없나요?</summary>
              <div>{keyForm}</div>
            </details>
          )}
        </>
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
