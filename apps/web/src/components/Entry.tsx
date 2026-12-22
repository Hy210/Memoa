import { MOCK_ACCOUNTS, type MockAccount } from "@memoa/contracts";
import { useEffect, useState } from "react";
import { art } from "../artwork";
import { enterMock, entryStatus, explain, guessDevice, isDeviceCode, registerDevice, signIn } from "../server/auth";

const MOCK_NAMES: Record<MockAccount, string> = { a: "모의 계정 가", b: "모의 계정 나" };
const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);

export function Entry({ onEnter }: { onEnter(): Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState(() => guessDevice(navigator.userAgent));

  /** 등록된 기기가 없으면 등록 칸만 보여 준다. 확인하지 못하면 둘 다 보여 준다 */
  const [registered, setRegistered] = useState<boolean | null>(null);
  useEffect(() => {
    entryStatus().then((status) => setRegistered(status.registered), () => setRegistered(true));
  }, []);

  function register() {
    if (isDeviceCode(code)) return void attempt(() => registerDevice(code, name));
    setMessage("등록 코드는 12자리입니다. 넥슨 API 키는 기기를 등록한 다음 화면에서 넣습니다.");
  }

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
      {registered && <button type="button" className="primary" disabled={busy} onClick={() => attempt(signIn)}>패스키로 들어가기</button>}
      <p role="status" className="unknown">{message}</p>
      {registered !== null && <details open={!registered}>
        <summary>{registered ? "이 기기를 처음 쓰나요?" : "먼저 이 기기를 등록하세요"}</summary>
        <form onSubmit={(event) => { event.preventDefault(); register(); }}>
          <p>
            {registered
              ? "이미 들어와 있는 기기의 설정에서 ‘기기 추가’를 누르면 등록 코드가 나옵니다."
              : <>PC의 Memoa 폴더에서 <code>npm run invite</code>를 실행하면 등록 코드가 나옵니다. 넥슨 API 키가 아닙니다.</>}
          </p>
          <label>등록 코드
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX-XXXX" autoComplete="off" autoCapitalize="characters" spellCheck={false} required />
          </label>
          <label>기기 이름
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required />
          </label>
          <button type="submit" className="primary" disabled={busy}>기기 등록</button>
          <small>버튼을 누르면 이 기기의 지문, 얼굴, PIN 중 하나로 확인합니다. 지문이나 PIN은 이 기기 밖으로 나가지 않습니다.</small>
        </form>
      </details>}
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
