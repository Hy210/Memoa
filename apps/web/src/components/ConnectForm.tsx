import type { Dashboard } from "@memoa/contracts";
import { useState } from "react";
import { ProviderError } from "../provider";
import { describe } from "../refresh";
import { connectNexon, explain } from "../server/auth";

interface Props {
  onConnected(dashboard: Dashboard): void;
  /** 세션이 끝났을 때 */
  onExpired(): void;
}

/** 키는 이 입력칸에만 있다가 서버로 한 번 보내고 지운다. 브라우저에 저장하지 않는다. */
export function ConnectForm({ onConnected, onExpired }: Props) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [different, setDifferent] = useState(false);

  async function submit() {
    setBusy(true);
    setMessage("");
    try {
      const { outcome, dashboard } = await connectNexon(key, different);
      if (outcome.status === "connected") {
        setKey("");
        return onConnected(dashboard);
      }
      if (outcome.status === "different_account") {
        setDifferent(true);
        setMessage("지금 기록과 겹치는 캐릭터가 없는 다른 계정의 키입니다. 계속하면 이전 계정의 기록을 모두 지웁니다.");
      } else setMessage(describe({ ...outcome, stop: true }));
    } catch (error) {
      if (error instanceof ProviderError && error.code === "unauthorized") return onExpired();
      setMessage(explain(error));
    }
    setBusy(false);
  }

  return (
    <form className="connect" autoComplete="off" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <label>넥슨 Open API 키
        <input
          type="password" value={key} required autoComplete="off" spellCheck={false}
          onChange={(e) => { setKey(e.target.value); setDifferent(false); setMessage(""); }}
        />
      </label>
      <p role="status" className="unknown">{message}</p>
      <button type="submit" className="primary" disabled={busy}>
        {busy ? "확인하는 중" : different ? "이전 기록을 지우고 연결" : "확인하고 연결"}
      </button>
      <small>
        <a href="https://openapi.nexon.com/" target="_blank" rel="noreferrer">넥슨 Open API</a>에서 본인 계정으로 발급한 키를 넣으세요.
        키는 암호화해 서버에 보관하고 화면에 다시 보여 주지 않습니다. 언제든 설정에서 지울 수 있습니다.
      </small>
    </form>
  );
}
