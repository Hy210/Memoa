import { MOCK_ACCOUNTS, type MockAccount } from "@memoa/contracts";
import { useState } from "react";
import { art } from "../artwork";
import { enterMock, explain, guessDevice, registerDevice, signIn } from "../server/auth";

const MOCK_NAMES: Record<MockAccount, string> = { a: "모의 계정 가", b: "모의 계정 나" };
const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);

export function Entry({ onEnter }: { onEnter(): Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState(() => guessDevice(navigator.userAgent));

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

  return (
    <main className="entry">
      <h1><img src={art("leaf")} alt="" />memoa</h1>
      <button type="button" className="primary" disabled={busy} onClick={() => attempt(signIn)}>패스키로 들어가기</button>
      <p role="status" className="unknown">{message}</p>
      <details>
        <summary>이 기기를 처음 쓰나요?</summary>
        <form onSubmit={(event) => { event.preventDefault(); void attempt(() => registerDevice(code, name)); }}>
          <label>등록 코드
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX-XXXX" autoComplete="off" autoCapitalize="characters" spellCheck={false} required />
          </label>
          <label>기기 이름
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required />
          </label>
          <button type="submit" className="primary" disabled={busy}>기기 등록</button>
          <small>등록된 기기의 ‘기기’ 메뉴에서 코드를 만들 수 있습니다. 지문이나 PIN은 이 기기 밖으로 나가지 않습니다.</small>
        </form>
      </details>
      {LOCAL && (
        <details>
          <summary>등록 없이 모의 계정으로 보기</summary>
          {MOCK_ACCOUNTS.map((account) => (
            <button key={account} type="button" className="plain" disabled={busy} onClick={() => attempt(() => enterMock(account))}>{MOCK_NAMES[account]}</button>
          ))}
        </details>
      )}
    </main>
  );
}
